package company

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"

	"sage/server/internal/auth"
)

type Store interface {
	List(ctx context.Context, owner string) ([]Summary, error)
	Create(ctx context.Context, owner string, doc Doc) (Summary, error)
	Get(ctx context.Context, owner, id string) (Doc, error)
	Update(ctx context.Context, owner, id string, doc Doc) (Summary, error)
	SaveRecords(ctx context.Context, owner, id string, in RecordsDoc) (Summary, error)
	Merge(ctx context.Context, owner, id string, doc Doc) (Doc, MergeStats, error)
	Delete(ctx context.Context, owner, id string) error
}

type Authenticator interface {
	Authenticate(*http.Request) (auth.Principal, error)
	Guard(*http.Request) error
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
	mux.HandleFunc("GET /api/v1/companies/{id}", h.get)
	mux.HandleFunc("PUT /api/v1/companies/{id}", h.update)
	mux.HandleFunc("PUT /api/v1/companies/{id}/records", h.saveRecords)
	mux.HandleFunc("POST /api/v1/companies/{id}/import", h.merge)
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

func decode(w http.ResponseWriter, r *http.Request) (Doc, bool) {
	var doc Doc
	r.Body = http.MaxBytesReader(w, r.Body, MaxDocument)
	if err := json.NewDecoder(r.Body).Decode(&doc); err != nil {
		fail(w, http.StatusBadRequest, "bad_request")
		return Doc{}, false
	}
	return doc, true
}

func (h *Handler) principal(w http.ResponseWriter, r *http.Request) (auth.Principal, bool) {
	p, err := h.auth.Authenticate(r)
	if err != nil {
		fail(w, http.StatusUnauthorized, "unauthenticated")
		return auth.Principal{}, false
	}
	if b, ok := h.auth.(SessionBinder); ok && r.Header.Get("X-Session-Binding") != b.SessionBinding(p) {
		fail(w, http.StatusUnauthorized, "unauthenticated")
		return auth.Principal{}, false
	}
	return p, true
}

func (h *Handler) list(w http.ResponseWriter, r *http.Request) {
	p, ok := h.principal(w, r)
	if !ok {
		return
	}
	rows, err := h.store.List(r.Context(), p.User.ID)
	if err != nil {
		fail(w, http.StatusServiceUnavailable, "unavailable")
		return
	}
	write(w, http.StatusOK, map[string]any{"companies": rows})
}

func (h *Handler) create(w http.ResponseWriter, r *http.Request) {
	if err := h.auth.Guard(r); err != nil {
		fail(w, http.StatusForbidden, "forbidden")
		return
	}
	p, ok := h.principal(w, r)
	if !ok {
		return
	}
	doc, ok := decode(w, r)
	if !ok {
		return
	}
	summary, err := h.store.Create(r.Context(), p.User.ID, doc)
	if err != nil {
		fail(w, http.StatusBadRequest, "bad_request")
		return
	}
	write(w, http.StatusCreated, summary)
}

func (h *Handler) get(w http.ResponseWriter, r *http.Request) {
	p, ok := h.principal(w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if len(id) < 16 || len(id) > 64 {
		fail(w, http.StatusNotFound, "not_found")
		return
	}
	doc, err := h.store.Get(r.Context(), p.User.ID, id)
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

// update saves the company name and Company Information. Like an import it is an
// unsafe method, so origin + CSRF must pass and the session binding must match
// the cookie that is acting.
func (h *Handler) update(w http.ResponseWriter, r *http.Request) {
	if err := h.auth.Guard(r); err != nil {
		fail(w, http.StatusForbidden, "forbidden")
		return
	}
	p, ok := h.principal(w, r)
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
	summary, err := h.store.Update(r.Context(), p.User.ID, id, doc)
	if errors.Is(err, auth.ErrNotFound) {
		fail(w, http.StatusNotFound, "not_found")
		return
	}
	if err != nil {
		fail(w, http.StatusBadRequest, "bad_request")
		return
	}
	write(w, http.StatusOK, summary)
}

// saveRecords autosaves the sections the browser edits. Same guards as update:
// origin + CSRF, a bound session, and the company must belong to the caller.
func (h *Handler) saveRecords(w http.ResponseWriter, r *http.Request) {
	if err := h.auth.Guard(r); err != nil {
		fail(w, http.StatusForbidden, "forbidden")
		return
	}
	p, ok := h.principal(w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if len(id) < 16 || len(id) > 64 {
		fail(w, http.StatusNotFound, "not_found")
		return
	}
	var in RecordsDoc
	r.Body = http.MaxBytesReader(w, r.Body, MaxDocument)
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		fail(w, http.StatusBadRequest, "bad_request")
		return
	}
	// Every client sends the revision it loaded; a save without one could clobber
	// a newer save from another tab.
	if in.Rev == nil {
		fail(w, http.StatusBadRequest, "bad_request")
		return
	}
	summary, err := h.store.SaveRecords(r.Context(), p.User.ID, id, in)
	if errors.Is(err, auth.ErrNotFound) {
		fail(w, http.StatusNotFound, "not_found")
		return
	}
	// A save built from an older revision would undo another tab's work.
	if errors.Is(err, ErrStale) {
		fail(w, http.StatusConflict, "stale")
		return
	}
	if err != nil {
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
	p, ok := h.principal(w, r)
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
	merged, stats, err := h.store.Merge(r.Context(), p.User.ID, id, doc)
	if errors.Is(err, auth.ErrNotFound) {
		fail(w, http.StatusNotFound, "not_found")
		return
	}
	if err != nil {
		fail(w, http.StatusBadRequest, "bad_request")
		return
	}
	write(w, http.StatusOK, map[string]any{"company": merged, "stats": stats})
}

// remove permanently deletes one company and its document. Same guards as update:
// origin + CSRF, a bound session, and the company must belong to the caller. A
// second delete, or a company that is not the caller's, answers 404.
func (h *Handler) remove(w http.ResponseWriter, r *http.Request) {
	if err := h.auth.Guard(r); err != nil {
		fail(w, http.StatusForbidden, "forbidden")
		return
	}
	p, ok := h.principal(w, r)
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
	err := h.store.Delete(r.Context(), p.User.ID, id)
	if errors.Is(err, auth.ErrNotFound) {
		fail(w, http.StatusNotFound, "not_found")
		return
	}
	if err != nil {
		fail(w, http.StatusServiceUnavailable, "unavailable")
		return
	}
	write(w, http.StatusOK, map[string]bool{"deleted": true})
}
