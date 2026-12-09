package company

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"sage/server/internal/auth"
)

type fakeStore struct {
	docs     map[string]Doc
	owners   map[string]string
	deleted  map[string]time.Time
	changes  []Change
	lastUser string
}

func newFakeStore() *fakeStore {
	return &fakeStore{docs: map[string]Doc{}, owners: map[string]string{}, deleted: map[string]time.Time{}}
}

func (f *fakeStore) live(id string) bool {
	_, gone := f.deleted[id]
	return !gone
}

func (f *fakeStore) addChanges(companyID, userID, action string, changes []Change) {
	max := int64(0)
	for _, c := range f.changes {
		if c.ID > max {
			max = c.ID
		}
	}
	for _, c := range changes {
		max++
		c.ID = max
		c.CompanyID = companyID
		c.UserID = userID
		c.Action = action
		if c.At.IsZero() {
			c.At = time.Now().UTC()
		}
		f.changes = append(f.changes, c)
	}
}

func (f *fakeStore) List(_ context.Context, owner string) ([]Summary, error) {
	f.lastUser = owner
	out := []Summary{}
	for id, doc := range f.docs {
		if f.owners[id] == owner && f.live(id) {
			out = append(out, Summary{ID: id, Name: doc.Company, Accounts: len(doc.Accounts), Entries: len(doc.Entries)})
		}
	}
	return out, nil
}

func (f *fakeStore) Create(_ context.Context, owner string, doc Doc) (Summary, error) {
	f.lastUser = owner
	if err := validate(doc); err != nil {
		return Summary{}, err
	}
	id := "0123456789abcdef0123456789abcdef"
	f.docs[id] = doc
	f.owners[id] = owner
	f.addChanges(id, owner, "create", diffDocs("create", Doc{}, doc))
	return Summary{ID: id, Name: doc.Company, Accounts: len(doc.Accounts), Entries: len(doc.Entries)}, nil
}

func (f *fakeStore) Get(_ context.Context, owner, id string) (Doc, error) {
	f.lastUser = owner
	doc, ok := f.docs[id]
	if !ok || f.owners[id] != owner || !f.live(id) {
		return Doc{}, auth.ErrNotFound
	}
	return doc, nil
}

func (f *fakeStore) Update(_ context.Context, owner, id string, doc Doc) (Summary, error) {
	f.lastUser = owner
	stored, ok := f.docs[id]
	if !ok || f.owners[id] != owner || !f.live(id) {
		return Summary{}, auth.ErrNotFound
	}
	name, info, err := validateInfo(doc)
	if err != nil {
		return Summary{}, err
	}
	before := stored
	stored.Company, stored.CompanyInfo = name, info
	f.docs[id] = stored
	f.addChanges(id, owner, "update", diffDocs("update", before, stored))
	return Summary{ID: id, Rev: stored.Rev, Name: name, Accounts: len(stored.Accounts), Entries: len(stored.Entries)}, nil
}

func (f *fakeStore) SaveRecords(_ context.Context, owner, id string, in RecordsDoc) (Summary, error) {
	f.lastUser = owner
	stored, ok := f.docs[id]
	if !ok || f.owners[id] != owner || !f.live(id) {
		return Summary{}, auth.ErrNotFound
	}
	if err := validateRecords(in.Records); err != nil {
		return Summary{}, err
	}
	if in.Rev != nil && *in.Rev != stored.Rev {
		return Summary{}, ErrStale
	}
	before := stored
	applyRecords(&stored, in)
	stored.Rev++
	if err := validateChange(stored, before.Entries); err != nil {
		return Summary{}, err
	}
	f.docs[id] = stored
	f.addChanges(id, owner, "update", diffDocs("update", before, stored))
	return Summary{ID: id, Rev: stored.Rev, Name: stored.Company, Accounts: len(stored.Accounts), Entries: len(stored.Entries)}, nil
}

func (f *fakeStore) Merge(_ context.Context, owner, id string, incoming Doc) (Doc, MergeStats, error) {
	f.lastUser = owner
	if err := validateWithoutEntries(incoming); err != nil {
		return Doc{}, MergeStats{}, err
	}
	doc, ok := f.docs[id]
	if !ok || f.owners[id] != owner || !f.live(id) {
		return Doc{}, MergeStats{}, auth.ErrNotFound
	}
	before := doc
	stats := merge(&doc, incoming)
	doc.Rev++
	if err := validateWithoutEntries(doc); err != nil {
		return Doc{}, MergeStats{}, err
	}
	f.docs[id] = doc
	f.addChanges(id, owner, "merge", diffDocs("merge", before, doc))
	return doc, stats, nil
}

func (f *fakeStore) Delete(_ context.Context, owner, id string) error {
	f.lastUser = owner
	if _, ok := f.docs[id]; !ok || f.owners[id] != owner || !f.live(id) {
		return auth.ErrNotFound
	}
	f.deleted[id] = time.Now()
	f.addChanges(id, owner, "delete", []Change{{Action: "delete", Section: "company", Before: json.RawMessage(`{"deleted":false}`), After: json.RawMessage(`{"deleted":true}`)}})
	return nil
}

func (f *fakeStore) ListDeleted(_ context.Context, owner string) ([]Summary, error) {
	out := []Summary{}
	for id, doc := range f.docs {
		if f.owners[id] == owner {
			if at, gone := f.deleted[id]; gone {
				out = append(out, Summary{ID: id, Name: doc.Company, Accounts: len(doc.Accounts), Entries: len(doc.Entries), DeletedAt: &at})
			}
		}
	}
	return out, nil
}

func (f *fakeStore) Restore(_ context.Context, owner, id string) (Summary, error) {
	doc, ok := f.docs[id]
	if _, gone := f.deleted[id]; !ok || f.owners[id] != owner || !gone {
		return Summary{}, auth.ErrNotFound
	}
	if err := validatePeriodDates(doc.CompanyInfo); err != nil {
		return Summary{}, fmt.Errorf("%w: %v", ErrInvalidCompany, err)
	}
	delete(f.deleted, id)
	f.addChanges(id, owner, "restore", []Change{{Action: "restore", Section: "company", Before: json.RawMessage(`{"deleted":true}`), After: json.RawMessage(`{"deleted":false}`)}})
	return Summary{ID: id, Rev: doc.Rev, Name: doc.Company, Accounts: len(doc.Accounts), Entries: len(doc.Entries)}, nil
}

func (f *fakeStore) ListChanges(_ context.Context, owner, id string, limit int, before int64) ([]Change, error) {
	if _, ok := f.docs[id]; !ok || f.owners[id] != owner || !f.live(id) {
		return nil, auth.ErrNotFound
	}
	if limit <= 0 {
		limit = defaultChangeLimit
	}
	if limit > maxChangeLimit {
		limit = maxChangeLimit
	}
	out := []Change{}
	for i := len(f.changes) - 1; i >= 0 && len(out) < limit; i-- {
		c := f.changes[i]
		if c.CompanyID != id {
			continue
		}
		if before > 0 && c.ID >= before {
			continue
		}
		out = append(out, c)
	}
	return out, nil
}

type fakeAuth struct {
	principal auth.Principal
	authErr   error
	guardErr  error
}

func (f *fakeAuth) Authenticate(*http.Request) (auth.Principal, error) {
	return f.principal, f.authErr
}

func (f *fakeAuth) Guard(*http.Request) error { return f.guardErr }

type boundAuth struct{ fakeAuth }

func (b *boundAuth) SessionBinding(auth.Principal) string { return "bound" }

const testID = "0123456789abcdef0123456789abcdef"

func owner(id string) auth.Principal { return auth.Principal{User: auth.User{ID: id}} }

func do(t *testing.T, h http.Handler, method, path, body string, headers map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	for k, v := range headers {
		r.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func decodeBody(t *testing.T, w *httptest.ResponseRecorder, v any) {
	t.Helper()
	if err := json.Unmarshal(w.Body.Bytes(), v); err != nil {
		t.Fatalf("decode %q: %v", w.Body.String(), err)
	}
}

func TestHandlerUnauthenticated(t *testing.T) {
	store := newFakeStore()
	h := NewHandler(store, &fakeAuth{authErr: errors.New("no session")})
	for _, tc := range []struct{ method, path, body string }{
		{http.MethodGet, "/api/v1/companies", ""},
		{http.MethodPost, "/api/v1/companies", `{"company":"X"}`},
		{http.MethodGet, "/api/v1/companies/" + testID, ""},
		{http.MethodPut, "/api/v1/companies/" + testID, `{"company":"X"}`},
		{http.MethodPost, "/api/v1/companies/" + testID + "/import", `{"company":"X"}`},
	} {
		if w := do(t, h, tc.method, tc.path, tc.body, nil); w.Code != http.StatusUnauthorized {
			t.Errorf("%s %s: %d, want 401", tc.method, tc.path, w.Code)
		}
	}
}

func TestHandlerGuardRejectsUnsafeRequests(t *testing.T) {
	h := NewHandler(newFakeStore(), &fakeAuth{principal: owner("owner-a"), guardErr: errors.New("bad origin")})
	for _, tc := range []struct{ method, path, body string }{
		{http.MethodPost, "/api/v1/companies", `{"company":"X"}`},
		{http.MethodPut, "/api/v1/companies/" + testID, `{"company":"X"}`},
		{http.MethodPost, "/api/v1/companies/" + testID + "/import", `{"company":"X"}`},
	} {
		if w := do(t, h, tc.method, tc.path, tc.body, nil); w.Code != http.StatusForbidden {
			t.Errorf("%s %s: %d, want 403", tc.method, tc.path, w.Code)
		}
	}
}

func TestHandlerSessionBinding(t *testing.T) {
	store := newFakeStore()
	store.docs[testID] = Doc{Company: "X"}
	store.owners[testID] = "owner-a"
	h := NewHandler(store, &boundAuth{fakeAuth{principal: owner("owner-a")}})
	path := "/api/v1/companies/" + testID
	for _, binding := range []string{"", "wrong"} {
		headers := map[string]string{}
		if binding != "" {
			headers["X-Session-Binding"] = binding
		}
		if w := do(t, h, http.MethodGet, path, "", headers); w.Code != http.StatusUnauthorized {
			t.Errorf("binding %q: %d, want 401", binding, w.Code)
		}
	}
	if w := do(t, h, http.MethodGet, path, "", map[string]string{"X-Session-Binding": "bound"}); w.Code != http.StatusOK {
		t.Fatalf("bound request: %d, want 200", w.Code)
	}
}

func TestHandlerListAndCreate(t *testing.T) {
	store := newFakeStore()
	h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})

	w := do(t, h, http.MethodGet, "/api/v1/companies", "", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("empty list: %d", w.Code)
	}
	var list struct {
		Companies []Summary `json:"companies"`
	}
	decodeBody(t, w, &list)
	if len(list.Companies) != 0 {
		t.Fatalf("empty list returned %d rows", len(list.Companies))
	}

	w = do(t, h, http.MethodPost, "/api/v1/companies", `{"company":"One","accounts":[{"id":"1000"}]}`, nil)
	if w.Code != http.StatusCreated {
		t.Fatalf("create: %d body=%s", w.Code, w.Body.String())
	}
	var sum Summary
	decodeBody(t, w, &sum)
	if sum.ID != testID || sum.Name != "One" || sum.Accounts != 1 {
		t.Fatalf("create summary: %+v", sum)
	}
	if store.lastUser != "owner-a" {
		t.Fatalf("store saw owner %q", store.lastUser)
	}

	w = do(t, h, http.MethodGet, "/api/v1/companies", "", nil)
	decodeBody(t, w, &list)
	if len(list.Companies) != 1 || list.Companies[0].ID != testID || list.Companies[0].Name != "One" {
		t.Fatalf("list: %+v", list.Companies)
	}

	if w := do(t, h, http.MethodPost, "/api/v1/companies", `{`, nil); w.Code != http.StatusBadRequest {
		t.Fatalf("bad JSON: %d, want 400", w.Code)
	}
}

func TestHandlerGetAndMerge(t *testing.T) {
	store := newFakeStore()
	store.docs[testID] = Doc{Rev: 1, Company: "One", Accounts: []Account{{ID: "1000"}}}
	store.owners[testID] = "owner-a"
	h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})
	path := "/api/v1/companies/" + testID

	w := do(t, h, http.MethodGet, path, "", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("get: %d", w.Code)
	}
	var doc Doc
	decodeBody(t, w, &doc)
	if doc.Company != "One" || len(doc.Accounts) != 1 {
		t.Fatalf("get: %+v", doc)
	}

	w = do(t, h, http.MethodGet, "/api/v1/companies/short", "", nil)
	if w.Code != http.StatusNotFound {
		t.Fatalf("short id: %d, want 404", w.Code)
	}
	w = do(t, h, http.MethodGet, "/api/v1/companies/ffffffffffffffffffffffffffffffff", "", nil)
	if w.Code != http.StatusNotFound {
		t.Fatalf("unknown id: %d, want 404", w.Code)
	}

	w = do(t, h, http.MethodPost, path+"/import", `{"company":"Two","accounts":[{"id":"1000"},{"id":"2000"}]}`, nil)
	if w.Code != http.StatusOK {
		t.Fatalf("merge: %d body=%s", w.Code, w.Body.String())
	}
	var merged struct {
		Company Doc        `json:"company"`
		Stats   MergeStats `json:"stats"`
	}
	decodeBody(t, w, &merged)
	if merged.Company.Company != "One" || len(merged.Company.Accounts) != 2 || merged.Stats.AddedAccounts != 1 {
		t.Fatalf("merge: %+v", merged)
	}
	if merged.Company.Rev != 2 {
		t.Fatalf("merge rev = %d, want 2", merged.Company.Rev)
	}

	w = do(t, h, http.MethodPost, "/api/v1/companies/ffffffffffffffffffffffffffffffff/import", `{"company":"X"}`, nil)
	if w.Code != http.StatusNotFound {
		t.Fatalf("merge unknown id: %d, want 404", w.Code)
	}
}

func TestHandlerOwnerIsolation(t *testing.T) {
	store := newFakeStore()
	store.docs[testID] = Doc{Company: "One"}
	store.owners[testID] = "owner-a"
	h := NewHandler(store, &fakeAuth{principal: owner("owner-b")})
	if w := do(t, h, http.MethodGet, "/api/v1/companies/"+testID, "", nil); w.Code != http.StatusNotFound {
		t.Fatalf("other owner get: %d, want 404", w.Code)
	}
	if w := do(t, h, http.MethodGet, "/api/v1/companies", "", nil); w.Code != http.StatusOK {
		t.Fatalf("other owner list: %d", w.Code)
	}
}

func TestHandlerUpdatePersistsCompanyInfo(t *testing.T) {
	store := newFakeStore()
	store.docs[testID] = Doc{Company: "Old Name", Accounts: []Account{{ID: "1000"}}, Entries: []Entry{{Date: "2026-01-01"}}}
	store.owners[testID] = "owner-a"
	h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})
	path := "/api/v1/companies/" + testID

	w := do(t, h, http.MethodPut, path, `{"company":" New Name ","companyInfo":{"name":"New Name","address":"1 Test Way","city":"Testville","website":"https://example.invalid"}}`, nil)
	if w.Code != http.StatusOK {
		t.Fatalf("update: %d body=%s", w.Code, w.Body.String())
	}
	var sum Summary
	decodeBody(t, w, &sum)
	if sum.ID != testID || sum.Name != "New Name" || sum.Accounts != 1 || sum.Entries != 1 {
		t.Fatalf("update summary: %+v", sum)
	}

	// Rename is visible in the saved list, and the data the editor never showed survives.
	w = do(t, h, http.MethodGet, "/api/v1/companies", "", nil)
	var list struct {
		Companies []Summary `json:"companies"`
	}
	decodeBody(t, w, &list)
	if len(list.Companies) != 1 || list.Companies[0].Name != "New Name" {
		t.Fatalf("list after rename: %+v", list.Companies)
	}
	if got := store.docs[testID]; len(got.Accounts) != 1 || len(got.Entries) != 1 || got.CompanyInfo == nil || got.CompanyInfo.City != "Testville" {
		t.Fatalf("stored doc: %+v", got)
	}

	// Blank, whitespace-only and over-long names are rejected and leave the name alone.
	for _, body := range []string{`{"company":""}`, `{"company":"   "}`, `{"company":"` + strings.Repeat("x", 121) + `"}`} {
		if w := do(t, h, http.MethodPut, path, body, nil); w.Code != http.StatusBadRequest {
			t.Errorf("update %q: %d, want 400", body, w.Code)
		}
	}
	if store.docs[testID].Company != "New Name" {
		t.Fatalf("rejected update renamed the company: %q", store.docs[testID].Company)
	}

	// 120 characters is still accepted (the limit is exactly 120).
	if w := do(t, h, http.MethodPut, path, `{"company":"`+strings.Repeat("y", 120)+`"}`, nil); w.Code != http.StatusOK {
		t.Fatalf("update at limit: %d body=%s", w.Code, w.Body.String())
	}
}

func TestHandlerUpdateOwnerIsolationAndUnknownID(t *testing.T) {
	store := newFakeStore()
	store.docs[testID] = Doc{Company: "One"}
	store.owners[testID] = "owner-a"
	body := `{"company":"Renamed"}`

	h := NewHandler(store, &fakeAuth{principal: owner("owner-b")})
	if w := do(t, h, http.MethodPut, "/api/v1/companies/"+testID, body, nil); w.Code != http.StatusNotFound {
		t.Fatalf("other owner update: %d, want 404", w.Code)
	}
	if w := do(t, h, http.MethodPut, "/api/v1/companies/ffffffffffffffffffffffffffffffff", body, nil); w.Code != http.StatusNotFound {
		t.Fatalf("unknown id update: %d, want 404", w.Code)
	}
	if w := do(t, h, http.MethodPut, "/api/v1/companies/short", body, nil); w.Code != http.StatusNotFound {
		t.Fatalf("short id update: %d, want 404", w.Code)
	}
	if store.docs[testID].Company != "One" {
		t.Fatalf("owner-b changed owner-a's company: %q", store.docs[testID].Company)
	}
}

func TestHandlerUpdateRequiresBoundSession(t *testing.T) {
	store := newFakeStore()
	store.docs[testID] = Doc{Company: "One"}
	store.owners[testID] = "owner-a"
	h := NewHandler(store, &boundAuth{fakeAuth{principal: owner("owner-a")}})
	path := "/api/v1/companies/" + testID
	body := `{"company":"Renamed"}`
	if w := do(t, h, http.MethodPut, path, body, nil); w.Code != http.StatusUnauthorized {
		t.Fatalf("unbound update: %d, want 401", w.Code)
	}
	if w := do(t, h, http.MethodPut, path, body, map[string]string{"X-Session-Binding": "bound"}); w.Code != http.StatusOK {
		t.Fatalf("bound update: %d body=%s", w.Code, w.Body.String())
	}
}

func TestHandlerUpdateAllowsDuplicateNames(t *testing.T) {
	store := newFakeStore()
	h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})
	other := "fedcba9876543210fedcba9876543210"
	store.docs[testID] = Doc{Company: "Same"}
	store.owners[testID] = "owner-a"
	store.docs[other] = Doc{Company: "Same"}
	store.owners[other] = "owner-a"
	if w := do(t, h, http.MethodPut, "/api/v1/companies/"+testID, `{"company":"Same"}`, nil); w.Code != http.StatusOK {
		t.Fatalf("duplicate name update: %d", w.Code)
	}
	list, err := store.List(context.Background(), "owner-a")
	if err != nil || len(list) != 2 {
		t.Fatalf("duplicate names: %d rows, err=%v", len(list), err)
	}
}

func TestHandlerSaveRecordsKeepsUntouchedSections(t *testing.T) {
	store := newFakeStore()
	store.docs[testID] = Doc{Rev: 1, Company: "Synthetic Co", Accounts: []Account{{ID: "1000"}}, Employees: []Employee{{ID: "E1", Name: "Old"}}, Entries: []Entry{{Date: "2026-01-01"}}}
	store.owners[testID] = "owner-a"
	h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})
	path := "/api/v1/companies/" + testID + "/records"

	body := `{"rev":1,"employees":[{"id":"E1","name":"Rep","kind":"Sales Rep","commission":12.34,"inactive":true,"address":"1 Test Way"}],` +
		`"creditMemos":[{"id":"CM001","customer":"C1","date":"2026-12-05","creditNo":"CM001","lines":[{"item":"I1","qty":1,"price":25}],"tax":0,"appliedTo":"INV1"}],` +
		`"records":{"sales.invoices":[{"id":"INV1","credits":[{"id":"CM001","amount":25}]}]}}`
	if w := do(t, h, http.MethodPut, path, body, nil); w.Code != http.StatusOK {
		t.Fatalf("save records: %d %s", w.Code, w.Body.String())
	}
	got := store.docs[testID]
	if len(got.Employees) != 1 || got.Employees[0].Commission != 12.34 || !got.Employees[0].Inactive || got.Employees[0].Address != "1 Test Way" {
		t.Fatalf("employees: %+v", got.Employees)
	}
	if len(got.Accounts) != 1 || len(got.Entries) != 1 {
		t.Fatalf("sections the request omitted must stay: accounts=%d entries=%d", len(got.Accounts), len(got.Entries))
	}
	if len(got.CreditMemos) != 1 || got.CreditMemos[0].AppliedTo != "INV1" || string(got.Records["sales.invoices"]) == "" {
		t.Fatalf("credits/records not stored: %+v", got)
	}
	// An explicitly empty list clears that section; an unknown list or a non-array is refused.
	if w := do(t, h, http.MethodPut, path, `{"rev":2,"entries":[]}`, nil); w.Code != http.StatusOK || len(store.docs[testID].Entries) != 0 {
		t.Fatalf("empty entries: %d", w.Code)
	}
	for _, bad := range []string{`{"rev":3,"records":{"evil":[]}}`, `{"rev":3,"records":{"sales.invoices":{"a":1}}}`, `{"rev":3,"records":{"sales.invoices":[1]}}`} {
		if w := do(t, h, http.MethodPut, path, bad, nil); w.Code != http.StatusBadRequest {
			t.Errorf("%s: %d, want 400", bad, w.Code)
		}
	}
	other := NewHandler(store, &fakeAuth{principal: owner("owner-b")})
	if w := do(t, other, http.MethodPut, path, `{"rev":3}`, nil); w.Code != http.StatusNotFound {
		t.Fatalf("other owner: %d, want 404", w.Code)
	}
	blocked := NewHandler(store, &fakeAuth{principal: owner("owner-a"), guardErr: errors.New("csrf")})
	if w := do(t, blocked, http.MethodPut, path, `{"rev":3}`, nil); w.Code != http.StatusForbidden {
		t.Fatalf("guard: %d, want 403", w.Code)
	}
}

// Card 248: a memorized template is part of the company document. What the browser
// autosaves (a run advances nextDate and stamps lastRun) must come back on reload.
func TestHandlerMemorizedTemplateRoundTrip(t *testing.T) {
	store := newFakeStore()
	store.docs[testID] = Doc{Company: "Synthetic Co"}
	store.owners[testID] = "owner-a"
	h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})
	path := "/api/v1/companies/" + testID + "/records"
	body := `{"rev":0,"memorized":[{"id":"MEM001","name":"Monthly stock invoice","kind":"invoice","frequency":"monthly",` +
		`"nextDate":"2027-02-28","lastRun":"2027-01-31","body":{"customer":"C001","taxCode":"TAX001","lines":[{"item":"I001","qty":4,"price":25}]}}]}`
	if w := do(t, h, http.MethodPut, path, body, nil); w.Code != http.StatusOK {
		t.Fatalf("save memorized: %d %s", w.Code, w.Body.String())
	}
	w := do(t, h, http.MethodGet, "/api/v1/companies/"+testID, "", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("load company: %d %s", w.Code, w.Body.String())
	}
	var got Doc
	decodeBody(t, w, &got)
	if len(got.Memorized) != 1 {
		t.Fatalf("memorized templates restored: %+v", got.Memorized)
	}
	m := got.Memorized[0]
	if m.ID != "MEM001" || m.NextDate != "2027-02-28" || m.LastRun != "2027-01-31" || m.Kind != "invoice" || m.Frequency != "monthly" {
		t.Fatalf("memorized template lost fields: %+v", m)
	}
	var tmplBody struct{ Customer, TaxCode string }
	if err := json.Unmarshal(m.Body, &tmplBody); err != nil || tmplBody.Customer != "C001" || tmplBody.TaxCode != "TAX001" {
		t.Fatalf("template body lost: %s (%v)", m.Body, err)
	}
}

// Card 250: deleting a company is owner-scoped, CSRF-guarded, bound to the session,
// and a repeat delete is 404. Other owners' companies survive every attempt.
func TestHandlerDeleteCompany(t *testing.T) {
	path := "/api/v1/companies/" + testID + "?confirm=DELETE"
	other := "fedcba9876543210fedcba9876543210"
	newStore := func() *fakeStore {
		s := newFakeStore()
		s.docs[testID] = Doc{Company: "Mine"}
		s.owners[testID] = "owner-a"
		s.docs[other] = Doc{Company: "Theirs"}
		s.owners[other] = "owner-b"
		return s
	}

	t.Run("confirmation is required and the company survives", func(t *testing.T) {
		for _, p := range []string{"/api/v1/companies/" + testID, "/api/v1/companies/" + testID + "?confirm=yes-please", "/api/v1/companies/" + testID + "?confirm="} {
			store := newStore()
			h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})
			if w := do(t, h, http.MethodDelete, p, "", nil); w.Code != http.StatusBadRequest {
				t.Fatalf("%s: %d, want 400", p, w.Code)
			}
			if _, ok := store.docs[testID]; !ok {
				t.Fatalf("%s: unconfirmed delete removed the company", p)
			}
		}
	})

	t.Run("owner isolation", func(t *testing.T) {
		store := newStore()
		h := NewHandler(store, &fakeAuth{principal: owner("owner-b")})
		if w := do(t, h, http.MethodDelete, path, "", nil); w.Code != http.StatusNotFound {
			t.Fatalf("other owner delete: %d, want 404", w.Code)
		}
		if _, ok := store.docs[testID]; !ok {
			t.Fatal("other owner deleted owner-a's company")
		}
	})

	t.Run("repeat delete is 404", func(t *testing.T) {
		store := newStore()
		h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})
		if w := do(t, h, http.MethodDelete, path, "", nil); w.Code != http.StatusOK {
			t.Fatalf("first delete: %d body=%s", w.Code, w.Body.String())
		}
		if w := do(t, h, http.MethodDelete, path, "", nil); w.Code != http.StatusNotFound {
			t.Fatalf("repeat delete: %d, want 404", w.Code)
		}
	})

	t.Run("csrf missing is 403 and keeps the company", func(t *testing.T) {
		store := newStore()
		h := NewHandler(store, &fakeAuth{principal: owner("owner-a"), guardErr: errors.New("no csrf")})
		if w := do(t, h, http.MethodDelete, path, "", nil); w.Code != http.StatusForbidden {
			t.Fatalf("no csrf delete: %d, want 403", w.Code)
		}
		if _, ok := store.docs[testID]; !ok {
			t.Fatal("unguarded delete removed the company")
		}
	})

	t.Run("bound session is required", func(t *testing.T) {
		store := newStore()
		h := NewHandler(store, &boundAuth{fakeAuth{principal: owner("owner-a")}})
		if w := do(t, h, http.MethodDelete, path, "", nil); w.Code != http.StatusUnauthorized {
			t.Fatalf("unbound delete: %d, want 401", w.Code)
		}
		if _, ok := store.docs[testID]; !ok {
			t.Fatal("unbound delete removed the company")
		}
	})

	t.Run("unknown and short ids are 404", func(t *testing.T) {
		store := newStore()
		h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})
		for _, p := range []string{"/api/v1/companies/ffffffffffffffffffffffffffffffff?confirm=DELETE", "/api/v1/companies/short"} {
			if w := do(t, h, http.MethodDelete, p, "", nil); w.Code != http.StatusNotFound {
				t.Fatalf("%s: %d, want 404", p, w.Code)
			}
		}
	})

	t.Run("success removes it from the list", func(t *testing.T) {
		store := newStore()
		h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})
		if w := do(t, h, http.MethodDelete, path, "", nil); w.Code != http.StatusOK {
			t.Fatalf("delete: %d", w.Code)
		}
		w := do(t, h, http.MethodGet, "/api/v1/companies", "", nil)
		var list struct {
			Companies []Summary `json:"companies"`
		}
		decodeBody(t, w, &list)
		if len(list.Companies) != 0 {
			t.Fatalf("list after delete: %+v", list.Companies)
		}
		if w := do(t, h, http.MethodGet, path, "", nil); w.Code != http.StatusNotFound {
			t.Fatalf("get after delete: %d, want 404", w.Code)
		}
		if _, ok := store.docs[other]; !ok {
			t.Fatal("deleting owner-a's company removed owner-b's company")
		}
	})
}

// Every path that writes Company Information uses the same calendar rule:
// malformed fiscal dates are a 400 instead of a company with no periods.
func TestHandlerRejectsMalformedFiscalDates(t *testing.T) {
	store := newFakeStore()
	h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})
	good := Doc{Rev: 1, Company: "One", CompanyInfo: &CompanyInfo{Name: "One", FiscalYearStart: "2026-01-01", ClosedThrough: "2026-06-30"}}
	store.docs[testID] = good
	store.owners[testID] = "owner-a"

	for _, bad := range []string{`"2027-13-01"`, `"not-a-date"`, `"2027-02-30"`, `"01/01/2027"`} {
		body := `{"company":"One","companyInfo":{"name":"One","fiscalYearStart":` + bad + `}}`
		if w := do(t, h, http.MethodPost, "/api/v1/companies", body, nil); w.Code != http.StatusBadRequest {
			t.Errorf("create with fiscalYearStart %s: %d, want 400", bad, w.Code)
		}
		body = `{"company":"One","companyInfo":{"name":"One","closedThrough":` + bad + `}}`
		if w := do(t, h, http.MethodPost, "/api/v1/companies", body, nil); w.Code != http.StatusBadRequest {
			t.Errorf("create with closedThrough %s: %d, want 400", bad, w.Code)
		}
		body = `{"company":"One","companyInfo":{"name":"One","fiscalYearStart":` + bad + `}}`
		if w := do(t, h, http.MethodPut, "/api/v1/companies/"+testID, body, nil); w.Code != http.StatusBadRequest {
			t.Errorf("update with fiscalYearStart %s: %d, want 400", bad, w.Code)
		}
		if w := do(t, h, http.MethodPost, "/api/v1/companies/"+testID+"/import", body, nil); w.Code != http.StatusBadRequest {
			t.Errorf("import with fiscalYearStart %s: %d, want 400", bad, w.Code)
		}
		records := `{"rev":1,"periods":{"fiscalYearStart":` + bad + `}}`
		if w := do(t, h, http.MethodPut, "/api/v1/companies/"+testID+"/records", records, nil); w.Code != http.StatusBadRequest {
			t.Errorf("records periods with fiscalYearStart %s: %d, want 400", bad, w.Code)
		}
	}

	// Restore writes the stored CompanyInfo back, so it refuses the same dates.
	store.docs[testID] = Doc{Rev: 1, Company: "One", CompanyInfo: &CompanyInfo{Name: "One", FiscalYearStart: "2027-13-01"}}
	store.deleted[testID] = time.Now()
	if w := do(t, h, http.MethodPost, "/api/v1/companies/"+testID+"/restore", "", nil); w.Code != http.StatusBadRequest {
		t.Fatalf("restore with malformed stored fiscal date: %d, want 400", w.Code)
	}
}

// Non-finite journal amounts fail inside encoding/json. The handler still answers
// with the journal code and a plain sentence, while unparseable JSON stays generic.
func TestHandlerJournalAmountDecodeErrors(t *testing.T) {
	store := newFakeStore()
	store.docs[testID] = Doc{Rev: 1, Company: "One"}
	store.owners[testID] = "owner-a"
	h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})

	amounts := []string{
		`1e400`,
		`"NaN"`,
		`NaN`,
		`Infinity`,
	}
	for _, amount := range amounts {
		entry := `{"date":"2026-01-01","ref":"JE-1","lines":[{"account":"1000","debit":` + amount + `,"credit":0}]}`
		for _, tc := range []struct {
			name, method, path, body string
		}{
			{"create", http.MethodPost, "/api/v1/companies", `{"company":"One","accounts":[{"id":"1000"}],"entries":[` + entry + `]}`},
			{"update", http.MethodPut, "/api/v1/companies/" + testID, `{"company":"One","entries":[` + entry + `]}`},
			{"records", http.MethodPut, "/api/v1/companies/" + testID + "/records", `{"rev":1,"entries":[` + entry + `]}`},
			{"import", http.MethodPost, "/api/v1/companies/" + testID + "/import", `{"company":"One","accounts":[{"id":"1000"}],"entries":[` + entry + `]}`},
		} {
			w := do(t, h, tc.method, tc.path, tc.body, nil)
			if w.Code != http.StatusBadRequest {
				t.Errorf("%s amount %s: %d, want 400", tc.name, amount, w.Code)
				continue
			}
			var body map[string]string
			decodeBody(t, w, &body)
			if body["error"] != "entry_bad_amount" {
				t.Errorf("%s amount %s: code %q, want entry_bad_amount", tc.name, amount, body["error"])
			}
			if strings.TrimSpace(body["message"]) == "" {
				t.Errorf("%s amount %s: empty message", tc.name, amount)
			}
		}
	}

	// Truly unparseable JSON keeps the generic code.
	for _, body := range []string{`{"company":"One","entries":[`, `{"company":"One",}`, `{"company":"One","entries":"not-an-array"}`} {
		w := do(t, h, http.MethodPost, "/api/v1/companies", body, nil)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("bad JSON %q: %d, want 400", body, w.Code)
		}
		var got map[string]string
		decodeBody(t, w, &got)
		if got["error"] != "bad_request" {
			t.Errorf("bad JSON %q: code %q, want bad_request", body, got["error"])
		}
	}
}
