package company

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"testing"
	"time"

	"sage/server/internal/auth"
	"sage/server/internal/pgstore"
)

func TestHandlerExportCompanyFile(t *testing.T) {
	store := newFakeStore()
	store.docs[testID] = Doc{Company: "Synthetic Co", Accounts: []Account{{ID: "1000", Desc: "Cash"}}, Entries: []Entry{}}
	store.tenants[testID] = "owner-a"
	h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})

	w := do(t, h, http.MethodGet, "/api/v1/companies/"+testID+"/export", "", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("export: %d body=%s", w.Code, w.Body.String())
	}
	cd := w.Header().Get("Content-Disposition")
	if !strings.HasPrefix(cd, `attachment; filename="figtree-Synthetic-Co-`) || !strings.HasSuffix(cd, `.json"`) {
		t.Fatalf("content-disposition: %q", cd)
	}
	var file companyFile
	decodeBody(t, w, &file)
	if file.Format != "figtree-company" || file.Version != 1 || file.ExportedAt.IsZero() ||
		file.Company.Company != "Synthetic Co" || len(file.Company.Accounts) != 1 {
		t.Fatalf("export shape: %+v", file)
	}

	if w := do(t, NewHandler(store, &fakeAuth{principal: owner("owner-b")}), http.MethodGet, "/api/v1/companies/"+testID+"/export", "", nil); w.Code != http.StatusNotFound {
		t.Fatalf("other owner export: %d, want 404", w.Code)
	}
}

func TestHandlerDeletedCompanyIsInvisibleUntilRestored(t *testing.T) {
	store := newFakeStore()
	store.docs[testID] = Doc{Company: "Synthetic Del Co", Accounts: []Account{{ID: "1000"}}, Entries: []Entry{}}
	store.tenants[testID] = "owner-a"
	h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})
	base := "/api/v1/companies/" + testID

	if w := do(t, h, http.MethodDelete, base+"?confirm=DELETE", "", nil); w.Code != http.StatusOK {
		t.Fatalf("delete: %d body=%s", w.Code, w.Body.String())
	}
	for _, tc := range []struct{ method, path, body string }{
		{http.MethodGet, base, ""},
		{http.MethodGet, base + "/export", ""},
		{http.MethodPut, base, `{"company":"Ghost"}`},
		{http.MethodPut, base + "/records", `{"rev":2}`},
		{http.MethodPost, base + "/import", `{"company":"Ghost"}`},
		{http.MethodDelete, base + "?confirm=DELETE", ""},
	} {
		if w := do(t, h, tc.method, tc.path, tc.body, nil); w.Code != http.StatusNotFound {
			t.Errorf("%s %s after delete: %d, want 404", tc.method, tc.path, w.Code)
		}
	}
	var list struct {
		Companies []Summary `json:"companies"`
	}
	decodeBody(t, do(t, h, http.MethodGet, "/api/v1/companies", "", nil), &list)
	if len(list.Companies) != 0 {
		t.Fatalf("deleted company still listed: %+v", list.Companies)
	}
	decodeBody(t, do(t, h, http.MethodGet, "/api/v1/companies/deleted", "", nil), &list)
	if len(list.Companies) != 1 || list.Companies[0].DeletedAt == nil {
		t.Fatalf("recently deleted list: %+v", list.Companies)
	}

	w := do(t, h, http.MethodPost, base+"/restore", "", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("restore: %d body=%s", w.Code, w.Body.String())
	}
	if w := do(t, h, http.MethodGet, base, "", nil); w.Code != http.StatusOK {
		t.Fatalf("get after restore: %d", w.Code)
	}
	decodeBody(t, do(t, h, http.MethodGet, "/api/v1/companies/deleted", "", nil), &list)
	if len(list.Companies) != 0 {
		t.Fatalf("restored company still in recently deleted: %+v", list.Companies)
	}
	if w := do(t, NewHandler(store, &fakeAuth{principal: owner("owner-b")}), http.MethodPost, base+"/restore", "", nil); w.Code != http.StatusNotFound {
		t.Fatalf("other owner restore: %d, want 404", w.Code)
	}
}

func TestHandlerRestoreRequiresGuard(t *testing.T) {
	store := newFakeStore()
	store.docs[testID] = Doc{Company: "Synthetic Co"}
	store.tenants[testID] = "owner-a"
	store.deleted[testID] = time.Now()
	h := NewHandler(store, &fakeAuth{principal: owner("owner-a"), guardErr: errors.New("no csrf")})
	if w := do(t, h, http.MethodPost, "/api/v1/companies/"+testID+"/restore", "", nil); w.Code != http.StatusForbidden {
		t.Fatalf("unguarded restore: %d, want 403", w.Code)
	}
	if _, gone := store.deleted[testID]; !gone {
		t.Fatal("unguarded restore brought the company back")
	}
}

func TestPGDeletedCompanyRestoreAndPurge(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	created, err := s.Create(ctx, acc("owner-a"), "owner-a", Doc{Company: "Synthetic Del Co", Accounts: []Account{{ID: "1000"}}, Entries: []Entry{}})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Delete(ctx, acc("owner-a"), created.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Get(ctx, acc("owner-a"), created.ID); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("get deleted: %v", err)
	}
	if list, err := s.List(ctx, acc("owner-a")); err != nil || len(list) != 0 {
		t.Fatalf("list deleted: %+v %v", list, err)
	}
	if list, err := s.ListDeleted(ctx, acc("owner-a")); err != nil || len(list) != 1 || list[0].DeletedAt == nil {
		t.Fatalf("list recently deleted: %+v %v", list, err)
	}
	if _, err := s.SaveRecords(ctx, acc("owner-a"), created.ID, RecordsDoc{}); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("autosave after delete: %v", err)
	}
	if _, err := s.Update(ctx, acc("owner-a"), created.ID, Doc{Company: "Ghost"}); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("rename after delete: %v", err)
	}
	if _, _, err := s.Merge(ctx, acc("owner-a"), created.ID, Doc{Company: "Ghost"}); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("merge after delete: %v", err)
	}

	restored, err := s.Restore(ctx, acc("owner-a"), created.ID)
	if err != nil || restored.ID != created.ID || restored.Name != "Synthetic Del Co" {
		t.Fatalf("restore: %+v %v", restored, err)
	}
	if _, err := s.Get(ctx, acc("owner-a"), created.ID); err != nil {
		t.Fatalf("get after restore: %v", err)
	}
	if _, err := s.Restore(ctx, acc("owner-a"), created.ID); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("restore live company: %v", err)
	}

	// A company deleted 31 days ago is purged; one deleted 29 days ago survives.
	if err := s.Delete(ctx, acc("owner-a"), created.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.pool.Exec(ctx, `UPDATE companies SET deleted_at = now() - interval '31 days' WHERE id = $1`, created.ID); err != nil {
		t.Fatal(err)
	}
	recent, err := s.Create(ctx, acc("owner-a"), "owner-a", Doc{Company: "Synthetic Recent Co", Accounts: []Account{}})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Delete(ctx, acc("owner-a"), recent.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.pool.Exec(ctx, `UPDATE companies SET deleted_at = now() - interval '29 days' WHERE id = $1`, recent.ID); err != nil {
		t.Fatal(err)
	}
	if err := pgstore.New(s.pool).Evict(ctx, time.Now()); err != nil {
		t.Fatal(err)
	}
	var count int
	if err := s.pool.QueryRow(ctx, `SELECT count(*) FROM companies WHERE id = $1`, created.ID).Scan(&count); err != nil || count != 0 {
		t.Fatalf("31-day-old deleted row left: count=%d err=%v", count, err)
	}
	if _, err := s.Restore(ctx, acc("owner-a"), recent.ID); err != nil {
		t.Fatalf("restore inside 30 days after eviction: %v", err)
	}
}

func TestExportFileNameIsSafe(t *testing.T) {
	at := time.Date(2026, 12, 9, 0, 0, 0, 0, time.UTC)
	got := exportFileName(`Bad"/Name: <script>`, at)
	if strings.ContainsAny(got, `"/:<>`) {
		t.Fatalf("unsafe filename: %q", got)
	}
	if got != "figtree-Bad--Name---script-2026-12-09.json" {
		t.Fatalf("filename: %q", got)
	}
	raw, _ := json.Marshal(companyFile{Format: "figtree-company", Version: 1, ExportedAt: at, Company: Doc{Company: "X"}})
	if !strings.Contains(string(raw), `"format":"figtree-company"`) {
		t.Fatalf("shape: %s", raw)
	}
}

// An exported company file must carry the six required list sections as JSON
// arrays even when the stored document was saved without them. The stored
// document itself must not be rewritten by a read.
func TestHandlerExportFillsEmptyLists(t *testing.T) {
	store := newFakeStore()
	store.docs[testID] = Doc{Company: "Minimal Co"}
	store.tenants[testID] = "owner-a"
	h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})

	w := do(t, h, http.MethodGet, "/api/v1/companies/"+testID+"/export", "", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("export: %d body=%s", w.Code, w.Body.String())
	}
	var file struct {
		Company map[string]json.RawMessage `json:"company"`
	}
	decodeBody(t, w, &file)
	for _, key := range []string{"accounts", "customers", "vendors", "employees", "items", "entries"} {
		raw, ok := file.Company[key]
		if !ok {
			t.Errorf("export omitted %s", key)
			continue
		}
		if string(raw) == "null" || len(raw) == 0 || raw[0] != '[' {
			t.Errorf("export %s = %s, want []", key, raw)
		}
	}

	stored := store.docs[testID]
	for name, list := range map[string]any{
		"accounts": stored.Accounts, "customers": stored.Customers, "vendors": stored.Vendors,
		"employees": stored.Employees, "items": stored.Items, "entries": stored.Entries,
	} {
		if list != nil {
			// A nil slice stored as-is is the point; a non-nil empty slice means
			// the export mutated the stored document.
			switch v := list.(type) {
			case []Account:
				if v != nil {
					t.Errorf("export replaced stored %s", name)
				}
			case []Party:
				if v != nil {
					t.Errorf("export replaced stored %s", name)
				}
			case []Employee:
				if v != nil {
					t.Errorf("export replaced stored %s", name)
				}
			case []Item:
				if v != nil {
					t.Errorf("export replaced stored %s", name)
				}
			case []Entry:
				if v != nil {
					t.Errorf("export replaced stored %s", name)
				}
			}
		}
	}
}

// A tab that loaded a company before it was deleted must not write over it after
// Restore. Restore advances the revision in the same transaction as the data
// update, so the pre-delete save is refused as stale.
func TestPGRestoreBumpsRevisionSoPreDeleteSaveIsStale(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	created, err := s.Create(ctx, acc("owner-a"), "owner-a", Doc{Company: "Synthetic Rev Co", Accounts: []Account{{ID: "1000"}}, Entries: []Entry{}})
	if err != nil {
		t.Fatal(err)
	}
	rev := created.Rev
	saved, err := s.SaveRecords(ctx, acc("owner-a"), created.ID, RecordsDoc{Rev: &rev, Entries: &[]Entry{{Key: "before-delete", Date: "2026-12-01", Ref: "1", Memo: "kept", Lines: []Line{{Account: "1000", Debit: 10}, {Account: "1000", Credit: 10}}}}})
	if err != nil {
		t.Fatalf("save before delete: %v", err)
	}
	if saved.Rev != rev+1 {
		t.Fatalf("save rev = %d, want %d", saved.Rev, rev+1)
	}
	stale := saved.Rev

	if err := s.Delete(ctx, acc("owner-a"), created.ID); err != nil {
		t.Fatal(err)
	}
	restored, err := s.Restore(ctx, acc("owner-a"), created.ID)
	if err != nil {
		t.Fatalf("restore: %v", err)
	}
	if restored.Rev != stale+1 {
		t.Fatalf("restored rev = %d, want %d", restored.Rev, stale+1)
	}

	// The pre-delete tab still holds `stale`; its save must be refused, not
	// overwrite the restored document.
	if _, err := s.SaveRecords(ctx, acc("owner-a"), created.ID, RecordsDoc{Rev: &stale, Entries: &[]Entry{}}); !errors.Is(err, ErrStale) {
		t.Fatalf("pre-delete save after restore: %v, want ErrStale", err)
	}
	doc, err := s.Get(ctx, acc("owner-a"), created.ID)
	if err != nil {
		t.Fatalf("get after refused save: %v", err)
	}
	if doc.Rev != restored.Rev || len(doc.Entries) != 1 || doc.Entries[0].Key != "before-delete" {
		t.Fatalf("restored document damaged: rev=%d entries=%+v", doc.Rev, doc.Entries)
	}
	if _, err := s.SaveRecords(ctx, acc("owner-a"), created.ID, RecordsDoc{Rev: &doc.Rev, Entries: &[]Entry{}}); err != nil {
		t.Fatalf("current tab save after restore: %v", err)
	}
}

// Card 314: a company file writes money at most two decimals, while a quantity
// keeps its stored precision. A legacy third-decimal amount is rounded once in
// the file, so a restore receives whole cents.
func TestHandlerExportWritesMoneyAtMostTwoDecimals(t *testing.T) {
	store := newFakeStore()
	store.docs[testID] = Doc{
		Company:  "Cents Co",
		Accounts: []Account{{ID: "1000", Desc: "Cash"}},
		Items:    []Item{{ID: "I1", Desc: "Part", Price: 19.999, OnHand: 1.2345}},
		Entries: []Entry{{Key: "legacy", Date: "2026-01-01", Ref: "JE-1", Lines: []Line{
			{Account: "1000", Debit: 10.005}, {Account: "2000", Credit: 10.005},
		}}},
	}
	store.tenants[testID] = "owner-a"
	h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})
	w := do(t, h, http.MethodGet, "/api/v1/companies/"+testID+"/export", "", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("export: %d body=%s", w.Code, w.Body.String())
	}
	body := w.Body.String()
	if strings.Contains(body, "10.005") || !strings.Contains(body, `"debit":10.01`) || !strings.Contains(body, `"credit":10.01`) {
		t.Fatalf("journal amount not written as whole cents: %s", body)
	}
	if strings.Contains(body, "19.999") || !strings.Contains(body, `"price":20`) {
		t.Fatalf("item price not written as whole cents: %s", body)
	}
	if !strings.Contains(body, `"onHand":1.2345`) {
		t.Fatalf("quantity should keep its stored precision: %s", body)
	}
}
