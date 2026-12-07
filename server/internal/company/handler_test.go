package company

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"sage/server/internal/auth"
)

type fakeStore struct {
	docs     map[string]Doc
	owners   map[string]string
	lastUser string
}

func newFakeStore() *fakeStore {
	return &fakeStore{docs: map[string]Doc{}, owners: map[string]string{}}
}

func (f *fakeStore) List(_ context.Context, owner string) ([]Summary, error) {
	f.lastUser = owner
	out := []Summary{}
	for id, doc := range f.docs {
		if f.owners[id] == owner {
			out = append(out, Summary{ID: id, Name: doc.Company, Accounts: len(doc.Accounts), Entries: len(doc.Entries)})
		}
	}
	return out, nil
}

func (f *fakeStore) Create(_ context.Context, owner string, doc Doc) (Summary, error) {
	f.lastUser = owner
	id := "0123456789abcdef0123456789abcdef"
	f.docs[id] = doc
	f.owners[id] = owner
	return Summary{ID: id, Name: doc.Company, Accounts: len(doc.Accounts), Entries: len(doc.Entries)}, nil
}

func (f *fakeStore) Get(_ context.Context, owner, id string) (Doc, error) {
	f.lastUser = owner
	doc, ok := f.docs[id]
	if !ok || f.owners[id] != owner {
		return Doc{}, auth.ErrNotFound
	}
	return doc, nil
}

func (f *fakeStore) Merge(_ context.Context, owner, id string, incoming Doc) (Doc, MergeStats, error) {
	f.lastUser = owner
	doc, ok := f.docs[id]
	if !ok || f.owners[id] != owner {
		return Doc{}, MergeStats{}, auth.ErrNotFound
	}
	stats := merge(&doc, incoming)
	f.docs[id] = doc
	return doc, stats, nil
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
	store.docs[testID] = Doc{Company: "One", Accounts: []Account{{ID: "1000"}}}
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
