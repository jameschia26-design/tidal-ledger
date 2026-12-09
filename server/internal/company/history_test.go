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
)

func historyDoc() Doc {
	return Doc{
		Company:  "History Co",
		Accounts: []Account{{ID: "1000", Desc: "Cash"}, {ID: "3000", Desc: "Equity"}},
		Entries: []Entry{{Key: "guid-1", Date: "2026-01-01", Ref: "JE-1", Posted: true, Lines: []Line{
			{Account: "1000", Debit: 10}, {Account: "3000", Credit: 10},
		}}},
	}
}

// Card 275: a records save that changes a posted entry records one history row in
// the same transaction, naming the user and carrying the entry before and after.
func TestPGChangesPostedEntryEditHasBeforeAfterAndUser(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	sum, err := s.Create(ctx, acc("owner-a"), "owner-a", historyDoc())
	if err != nil {
		t.Fatal(err)
	}
	created, err := s.ListChanges(ctx, acc("owner-a"), sum.ID, 50, 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(created) == 0 {
		t.Fatal("create wrote no history rows")
	}
	foundCreate := false
	for _, c := range created {
		if c.Action == "create" && c.Section == "entries" && strings.Contains(string(c.After), "JE-1") && c.UserID == "owner-a" {
			foundCreate = true
		}
	}
	if !foundCreate {
		t.Fatalf("create rows: %+v", created)
	}

	rev := sum.Rev
	entries := historyDoc().Entries
	entries[0].Lines[0].Debit = 99
	entries[0].Lines[1].Credit = 99
	if _, err := s.SaveRecords(ctx, acc("owner-a"), sum.ID, RecordsDoc{Rev: &rev, Entries: &entries}); err != nil {
		t.Fatal(err)
	}
	rows, err := s.ListChanges(ctx, acc("owner-a"), sum.ID, 50, 0)
	if err != nil {
		t.Fatal(err)
	}
	var edit *Change
	for i := range rows {
		if rows[i].Section == "entries" && rows[i].Action == "update" {
			edit = &rows[i]
		}
	}
	if edit == nil {
		t.Fatalf("no entry update row: %+v", rows)
	}
	if edit.UserID != "owner-a" || edit.Ref != "guid-1" || edit.At.IsZero() {
		t.Fatalf("edit row identity: %+v", edit)
	}
	if !strings.Contains(string(edit.Before), `"debit": 10`) || !strings.Contains(string(edit.After), `"debit": 99`) {
		t.Fatalf("before/after: %s / %s", edit.Before, edit.After)
	}

	// Removing the posted entry leaves a visible row carrying the old entry.
	rev++
	empty := []Entry{}
	if _, err := s.SaveRecords(ctx, acc("owner-a"), sum.ID, RecordsDoc{Rev: &rev, Entries: &empty}); err != nil {
		t.Fatal(err)
	}
	rows, err = s.ListChanges(ctx, acc("owner-a"), sum.ID, 50, 0)
	if err != nil {
		t.Fatal(err)
	}
	removed := false
	for _, row := range rows {
		if row.Section == "entries" && row.Action == "delete" && strings.Contains(string(row.Before), `"debit": 99`) && len(row.After) == 0 {
			removed = true
		}
	}
	if !removed {
		t.Fatalf("no entry delete row: %+v", rows)
	}
}

// A save that validates after the change is computed writes no history at all:
// the data update and the rows share one transaction.
func TestPGChangesFailedSaveWritesNothing(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	sum, err := s.Create(ctx, acc("owner-a"), "owner-a", historyDoc())
	if err != nil {
		t.Fatal(err)
	}
	before, err := s.ListChanges(ctx, acc("owner-a"), sum.ID, 200, 0)
	if err != nil {
		t.Fatal(err)
	}
	rev := sum.Rev
	bad := []Account{{ID: "1000", Desc: "Cash"}, {ID: "1000", Desc: "Duplicate"}}
	if _, err := s.SaveRecords(ctx, acc("owner-a"), sum.ID, RecordsDoc{Rev: &rev, Accounts: &bad}); err == nil {
		t.Fatal("duplicate account ids were accepted")
	}
	after, err := s.ListChanges(ctx, acc("owner-a"), sum.ID, 200, 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(after) != len(before) {
		t.Fatalf("failed save wrote %d history rows (had %d)", len(after)-len(before), len(before))
	}
	// A stale revision is refused before the change as well.
	old := rev - 1
	if _, err := s.SaveRecords(ctx, acc("owner-a"), sum.ID, RecordsDoc{Rev: &old, Entries: &[]Entry{}}); !errors.Is(err, ErrStale) {
		t.Fatalf("stale save: %v", err)
	}
	if again, _ := s.ListChanges(ctx, acc("owner-a"), sum.ID, 200, 0); len(again) != len(before) {
		t.Fatalf("stale save wrote history rows")
	}
}

// Merge, company information, delete and restore each leave an action row.
func TestPGChangesActionsAndCompanyRules(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	sum, err := s.Create(ctx, acc("owner-a"), "owner-a", historyDoc())
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Update(ctx, acc("owner-a"), sum.ID, Doc{Company: "History Co Renamed", CompanyInfo: &CompanyInfo{Name: "History Co Renamed"}}); err != nil {
		t.Fatal(err)
	}
	incoming := Doc{Company: "Import", Accounts: []Account{{ID: "4000", Desc: "Sales"}}}
	if _, _, err := s.Merge(ctx, acc("owner-a"), sum.ID, incoming); err != nil {
		t.Fatal(err)
	}
	if err := s.Delete(ctx, acc("owner-a"), sum.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Restore(ctx, acc("owner-a"), sum.ID); err != nil {
		t.Fatal(err)
	}
	rows, err := s.ListChanges(ctx, acc("owner-a"), sum.ID, 200, 0)
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]bool{"create": false, "update": false, "merge": false, "delete": false, "restore": false}
	for _, row := range rows {
		if _, ok := want[row.Action]; ok {
			want[row.Action] = true
		}
		if row.Action == "merge" && row.Section != "accounts" {
			continue
		}
	}
	for action, seen := range want {
		if !seen {
			t.Fatalf("no %q row: %+v", action, rows)
		}
	}
	var rename *Change
	for i := range rows {
		if rows[i].Action == "update" && rows[i].Section == "company" {
			rename = &rows[i]
		}
	}
	if rename == nil || !strings.Contains(string(rename.Before), "History Co") || !strings.Contains(string(rename.After), "Renamed") {
		t.Fatalf("company update row: %+v", rename)
	}

	// A foreign owner never reads the history.
	if _, err := s.ListChanges(ctx, acc("owner-b"), sum.ID, 50, 0); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("foreign owner: %v", err)
	}
	// A deleted company hides its history with the company itself.
	if err := s.Delete(ctx, acc("owner-a"), sum.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.ListChanges(ctx, acc("owner-a"), sum.ID, 50, 0); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("deleted company: %v", err)
	}
}

func TestPGChangesPaginationNewestFirst(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	sum, err := s.Create(ctx, acc("owner-a"), "owner-a", historyDoc())
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 3; i++ {
		rev := sum.Rev + int64(i)
		entries := []Entry{{Key: "e" + string(rune('a'+i)), Date: "2026-02-01", Ref: "JE-X", Posted: true, Lines: []Line{
			{Account: "1000", Debit: float64(i + 1)}, {Account: "3000", Credit: float64(i + 1)},
		}}}
		if _, err := s.SaveRecords(ctx, acc("owner-a"), sum.ID, RecordsDoc{Rev: &rev, Entries: &entries}); err != nil {
			t.Fatal(err)
		}
	}
	all, err := s.ListChanges(ctx, acc("owner-a"), sum.ID, 200, 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(all) < 5 {
		t.Fatalf("only %d rows", len(all))
	}
	first, err := s.ListChanges(ctx, acc("owner-a"), sum.ID, 2, 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(first) != 2 || first[0].ID != all[0].ID || first[1].ID != all[1].ID {
		t.Fatalf("first page: %+v, all: %+v", first, all)
	}
	second, err := s.ListChanges(ctx, acc("owner-a"), sum.ID, 2, first[1].ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(second) != 2 || second[0].ID >= first[1].ID || second[0].ID != all[2].ID {
		t.Fatalf("second page: %+v", second)
	}
}

// The in-memory store used by the handler tests answers the same read.
func TestHandlerChangesOwnerOnlyAndPaged(t *testing.T) {
	store := newFakeStore()
	store.docs[testID] = historyDoc()
	store.tenants[testID] = "owner-a"
	store.changes = []Change{
		{ID: 1, CompanyID: testID, UserID: "owner-a", Action: "create", Section: "entries", Ref: "guid-1", After: json.RawMessage(`{"ref":"JE-1"}`)},
		{ID: 2, CompanyID: testID, UserID: "owner-a", Action: "update", Section: "entries", Ref: "guid-1", Before: json.RawMessage(`{"debit":10}`), After: json.RawMessage(`{"debit":99}`)},
		{ID: 3, CompanyID: testID, UserID: "owner-a", Action: "delete", Section: "entries", Ref: "guid-1", Before: json.RawMessage(`{"debit":99}`)},
	}
	h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})
	w := do(t, h, http.MethodGet, "/api/v1/companies/"+testID+"/changes?limit=2", "", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("list changes: %d body=%s", w.Code, w.Body.String())
	}
	var page struct {
		Changes []Change `json:"changes"`
	}
	decodeBody(t, w, &page)
	if len(page.Changes) != 2 || page.Changes[0].ID != 3 || page.Changes[1].ID != 2 {
		t.Fatalf("newest first: %+v", page.Changes)
	}
	w = do(t, h, http.MethodGet, "/api/v1/companies/"+testID+"/changes?limit=2&before=2", "", nil)
	decodeBody(t, w, &page)
	if len(page.Changes) != 1 || page.Changes[0].ID != 1 {
		t.Fatalf("cursor page: %+v", page.Changes)
	}

	foreign := NewHandler(store, &fakeAuth{principal: owner("owner-b")})
	if w := do(t, foreign, http.MethodGet, "/api/v1/companies/"+testID+"/changes", "", nil); w.Code != http.StatusNotFound {
		t.Fatalf("foreign owner: %d", w.Code)
	}
	store.deleted[testID] = time.Now()
	if w := do(t, h, http.MethodGet, "/api/v1/companies/"+testID+"/changes", "", nil); w.Code != http.StatusNotFound {
		t.Fatalf("deleted company: %d", w.Code)
	}
}

func TestChangePayloadTruncatesWithFlag(t *testing.T) {
	raw, cut := capPayload([]byte(`"` + strings.Repeat("x", MaxChangePayload) + `"`))
	if !cut || !strings.Contains(string(raw), `"truncated":true`) {
		t.Fatalf("large payload: cut=%v raw=%s", cut, raw)
	}
	small, cut := capPayload([]byte(`{"a":1}`))
	if cut || string(small) != `{"a":1}` {
		t.Fatalf("small payload: cut=%v raw=%s", cut, small)
	}
	// A section over the cap is stored as a note with the flag set.
	doc := historyDoc()
	doc.Accounts = append(doc.Accounts, Account{ID: "4000", Desc: strings.Repeat("x", MaxChangePayload)})
	changes := diffDocs("update", historyDoc(), doc)
	var seen bool
	for _, c := range changes {
		if c.Section == "accounts" {
			seen = c.Truncated && strings.Contains(string(c.After), `"truncated":true`)
		}
	}
	if !seen {
		t.Fatalf("accounts row was not truncated: %+v", changes)
	}
}
