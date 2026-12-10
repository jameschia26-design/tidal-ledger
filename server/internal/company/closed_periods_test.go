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

// Card 315: a closed period is enforced by the server, not only by the screen.
// These tests use the real Postgres store because the rule lives in the save
// transaction, next to the stored revision and journal.

func closedAccounts() []Account {
	return []Account{{ID: "1000", Desc: "Cash"}, {ID: "2000", Desc: "Revenue"}}
}

func closedLine(account string, debit, credit float64) Line {
	return Line{Account: account, Debit: debit, Credit: credit}
}

func legacyJuneEntry() Entry {
	return Entry{Key: "legacy-june", Date: "2026-03-01", Ref: "JE-LEGACY", Memo: "before the lock", Posted: true, Lines: []Line{
		closedLine("1000", 10, 0), closedLine("2000", 0, 10),
	}}
}

// newClosedCompany stores a company with one legacy row inside the period, then
// closes through 30 June. Create is used while open, because a new company may
// not start with a row already inside a closed period.
func newClosedCompany(t *testing.T, s *PG, a Access) (string, int64) {
	t.Helper()
	ctx := context.Background()
	sum, err := s.Create(ctx, a, a.UserID, Doc{
		Company:     "Closed Co",
		CompanyInfo: &CompanyInfo{Name: "Closed Co", FiscalYearStart: "2026-01-01"},
		Accounts:    closedAccounts(),
		Entries:     []Entry{legacyJuneEntry()},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Update(ctx, a, sum.ID, Doc{Company: "Closed Co", CompanyInfo: &CompanyInfo{
		Name: "Closed Co", FiscalYearStart: "2026-01-01", ClosedThrough: "2026-06-30",
	}}); err != nil {
		t.Fatal(err)
	}
	got, err := s.Get(ctx, a, sum.ID)
	if err != nil {
		t.Fatal(err)
	}
	return sum.ID, got.Rev
}

func wantPeriodClosed(t *testing.T, err error) *EntryError {
	t.Helper()
	return wantPeriodClosedFor(t, err, "6/30/26")
}

func wantPeriodClosedFor(t *testing.T, err error, closed string) *EntryError {
	t.Helper()
	var entryErr *EntryError
	if !errors.As(err, &entryErr) {
		t.Fatalf("error %v is not an *EntryError", err)
	}
	if entryErr.Code != "period_closed" {
		t.Fatalf("code = %q, want period_closed (message %q)", entryErr.Code, entryErr.Message)
	}
	if !strings.Contains(entryErr.Message, closed) {
		t.Fatalf("message does not name the closed-through date: %q", entryErr.Message)
	}
	return entryErr
}

func TestSaveRecordsRefusesNewAndChangedRowsInClosedPeriod(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	a := acc("owner-a")
	id, rev := newClosedCompany(t, s, a)
	legacy := legacyJuneEntry()

	t.Run("new row inside the closed period", func(t *testing.T) {
		entries := []Entry{legacy, {Key: "new-april", Date: "2026-04-01", Ref: "JE-NEW", Posted: true, Lines: []Line{
			closedLine("1000", 20, 0), closedLine("2000", 0, 20),
		}}}
		_, err := s.SaveRecords(ctx, a, id, RecordsDoc{Rev: &rev, Entries: &entries})
		entryErr := wantPeriodClosed(t, err)
		if !strings.Contains(entryErr.Message, "4/1/26") {
			t.Fatalf("message does not name the entry date: %q", entryErr.Message)
		}
		got, err := s.Get(ctx, a, id)
		if err != nil {
			t.Fatal(err)
		}
		if got.Rev != rev || len(got.Entries) != 1 || got.Entries[0].Key != "legacy-june" {
			t.Fatalf("refused save changed the company: rev=%d entries=%+v", got.Rev, got.Entries)
		}
	})

	t.Run("changed row inside the closed period", func(t *testing.T) {
		edited := legacyJuneEntry()
		edited.Memo = "edited after the lock"
		entries := []Entry{edited}
		_, err := s.SaveRecords(ctx, a, id, RecordsDoc{Rev: &rev, Entries: &entries})
		wantPeriodClosed(t, err)
		got, err := s.Get(ctx, a, id)
		if err != nil {
			t.Fatal(err)
		}
		if got.Rev != rev || got.Entries[0].Memo != "before the lock" {
			t.Fatalf("refused edit changed the company: rev=%d memo=%q", got.Rev, got.Entries[0].Memo)
		}
	})

	t.Run("deleted row inside the closed period", func(t *testing.T) {
		empty := []Entry{}
		_, err := s.SaveRecords(ctx, a, id, RecordsDoc{Rev: &rev, Entries: &empty})
		wantPeriodClosed(t, err)
		got, err := s.Get(ctx, a, id)
		if err != nil {
			t.Fatal(err)
		}
		if got.Rev != rev || len(got.Entries) != 1 {
			t.Fatalf("refused delete changed the company: rev=%d entries=%d", got.Rev, len(got.Entries))
		}
	})

	t.Run("entry patch deleting a row inside the closed period", func(t *testing.T) {
		_, err := s.SaveRecords(ctx, a, id, RecordsDoc{Rev: &rev, EntryPatch: &EntryPatch{Delete: []string{"legacy-june"}}})
		wantPeriodClosed(t, err)
	})

	t.Run("unchanged legacy row still saves when another section changes", func(t *testing.T) {
		entries := []Entry{legacy}
		customers := []Party{{ID: "C1", Name: "One"}}
		if _, err := s.SaveRecords(ctx, a, id, RecordsDoc{Rev: &rev, Entries: &entries, Customers: &customers}); err != nil {
			t.Fatalf("grandfathered row refused: %v", err)
		}
		got, err := s.Get(ctx, a, id)
		if err != nil {
			t.Fatal(err)
		}
		if got.Rev != rev+1 || len(got.Entries) != 1 || len(got.Customers) != 1 {
			t.Fatalf("unchanged save: rev=%d entries=%d customers=%d", got.Rev, len(got.Entries), len(got.Customers))
		}
	})

	t.Run("entry after the closed-through date saves", func(t *testing.T) {
		entries := []Entry{legacy, {Key: "new-july", Date: "2026-07-01", Ref: "JE-JULY", Posted: true, Lines: []Line{
			closedLine("1000", 30, 0), closedLine("2000", 0, 30),
		}}}
		fresh, err := s.Get(ctx, a, id)
		if err != nil {
			t.Fatal(err)
		}
		next := fresh.Rev
		if _, err := s.SaveRecords(ctx, a, id, RecordsDoc{Rev: &next, Entries: &entries}); err != nil {
			t.Fatalf("open-period row refused: %v", err)
		}
	})

	t.Run("entry before the fiscal year start is outside the periods", func(t *testing.T) {
		fresh, err := s.Get(ctx, a, id)
		if err != nil {
			t.Fatal(err)
		}
		next := fresh.Rev
		entries := append([]Entry{legacy}, Entry{Key: "new-2025", Date: "2025-12-31", Ref: "JE-OLD", Posted: true, Lines: []Line{
			closedLine("1000", 5, 0), closedLine("2000", 0, 5),
		}})
		_, err = s.SaveRecords(ctx, a, id, RecordsDoc{Rev: &next, Entries: &entries})
		wantPeriodClosed(t, err)
	})
}

func TestSaveRecordsReopeningNeedsAdminAndWritesHistory(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	admin := Access{UserID: "owner-a", Tenants: map[string]string{"ws-closed": auth.RoleAdmin}}
	member := Access{UserID: "owner-b", Tenants: map[string]string{"ws-closed": auth.RoleMember}}
	sum, err := s.Create(ctx, admin, "ws-closed", Doc{
		Company:     "Shared Closed Co",
		CompanyInfo: &CompanyInfo{Name: "Shared Closed Co", FiscalYearStart: "2026-01-01"},
		Accounts:    closedAccounts(),
		Entries:     []Entry{legacyJuneEntry()},
	})
	if err != nil {
		t.Fatal(err)
	}
	// Close the period after the legacy row exists; a new company may not be
	// created with a row already inside its own lock.
	if _, err := s.Update(ctx, admin, sum.ID, Doc{Company: "Shared Closed Co", CompanyInfo: &CompanyInfo{
		Name: "Shared Closed Co", FiscalYearStart: "2026-01-01", ClosedThrough: "2026-06-30",
	}}); err != nil {
		t.Fatal(err)
	}
	got, err := s.Get(ctx, admin, sum.ID)
	if err != nil {
		t.Fatal(err)
	}
	rev := got.Rev
	reopen := &CompanyPeriods{FiscalYearStart: "2026-01-01", ClosedThrough: "2026-03-31"}

	if _, err := s.SaveRecords(ctx, member, sum.ID, RecordsDoc{Rev: &rev, Periods: reopen}); !errors.Is(err, ErrForbiddenRole) {
		t.Fatalf("member reopen: %v, want ErrForbiddenRole", err)
	}
	unchanged, err := s.Get(ctx, admin, sum.ID)
	if err != nil || unchanged.CompanyInfo.ClosedThrough != "2026-06-30" || unchanged.Rev != rev {
		t.Fatalf("refused reopen changed the company: %+v err=%v", unchanged.CompanyInfo, err)
	}

	if _, err := s.SaveRecords(ctx, admin, sum.ID, RecordsDoc{Rev: &rev, Periods: reopen}); err != nil {
		t.Fatalf("admin reopen: %v", err)
	}
	rows, err := s.ListChanges(ctx, admin, sum.ID, 50, 0)
	if err != nil {
		t.Fatal(err)
	}
	recorded := false
	for _, c := range rows {
		if c.Section == "companyInfo" && strings.Contains(string(c.Before), "2026-06-30") && strings.Contains(string(c.After), "2026-03-31") {
			recorded = true
		}
	}
	if !recorded {
		t.Fatalf("reopen did not write a companyInfo history row: %+v", rows)
	}

	// Moving the lock later (closing more) is allowed for a plain member.
	fresh, err := s.Get(ctx, admin, sum.ID)
	if err != nil {
		t.Fatal(err)
	}
	next := fresh.Rev
	closeLater := &CompanyPeriods{FiscalYearStart: "2026-01-01", ClosedThrough: "2026-09-30"}
	if _, err := s.SaveRecords(ctx, member, sum.ID, RecordsDoc{Rev: &next, Periods: closeLater}); err != nil {
		t.Fatalf("member close-later: %v", err)
	}
}

func TestUpdateReopeningNeedsAdmin(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	admin := Access{UserID: "owner-a", Tenants: map[string]string{"ws-closed": auth.RoleAdmin}}
	member := Access{UserID: "owner-b", Tenants: map[string]string{"ws-closed": auth.RoleMember}}
	sum, err := s.Create(ctx, admin, "ws-closed", Doc{
		Company:     "Update Closed Co",
		CompanyInfo: &CompanyInfo{Name: "Update Closed Co", FiscalYearStart: "2026-01-01", ClosedThrough: "2026-06-30"},
		Accounts:    closedAccounts(),
	})
	if err != nil {
		t.Fatal(err)
	}
	reopen := Doc{Company: "Update Closed Co", CompanyInfo: &CompanyInfo{Name: "Update Closed Co", FiscalYearStart: "2026-01-01", ClosedThrough: "2026-04-30"}}
	if _, err := s.Update(ctx, member, sum.ID, reopen); !errors.Is(err, ErrForbiddenRole) {
		t.Fatalf("member reopen via update: %v, want ErrForbiddenRole", err)
	}
	if _, err := s.Update(ctx, admin, sum.ID, reopen); err != nil {
		t.Fatalf("admin reopen via update: %v", err)
	}
	rows, err := s.ListChanges(ctx, admin, sum.ID, 50, 0)
	if err != nil {
		t.Fatal(err)
	}
	recorded := false
	for _, c := range rows {
		if c.Section == "companyInfo" && strings.Contains(string(c.After), "2026-04-30") {
			recorded = true
		}
	}
	if !recorded {
		t.Fatalf("update reopen did not write history: %+v", rows)
	}
	// Closing more through the same editor is allowed for a plain member.
	if _, err := s.Update(ctx, member, sum.ID, Doc{Company: "Update Closed Co", CompanyInfo: &CompanyInfo{
		Name: "Update Closed Co", FiscalYearStart: "2026-01-01", ClosedThrough: "2026-09-30",
	}}); err != nil {
		t.Fatalf("member close-later via update: %v", err)
	}
}

func TestMergeIntoClosedPeriodIsRefused(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	a := acc("owner-a")
	id, _ := newClosedCompany(t, s, a)
	incoming := Doc{Company: "Ignored", Accounts: closedAccounts(), Entries: []Entry{
		{Key: "import-april", Date: "2026-04-15", Ref: "JE-IMP", Posted: true, Lines: []Line{
			closedLine("1000", 40, 0), closedLine("2000", 0, 40),
		}},
	}}
	_, _, err := s.Merge(ctx, a, id, incoming)
	wantPeriodClosed(t, err)
	got, err := s.Get(ctx, a, id)
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Entries) != 1 {
		t.Fatalf("refused import added rows: %+v", got.Entries)
	}
}

func TestCreateIntoClosedPeriodIsRefused(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	_, err := s.Create(ctx, acc("owner-a"), "owner-a", Doc{
		Company:     "Born Closed",
		CompanyInfo: &CompanyInfo{Name: "Born Closed", FiscalYearStart: "2026-01-01", ClosedThrough: "2026-06-30"},
		Accounts:    closedAccounts(),
		Entries:     []Entry{legacyJuneEntry()},
	})
	wantPeriodClosed(t, err)
}

// The handler maps a closed-period refusal to 422 period_closed and a member's
// attempt to reopen to 403 admin_required; both are asserted here.
func TestHandlerMapsPeriodClosedAndReopenRefusal(t *testing.T) {
	w := httptest.NewRecorder()
	err := &EntryError{Code: "period_closed", Index: 0, Ref: "JE-1", Message: "6/10/26 falls in Closed period 6, so nothing changed. Periods are closed through 6/30/26."}
	if !failEntry(w, err) {
		t.Fatal("period_closed error was not handled as an entry refusal")
	}
	if w.Code != http.StatusUnprocessableEntity {
		t.Fatalf("period_closed status = %d, want 422", w.Code)
	}

	store := &forbiddenSaveStore{newFakeStore()}
	store.docs[testID] = Doc{Company: "One", Rev: 1}
	store.tenants[testID] = "owner-a"
	h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})
	rec := do(t, h, http.MethodPut, "/api/v1/companies/"+testID+"/records", `{"rev":1}`, map[string]string{"X-Session-Binding": ""})
	if rec.Code != http.StatusForbidden {
		t.Fatalf("reopen refusal status = %d, want 403 (body %s)", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "admin_required") {
		t.Fatalf("reopen refusal body = %s", rec.Body.String())
	}

	closed := newFakeStore()
	closed.docs[testID] = Doc{Company: "Closed", Rev: 1,
		CompanyInfo: &CompanyInfo{Name: "Closed", FiscalYearStart: "2026-01-01", ClosedThrough: "2026-06-30"},
		Accounts:    closedAccounts(),
		Entries:     []Entry{legacyJuneEntry()}}
	closed.tenants[testID] = "owner-a"
	h = NewHandler(closed, &fakeAuth{principal: owner("owner-a")})
	entries := []Entry{legacyJuneEntry(), {Key: "new-april", Date: "2026-04-01", Ref: "JE-NEW", Posted: true, Lines: []Line{
		closedLine("1000", 20, 0), closedLine("2000", 0, 20),
	}}}
	body, encErr := json.Marshal(RecordsDoc{Rev: func() *int64 { r := int64(1); return &r }(), Entries: &entries})
	if encErr != nil {
		t.Fatal(encErr)
	}
	rec = do(t, h, http.MethodPut, "/api/v1/companies/"+testID+"/records", string(body), nil)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("closed-period save status = %d, want 422 (body %s)", rec.Code, rec.Body.String())
	}
	var payload map[string]string
	decodeBody(t, rec, &payload)
	if payload["error"] != "period_closed" || !strings.Contains(payload["message"], "4/1/26") || !strings.Contains(payload["message"], "6/30/26") {
		t.Fatalf("closed-period payload = %+v", payload)
	}
}

type forbiddenSaveStore struct{ *fakeStore }

func (f *forbiddenSaveStore) SaveRecords(context.Context, Access, string, RecordsDoc) (Summary, error) {
	return Summary{}, ErrForbiddenRole
}

// The calendar used by the check is the one in force after the save, so one save
// may reopen a period and add a row in it, and one save may close more and then
// must refuse a new row in the newly closed range.
func TestSaveRecordsUsesCalendarAfterTheSave(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	a := acc("owner-a")
	id, _ := newClosedCompany(t, s, a)
	legacy := legacyJuneEntry()

	fresh, err := s.Get(ctx, a, id)
	if err != nil {
		t.Fatal(err)
	}
	rev := fresh.Rev
	reopen := &CompanyPeriods{FiscalYearStart: "2026-01-01", ClosedThrough: "2026-03-31"}
	april := Entry{Key: "april-open", Date: "2026-04-15", Ref: "JE-APR", Posted: true, Lines: []Line{
		closedLine("1000", 25, 0), closedLine("2000", 0, 25),
	}}
	entries := []Entry{legacy, april}
	if _, err := s.SaveRecords(ctx, a, id, RecordsDoc{Rev: &rev, Entries: &entries, Periods: reopen}); err != nil {
		t.Fatalf("same save reopened the period but refused its row: %v", err)
	}

	fresh, err = s.Get(ctx, a, id)
	if err != nil {
		t.Fatal(err)
	}
	rev = fresh.Rev
	closeLater := &CompanyPeriods{FiscalYearStart: "2026-01-01", ClosedThrough: "2026-09-30"}
	july := Entry{Key: "july-now-closed", Date: "2026-07-01", Ref: "JE-JUL", Posted: true, Lines: []Line{
		closedLine("1000", 45, 0), closedLine("2000", 0, 45),
	}}
	_, err = s.SaveRecords(ctx, a, id, RecordsDoc{Rev: &rev, Entries: &[]Entry{legacy, april, july}, Periods: closeLater})
	if entryErr := wantPeriodClosedFor(t, err, "9/30/26"); !strings.Contains(entryErr.Message, "7/1/26") {
		t.Fatalf("message does not name the newly closed row: %q", entryErr.Message)
	}
}
