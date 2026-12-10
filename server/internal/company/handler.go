package company

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"sage/server/internal/auth"
)

type Store interface {
	List(ctx context.Context, a Access) ([]Summary, error)
	Create(ctx context.Context, a Access, tenant string, doc Doc) (Summary, error)
	Get(ctx context.Context, a Access, id string) (Doc, error)
	Update(ctx context.Context, a Access, id string, doc Doc) (Summary, error)
	SaveRecords(ctx context.Context, a Access, id string, in RecordsDoc) (Summary, error)
	Merge(ctx context.Context, a Access, id string, doc Doc) (Doc, MergeStats, error)
	Delete(ctx context.Context, a Access, id string) error
	ListDeleted(ctx context.Context, a Access) ([]Summary, error)
	Restore(ctx context.Context, a Access, id string) (Summary, error)
	ListChanges(ctx context.Context, a Access, id string, limit int, before int64) ([]Change, error)
}

type Authenticator interface {
	Authenticate(*http.Request) (auth.Principal, error)
	Guard(*http.Request) error
	// Memberships is looked up on every request, so a removed or deactivated
	// member loses access immediately instead of at the end of a cached session.
	Memberships(ctx context.Context, userID string) ([]auth.Membership, error)
}

type SessionBinder interface {
	SessionBinding(auth.Principal) string
}

type Handler struct {
	store Store
	auth  Authenticator
}

func NewHandler(store Store, a Authenticator) http.Handler {
	h := &Handler{store: store, auth: a}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/v1/companies", h.list)
	mux.HandleFunc("POST /api/v1/companies", h.create)
	mux.HandleFunc("GET /api/v1/companies/deleted", h.listDeleted)
	mux.HandleFunc("GET /api/v1/companies/{id}", h.get)
	mux.HandleFunc("GET /api/v1/companies/{id}/export", h.export)
	mux.HandleFunc("GET /api/v1/companies/{id}/changes", h.changes)
	mux.HandleFunc("PUT /api/v1/companies/{id}", h.update)
	mux.HandleFunc("PUT /api/v1/companies/{id}/records", h.saveRecords)
	mux.HandleFunc("POST /api/v1/companies/{id}/import", h.merge)
	mux.HandleFunc("POST /api/v1/companies/{id}/restore", h.restore)
	mux.HandleFunc("DELETE /api/v1/companies/{id}", h.remove)
	return mux
}

func write(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func fail(w http.ResponseWriter, status int, code string) {
	write(w, status, map[string]string{"error": code})
}

// failEntry returns the specific journal code and plain sentence instead of the
// generic bad_request, so the screen can stop and name the entry that is wrong.
// A closed period is a 422: the request is well formed but the company's
// calendar refuses it, the same distinction a stale revision has.
func failEntry(w http.ResponseWriter, err error) bool {
	var entryErr *EntryError
	if !errors.As(err, &entryErr) {
		return false
	}
	status := http.StatusBadRequest
	if entryErr.Code == "period_closed" {
		status = http.StatusUnprocessableEntity
	}
	write(w, status, map[string]string{"error": entryErr.Code, "message": entryErr.Message})
	return true
}

// decodeInto reads one JSON body. A non-finite journal amount (1e400, NaN or
// the string "NaN") fails inside encoding/json before validation can run, so the
// decode error is inspected and answered with the same entry_bad_amount code a
// later validation would use. Truly unparseable JSON keeps the generic code.
func decodeInto(w http.ResponseWriter, r *http.Request, v any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, MaxDocument)
	raw, err := io.ReadAll(r.Body)
	if err != nil {
		fail(w, http.StatusBadRequest, "bad_request")
		return false
	}
	if err := json.Unmarshal(raw, v); err != nil {
		if message, ok := journalAmountDecodeMessage(err, raw); ok {
			write(w, http.StatusBadRequest, map[string]string{"error": "entry_bad_amount", "message": message})
			return false
		}
		fail(w, http.StatusBadRequest, "bad_request")
		return false
	}
	return true
}

// journalAmountDecodeMessage recognises a decode failure caused by a journal
// line amount. encoding/json names the field path for overflow and wrong types;
// a bare NaN or Infinity is a syntax error, so the token beside its offset is
// checked instead.
func journalAmountDecodeMessage(err error, raw []byte) (string, bool) {
	const message = "A journal line amount is not a valid number."
	var typeErr *json.UnmarshalTypeError
	if errors.As(err, &typeErr) {
		field := strings.ToLower(typeErr.Field)
		if strings.Contains(field, "entries") && strings.Contains(field, "lines") &&
			(strings.Contains(field, "debit") || strings.Contains(field, "credit")) {
			return message, true
		}
		return "", false
	}
	var syntaxErr *json.SyntaxError
	if !errors.As(err, &syntaxErr) {
		return "", false
	}
	start, end := int(syntaxErr.Offset)-1, int(syntaxErr.Offset)+8
	if start < 0 {
		start = 0
	}
	if end > len(raw) {
		end = len(raw)
	}
	if start >= end {
		return "", false
	}
	token := strings.ToLower(string(raw[start:end]))
	if !strings.Contains(token, "nan") && !strings.Contains(token, "inf") {
		return "", false
	}
	body := strings.ToLower(string(raw))
	if strings.Contains(body, "entries") && strings.Contains(body, "lines") &&
		(strings.Contains(body, "debit") || strings.Contains(body, "credit")) {
		return message, true
	}
	return "", false
}

func decode(w http.ResponseWriter, r *http.Request) (Doc, bool) {
	var doc Doc
	if !decodeInto(w, r, &doc) {
		return Doc{}, false
	}
	return doc, true
}

func (h *Handler) principal(w http.ResponseWriter, r *http.Request) (Access, bool) {
	p, err := h.auth.Authenticate(r)
	if err != nil {
		fail(w, http.StatusUnauthorized, "unauthenticated")
		return Access{}, false
	}
	if b, ok := h.auth.(SessionBinder); ok && r.Header.Get("X-Session-Binding") != b.SessionBinding(p) {
		fail(w, http.StatusUnauthorized, "unauthenticated")
		return Access{}, false
	}
	ms, err := h.auth.Memberships(r.Context(), p.User.ID)
	if err != nil {
		fail(w, http.StatusServiceUnavailable, "unavailable")
		return Access{}, false
	}
	a := Access{UserID: p.User.ID, Tenants: map[string]string{}}
	for _, m := range ms {
		if m.Active && m.TenantID != "" && (m.Role == auth.RoleAdmin || m.Role == auth.RoleMember) {
			a.Tenants[m.TenantID] = m.Role
		}
	}
	return a, true
}

func (h *Handler) list(w http.ResponseWriter, r *http.Request) {
	a, ok := h.principal(w, r)
	if !ok {
		return
	}
	rows, err := h.store.List(r.Context(), a)
	if err != nil {
		fail(w, http.StatusServiceUnavailable, "unavailable")
		return
	}
	write(w, http.StatusOK, map[string]any{"companies": rows})
}

// createDoc carries the optional workspace for a new company beside the document
// itself. The body field wins, then the tenant query parameter, then the caller's
// only or first admin workspace.
type createDoc struct {
	Doc
	Tenant string `json:"tenant"`
}

func (h *Handler) create(w http.ResponseWriter, r *http.Request) {
	if err := h.auth.Guard(r); err != nil {
		fail(w, http.StatusForbidden, "forbidden")
		return
	}
	a, ok := h.principal(w, r)
	if !ok {
		return
	}
	var in createDoc
	if !decodeInto(w, r, &in) {
		return
	}
	requested := in.Tenant
	if requested == "" {
		requested = r.URL.Query().Get("tenant")
	}
	tenant, err := a.ResolveTenant(requested)
	if err != nil {
		fail(w, http.StatusBadRequest, "bad_tenant")
		return
	}
	summary, err := h.store.Create(r.Context(), a, tenant, in.Doc)
	if errors.Is(err, ErrBadTenant) {
		fail(w, http.StatusBadRequest, "bad_tenant")
		return
	}
	if err != nil {
		if failEntry(w, err) {
			return
		}
		fail(w, http.StatusBadRequest, "bad_request")
		return
	}
	write(w, http.StatusCreated, summary)
}

func (h *Handler) get(w http.ResponseWriter, r *http.Request) {
	a, ok := h.principal(w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if len(id) < 16 || len(id) > 64 {
		fail(w, http.StatusNotFound, "not_found")
		return
	}
	doc, err := h.store.Get(r.Context(), a, id)
	if errors.Is(err, auth.ErrNotFound) {
		fail(w, http.StatusNotFound, "not_found")
		return
	}
	if err != nil {
		fail(w, http.StatusServiceUnavailable, "unavailable")
		return
	}
	write(w, http.StatusOK, doc)
}

// changes lists a company's append-only change history newest first. It is a
// read: same auth and session binding as get, no CSRF guard, any workspace member.
func (h *Handler) changes(w http.ResponseWriter, r *http.Request) {
	a, ok := h.principal(w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if len(id) < 16 || len(id) > 64 {
		fail(w, http.StatusNotFound, "not_found")
		return
	}
	limit := 0
	if raw := r.URL.Query().Get("limit"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 {
			fail(w, http.StatusBadRequest, "bad_request")
			return
		}
		limit = n
	}
	var before int64
	if raw := r.URL.Query().Get("before"); raw != "" {
		n, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || n < 0 {
			fail(w, http.StatusBadRequest, "bad_request")
			return
		}
		before = n
	}
	rows, err := h.store.ListChanges(r.Context(), a, id, limit, before)
	if errors.Is(err, auth.ErrNotFound) {
		fail(w, http.StatusNotFound, "not_found")
		return
	}
	if err != nil {
		fail(w, http.StatusServiceUnavailable, "unavailable")
		return
	}
	write(w, http.StatusOK, map[string]any{"changes": rows})
}

// sameEntries reports whether two journals hold the same rows, matched the way
// the closed-period check matches them: by backup key when a row has one, else
// by content as a multiset. The company editor never shows the journal, so a
// whole-document body whose entries differ from storage is refused instead of
// silently dropped.
func sameEntries(incoming, stored []Entry) bool {
	if len(incoming) != len(stored) {
		return false
	}
	byKey, fingerprints := indexEntries(stored, hasUnkeyed(incoming))
	for _, e := range incoming {
		if !entryUnchanged(e, byKey, fingerprints) {
			return false
		}
	}
	return true
}

// update saves the company name and Company Information. Like an import it is an
// unsafe method, so origin + CSRF must pass and the session binding must match
// the cookie that is acting.
func (h *Handler) update(w http.ResponseWriter, r *http.Request) {
	if err := h.auth.Guard(r); err != nil {
		fail(w, http.StatusForbidden, "forbidden")
		return
	}
	a, ok := h.principal(w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if len(id) < 16 || len(id) > 64 {
		fail(w, http.StatusNotFound, "not_found")
		return
	}
	doc, ok := decode(w, r)
	if !ok {
		return
	}
	// The company editor only saves the name and Company Information; a body
	// that carries journal entries is a whole-document save on the wrong
	// endpoint. The store would ignore them, so refuse instead of answering
	// success while silently dropping rows.
	if doc.Entries != nil {
		stored, err := h.store.Get(r.Context(), a, id)
		if errors.Is(err, auth.ErrNotFound) {
			fail(w, http.StatusNotFound, "not_found")
			return
		}
		if err != nil {
			fail(w, http.StatusServiceUnavailable, "unavailable")
			return
		}
		if !sameEntries(doc.Entries, stored.Entries) {
			info := stored.CompanyInfo
			if doc.CompanyInfo != nil {
				info = doc.CompanyInfo
			}
			if cerr := validateClosedPeriods(doc.Entries, stored.Entries, info); cerr != nil {
				if failEntry(w, cerr) {
					return
				}
				fail(w, http.StatusBadRequest, "bad_request")
				return
			}
			write(w, http.StatusBadRequest, map[string]string{"error": "unsupported", "message": "This editor only saves the company name and Company Information; journal entries save from the records editor, so nothing changed."})
			return
		}
	}
	summary, err := h.store.Update(r.Context(), a, id, doc)
	if errors.Is(err, auth.ErrNotFound) {
		fail(w, http.StatusNotFound, "not_found")
		return
	}
	if errors.Is(err, ErrForbiddenRole) {
		fail(w, http.StatusForbidden, "admin_required")
		return
	}
	if err != nil {
		fail(w, http.StatusBadRequest, "bad_request")
		return
	}
	write(w, http.StatusOK, summary)
}

// partyRefusal returns the store's plain sentence for a customer or vendor
// record refusal. validateParties words every message with the party label, so
// the response can name the card number, terms, duplicate ID or limit that is
// wrong instead of dropping it behind the generic bad_request code.
func partyRefusal(err error) (string, bool) {
	if err == nil {
		return "", false
	}
	message := err.Error()
	if strings.HasPrefix(message, "customer ") || strings.HasPrefix(message, "vendor ") {
		return message, true
	}
	return "", false
}

// saveRecords autosaves the sections the browser edits. Same guards as update:
// origin + CSRF, a bound session, and the company must be in one of the caller's workspaces.
func (h *Handler) saveRecords(w http.ResponseWriter, r *http.Request) {
	if err := h.auth.Guard(r); err != nil {
		fail(w, http.StatusForbidden, "forbidden")
		return
	}
	a, ok := h.principal(w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if len(id) < 16 || len(id) > 64 {
		fail(w, http.StatusNotFound, "not_found")
		return
	}
	var in RecordsDoc
	if !decodeInto(w, r, &in) {
		return
	}
	// Every client sends the revision it loaded; a save without one could clobber
	// a newer save from another tab.
	if in.Rev == nil {
		fail(w, http.StatusBadRequest, "bad_request")
		return
	}
	summary, err := h.store.SaveRecords(r.Context(), a, id, in)
	if errors.Is(err, auth.ErrNotFound) {
		fail(w, http.StatusNotFound, "not_found")
		return
	}
	// A save built from an older revision would undo another tab's work.
	if errors.Is(err, ErrStale) {
		fail(w, http.StatusConflict, "stale")
		return
	}
	if errors.Is(err, ErrForbiddenRole) {
		fail(w, http.StatusForbidden, "admin_required")
		return
	}
	if err != nil {
		if failEntry(w, err) {
			return
		}
		if message, ok := partyRefusal(err); ok {
			write(w, http.StatusBadRequest, map[string]string{"error": "bad_party", "message": message})
			return
		}
		fail(w, http.StatusBadRequest, "bad_request")
		return
	}
	write(w, http.StatusOK, summary)
}

func (h *Handler) merge(w http.ResponseWriter, r *http.Request) {
	if err := h.auth.Guard(r); err != nil {
		fail(w, http.StatusForbidden, "forbidden")
		return
	}
	a, ok := h.principal(w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if len(id) < 16 || len(id) > 64 {
		fail(w, http.StatusNotFound, "not_found")
		return
	}
	doc, ok := decode(w, r)
	if !ok {
		return
	}
	merged, stats, err := h.store.Merge(r.Context(), a, id, doc)
	if errors.Is(err, auth.ErrNotFound) {
		fail(w, http.StatusNotFound, "not_found")
		return
	}
	if err != nil {
		if failEntry(w, err) {
			return
		}
		fail(w, http.StatusBadRequest, "bad_request")
		return
	}
	write(w, http.StatusOK, map[string]any{"company": merged, "stats": stats})
}

// export writes the stored document as a downloadable company file. It is a read:
// same auth and session binding as get, no CSRF guard. The filename is built from
// the company name with every character outside a safe set replaced.
func (h *Handler) export(w http.ResponseWriter, r *http.Request) {
	a, ok := h.principal(w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if len(id) < 16 || len(id) > 64 {
		fail(w, http.StatusNotFound, "not_found")
		return
	}
	doc, err := h.store.Get(r.Context(), a, id)
	if errors.Is(err, auth.ErrNotFound) {
		fail(w, http.StatusNotFound, "not_found")
		return
	}
	if err != nil {
		fail(w, http.StatusServiceUnavailable, "unavailable")
		return
	}
	now := time.Now().UTC()
	w.Header().Set("Content-Disposition", `attachment; filename="`+exportFileName(doc.Company, now)+`"`)
	writeCompanyFile(w, companyFile{Format: "figtree-company", Version: 1, ExportedAt: now, Company: withEmptyLists(doc)})
}

// moneyKeys are the company-file fields that hold an amount. Rates, quantities
// (qty, onHand, reorder), hours and lifeMonths keep their stored precision.
var moneyKeys = map[string]bool{
	"debit": true, "credit": true, "balance": true, "price": true, "cost": true,
	"amount": true, "tax": true, "total": true, "gross": true, "net": true,
	"deductions": true, "employerTaxes": true, "employee": true, "employer": true,
	"commission": true, "allowances": true, "wageLimit": true, "minAmount": true,
	"maxAmount": true, "salvage": true, "accumulated": true,
}

// writeCompanyFile writes an export with every money value at most two decimals.
// The stored document is untouched: only the file is normalized, so a legacy row
// with a third decimal restores as a whole-cent amount instead of refusing.
func writeCompanyFile(w http.ResponseWriter, file companyFile) {
	raw, err := json.Marshal(file)
	if err != nil {
		fail(w, http.StatusInternalServerError, "unavailable")
		return
	}
	var v any
	if err := json.Unmarshal(raw, &v); err != nil {
		fail(w, http.StatusInternalServerError, "unavailable")
		return
	}
	write(w, http.StatusOK, roundedMoneyJSON(v, ""))
}

func roundedMoneyJSON(v any, key string) any {
	switch x := v.(type) {
	case map[string]any:
		for k, child := range x {
			x[k] = roundedMoneyJSON(child, k)
		}
		return x
	case []any:
		for i, child := range x {
			x[i] = roundedMoneyJSON(child, key)
		}
		return x
	case float64:
		if moneyKeys[key] {
			return roundedCents(x)
		}
		return x
	}
	return v
}

// roundedCents rounds a decimal amount half up to whole cents. The tolerance is a
// few float steps, so binary residue (0.1+0.2) lands on the typed cent and a real
// half cent (10.005) rounds up rather than down.
func roundedCents(v float64) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return v
	}
	sign := 1.0
	if v < 0 {
		sign = -1
		v = -v
	}
	scaled := v * 100
	tolerance := 4 * (math.Nextafter(scaled, math.Inf(1)) - scaled)
	if tolerance < 1e-9 {
		tolerance = 1e-9
	}
	return sign * math.Round(scaled+tolerance) / 100
}

// withEmptyLists copies the document with its six required list sections present
// as empty JSON arrays. Documents saved without them must still export a readable
// file, and a read must not rewrite the stored document.
func withEmptyLists(doc Doc) Doc {
	if doc.Accounts == nil {
		doc.Accounts = []Account{}
	}
	if doc.Customers == nil {
		doc.Customers = []Party{}
	}
	if doc.Vendors == nil {
		doc.Vendors = []Party{}
	}
	if doc.Employees == nil {
		doc.Employees = []Employee{}
	}
	if doc.Items == nil {
		doc.Items = []Item{}
	}
	if doc.Entries == nil {
		doc.Entries = []Entry{}
	}
	return doc
}

// companyFile is the restore format. format and version let File > Restore refuse
// anything that is not a Fig Tree company file before it creates a company.
type companyFile struct {
	Format     string    `json:"format"`
	Version    int       `json:"version"`
	ExportedAt time.Time `json:"exportedAt"`
	Company    Doc       `json:"company"`
}

func exportFileName(name string, at time.Time) string {
	safe := strings.Map(func(r rune) rune {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9', r == '-', r == '_', r == '.', r == ' ':
			return r
		}
		return '-'
	}, name)
	safe = strings.Trim(strings.ReplaceAll(safe, " ", "-"), "-.")
	if safe == "" {
		safe = "company"
	}
	return "figtree-" + safe + "-" + at.Format("2006-01-02") + ".json"
}

// listDeleted returns the companies deleted in the last 30 days so File > Open can
// offer Restore. Like list it is a read and needs no CSRF guard.
func (h *Handler) listDeleted(w http.ResponseWriter, r *http.Request) {
	a, ok := h.principal(w, r)
	if !ok {
		return
	}
	rows, err := h.store.ListDeleted(r.Context(), a)
	if err != nil {
		fail(w, http.StatusServiceUnavailable, "unavailable")
		return
	}
	write(w, http.StatusOK, map[string]any{"companies": rows})
}

// restore undoes a delete inside the 30-day window. It is an unsafe method, so it
// carries the same origin, CSRF and session binding checks as update.
func (h *Handler) restore(w http.ResponseWriter, r *http.Request) {
	if err := h.auth.Guard(r); err != nil {
		fail(w, http.StatusForbidden, "forbidden")
		return
	}
	a, ok := h.principal(w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if len(id) < 16 || len(id) > 64 {
		fail(w, http.StatusNotFound, "not_found")
		return
	}
	summary, err := h.store.Restore(r.Context(), a, id)
	if errors.Is(err, auth.ErrNotFound) {
		fail(w, http.StatusNotFound, "not_found")
		return
	}
	if errors.Is(err, ErrForbiddenRole) {
		fail(w, http.StatusForbidden, "admin_required")
		return
	}
	if errors.Is(err, ErrInvalidCompany) {
		fail(w, http.StatusBadRequest, "bad_request")
		return
	}
	if err != nil {
		fail(w, http.StatusServiceUnavailable, "unavailable")
		return
	}
	write(w, http.StatusOK, summary)
}

// remove deletes one company. The row is marked deleted, not removed, so a
// workspace admin can restore it for 30 days; the eviction job purges older rows.
// Same guards as update: origin + CSRF, a bound session, and the company must be
// in one of the caller's workspaces. A plain member gets 403 admin_required; a
// second delete, or another tenant's company, answers 404.
func (h *Handler) remove(w http.ResponseWriter, r *http.Request) {
	if err := h.auth.Guard(r); err != nil {
		fail(w, http.StatusForbidden, "forbidden")
		return
	}
	a, ok := h.principal(w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if len(id) < 16 || len(id) > 64 {
		fail(w, http.StatusNotFound, "not_found")
		return
	}
	// Require explicit confirmation in the DELETE query itself.
	if r.URL.Query().Get("confirm") != "DELETE" {
		fail(w, http.StatusBadRequest, "confirmation_required")
		return
	}
	err := h.store.Delete(r.Context(), a, id)
	if errors.Is(err, auth.ErrNotFound) {
		fail(w, http.StatusNotFound, "not_found")
		return
	}
	if errors.Is(err, ErrForbiddenRole) {
		fail(w, http.StatusForbidden, "admin_required")
		return
	}
	if err != nil {
		fail(w, http.StatusServiceUnavailable, "unavailable")
		return
	}
	write(w, http.StatusOK, map[string]bool{"deleted": true})
}
