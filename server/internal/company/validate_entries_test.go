package company

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"strings"
	"testing"
)

func validationChart() []Account {
	return []Account{{ID: "1000", Desc: "Cash"}, {ID: "2000", Desc: "Revenue"}}
}

func balancedEntry() Entry {
	return Entry{Key: "guid-ok", Date: "2026-01-01", Ref: "JE-1", Lines: []Line{
		{Account: "1000", Debit: 100}, {Account: "2000", Credit: 100},
	}}
}

func wantEntryError(t *testing.T, err error, code string) *EntryError {
	t.Helper()
	var ve *EntryError
	if !errors.As(err, &ve) {
		t.Fatalf("error %v is not an *EntryError", err)
	}
	if ve.Code != code {
		t.Fatalf("code = %q, want %q (message %q)", ve.Code, code, ve.Message)
	}
	if ve.Ref != "JE-1" {
		t.Fatalf("ref = %q, want JE-1", ve.Ref)
	}
	if !strings.Contains(ve.Message, "Entry 1") || !strings.Contains(ve.Message, "JE-1") {
		t.Fatalf("message does not name the entry and ref: %q", ve.Message)
	}
	return ve
}

func TestValidateEntriesAcceptsBalancedEntry(t *testing.T) {
	if err := validateEntries([]Entry{balancedEntry()}, validationChart()); err != nil {
		t.Fatalf("valid entry refused: %v", err)
	}
}

func TestValidateEntriesRejectsBadShapes(t *testing.T) {
	base := balancedEntry()
	cases := []struct {
		name string
		code string
		mut  func(*Entry)
	}{
		{"unbalanced", "entry_unbalanced", func(e *Entry) { e.Lines[1].Credit = 99 }},
		{"unknown account", "entry_unknown_account", func(e *Entry) { e.Lines[0].Account = "9999-NOPE" }},
		{"bad date", "entry_bad_date", func(e *Entry) { e.Date = "not-a-date" }},
		{"negative amount", "entry_bad_amount", func(e *Entry) {
			e.Lines[0].Debit = -5e300
			e.Lines[1].Credit = -5e300
		}},
		{"NaN", "entry_bad_amount", func(e *Entry) {
			e.Lines[0].Debit = math.NaN()
			e.Lines[1].Credit = math.NaN()
		}},
		{"Inf", "entry_bad_amount", func(e *Entry) {
			e.Lines[0].Debit = math.Inf(1)
			e.Lines[1].Credit = math.Inf(1)
		}},
		{"three decimals", "entry_bad_amount", func(e *Entry) { e.Lines[0].Debit = 100.001; e.Lines[1].Credit = 100.001 }},
		{"both sides on one line", "entry_bad_amount", func(e *Entry) { e.Lines[0].Credit = 1 }},
		{"zero line", "entry_bad_amount", func(e *Entry) { e.Lines[0] = Line{Account: "1000"} }},
		{"too many lines", "entry_too_many_lines", func(e *Entry) {
			e.Lines = make([]Line, 1001)
			for i := range e.Lines {
				e.Lines[i] = Line{Account: "1000", Debit: 1}
			}
		}},
		{"no lines", "entry_too_few_lines", func(e *Entry) { e.Lines = nil }},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			e := base
			e.Lines = append([]Line(nil), base.Lines...)
			tc.mut(&e)
			wantEntryError(t, validateEntries([]Entry{e}, validationChart()), tc.code)
		})
	}
}

func TestValidateEntriesUsesRequestChart(t *testing.T) {
	e := balancedEntry()
	e.Lines[1].Account = "4000"
	if err := validateEntries([]Entry{e}, append(validationChart(), Account{ID: "4000", Desc: "Sales"})); err != nil {
		t.Fatalf("account added by the same request was refused: %v", err)
	}
}

func TestValidateEntriesGrandfathersUnchangedStoredEntries(t *testing.T) {
	legacy := Entry{Key: "old", Date: "not-a-date", Ref: "JE-1", Lines: []Line{{Account: "9999-NOPE", Debit: 5}}}
	stored := []Entry{legacy}
	// An unrelated save carries the stored legacy row unchanged plus one new valid row.
	if err := validateEntriesAgainst([]Entry{legacy, balancedEntry()}, stored, validationChart()); err != nil {
		t.Fatalf("unchanged legacy entry was re-validated: %v", err)
	}
	// Editing the legacy row is a change, so it is validated.
	changed := legacy
	changed.Lines = []Line{{Account: "9999-NOPE", Debit: 6}}
	wantEntryError(t, validateEntriesAgainst([]Entry{changed}, stored, validationChart()), "entry_bad_date")
}

func TestValidateEntriesGrandfathersKeylessByFingerprint(t *testing.T) {
	legacy := Entry{Date: "2026-01-01", Ref: "JE-1", Lines: []Line{{Account: "1000", Debit: 4}, {Account: "2000", Credit: 3}}}
	if err := validateEntriesAgainst([]Entry{legacy}, []Entry{legacy}, validationChart()); err != nil {
		t.Fatalf("keyless stored legacy entry was re-validated: %v", err)
	}
	editted := legacy
	editted.Lines = append([]Line(nil), legacy.Lines...)
	editted.Lines[1].Credit = 5
	wantEntryError(t, validateEntriesAgainst([]Entry{editted}, []Entry{legacy}, validationChart()), "entry_unbalanced")
}

func TestMergeReportsLegacyBadEntriesButStillAddsThem(t *testing.T) {
	var existing Doc
	incoming := Doc{Company: "Import", Accounts: validationChart(), Entries: []Entry{
		{Key: "bad-1", Date: "not-a-date", Ref: "BAD-1", Lines: []Line{{Account: "1000", Debit: 1}}},
		balancedEntry(),
	}}
	stats := merge(&existing, incoming)
	if stats.LegacyBadEntries != 1 || len(stats.LegacyBadEntryRefs) != 1 || stats.LegacyBadEntryRefs[0] != "BAD-1" {
		t.Fatalf("legacy report = %d %v", stats.LegacyBadEntries, stats.LegacyBadEntryRefs)
	}
	if stats.AddedEntries != 2 || len(existing.Entries) != 2 {
		t.Fatalf("bad entry was not added: stats=%+v entries=%d", stats, len(existing.Entries))
	}
	again := merge(&existing, incoming)
	if again.LegacyBadEntries != 0 {
		t.Fatalf("repeat import reported the same stored entry again: %+v", again)
	}
}

type rejectingStore struct{ *fakeStore }

func (rejectingStore) Create(context.Context, Access, string, Doc) (Summary, error) {
	return Summary{}, &EntryError{Code: "entry_unbalanced", Index: 0, Ref: "JE-1", Message: "Entry 1 (JE-1): debits 100.00 and credits 90.00 do not match."}
}

func TestHandlerReturnsTheEntryCodeAndMessage(t *testing.T) {
	authn := &boundAuth{fakeAuth{principal: owner("owner-a")}}
	h := NewHandler(rejectingStore{newFakeStore()}, authn)
	w := do(t, h, http.MethodPost, "/api/v1/companies", `{"company":"Test","accounts":[],"entries":[]}`, map[string]string{
		"X-Session-Binding": "bound", "X-CSRF-Token": "token",
	})
	if w.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, body=%s", w.Code, w.Body.String())
	}
	var body map[string]string
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body["error"] != "entry_unbalanced" || !strings.Contains(body["message"], "Entry 1 (JE-1)") {
		t.Fatalf("body = %v", body)
	}
}

func TestPGSaveRecordsValidatesOnlyChangedEntries(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	legacy := Entry{Key: "legacy", Date: "not-a-date", Ref: "JE-1", Lines: []Line{{Account: "9999-NOPE", Debit: 5}}}
	doc := Doc{Rev: 1, Company: "Legacy Co", Accounts: validationChart(), Entries: []Entry{legacy}}
	raw, err := json.Marshal(doc)
	if err != nil {
		t.Fatal(err)
	}
	id, err := newID()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.pool.Exec(ctx, `INSERT INTO companies (id, owner_user_id, tenant_id, name, data) VALUES ($1,$2,$3,$4,$5)`, id, "owner-a", "owner-a", doc.Company, raw); err != nil {
		t.Fatal(err)
	}
	rev := int64(1)
	if _, err := s.SaveRecords(ctx, acc("owner-a"), id, RecordsDoc{Rev: &rev, Entries: &[]Entry{legacy, balancedEntry()}}); err != nil {
		t.Fatalf("unrelated save re-validated a stored legacy entry: %v", err)
	}
	saved, err := s.Get(ctx, acc("owner-a"), id)
	if err != nil {
		t.Fatal(err)
	}
	changed := legacy
	changed.Lines = []Line{{Account: "9999-NOPE", Debit: 6}}
	rev = saved.Rev
	err = func() error {
		_, err := s.SaveRecords(ctx, acc("owner-a"), id, RecordsDoc{Rev: &rev, Entries: &[]Entry{changed}})
		return err
	}()
	var ve *EntryError
	if !errors.As(err, &ve) || ve.Code != "entry_bad_date" {
		t.Fatalf("editing the legacy entry returned %v, want entry_bad_date", err)
	}
}

// Card 314: a whole cent carried with binary residue is still that cent, so a
// browser sum such as 0.1+0.2 must not be refused as a third decimal.
func TestValidateEntriesAcceptsFloatNoiseOnWholeCents(t *testing.T) {
	noisy := 0.1
	noisy += 0.2
	if cents, ok := amountCents(noisy); !ok || cents != 30 {
		t.Fatalf("amountCents(%v) = %d, %v; want 30, true", noisy, cents, ok)
	}
	e := Entry{Key: "guid-noise", Date: "2026-01-01", Ref: "JE-1", Lines: []Line{
		{Account: "1000", Debit: noisy}, {Account: "2000", Credit: noisy},
	}}
	if err := validateEntries([]Entry{e}, validationChart()); err != nil {
		t.Fatalf("whole-cent amount with float noise was refused: %v", err)
	}
}

// A real half cent is ambiguous, not float noise, so it is refused like any
// other third decimal. The old decimal-text check already refused it; the
// tolerance must not widen into 10.005.
func TestValidateEntriesRejectsHalfCentThatIsNotFloatNoise(t *testing.T) {
	e := balancedEntry()
	e.Lines[0].Debit = 10.005
	e.Lines[1].Credit = 10.005
	wantEntryError(t, validateEntries([]Entry{e}, validationChart()), "entry_bad_amount")
}

// A stored legacy row is grandfathered exactly like card 275: saving the rest of
// the company does not re-validate it, and editing it is validated.
func TestValidateEntriesGrandfathersStoredThreeDecimalAmount(t *testing.T) {
	legacy := Entry{Key: "old-half-cent", Date: "2026-01-01", Ref: "JE-1", Lines: []Line{
		{Account: "1000", Debit: 10.005}, {Account: "2000", Credit: 10.005},
	}}
	if err := validateEntriesAgainst([]Entry{legacy, balancedEntry()}, []Entry{legacy}, validationChart()); err != nil {
		t.Fatalf("unchanged stored three-decimal row was re-validated: %v", err)
	}
	changed := legacy
	changed.Lines = []Line{{Account: "1000", Debit: 10.006}, {Account: "2000", Credit: 10.006}}
	wantEntryError(t, validateEntriesAgainst([]Entry{changed}, []Entry{legacy}, validationChart()), "entry_bad_amount")
}

// A long journal of odd-cent rows validates to the cent, without a float sum
// deciding whether it balances.
func TestValidateEntriesBalancesManyOddCentRows(t *testing.T) {
	entries := make([]Entry, 0, 500)
	for i := 0; i < 250; i++ {
		key := fmt.Sprintf("odd-%d", i)
		entries = append(entries,
			Entry{Key: key + "-a", Date: "2026-02-01", Ref: key, Lines: []Line{
				{Account: "1000", Debit: 0.07}, {Account: "2000", Credit: 0.07},
			}},
			Entry{Key: key + "-b", Date: "2026-02-01", Ref: key, Lines: []Line{
				{Account: "1000", Debit: 19.99}, {Account: "2000", Credit: 19.99},
			}},
		)
	}
	if err := validateEntries(entries, validationChart()); err != nil {
		t.Fatalf("odd-cent journal refused: %v", err)
	}
}

// The import path refuses a new row with a third decimal and names the row; an
// identical stored row is grandfathered, so a repeat import of the same company
// is not blocked.
func TestPGMergeRefusesThreeDecimalAmountButGrandfathersStoredRow(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	legacy := Entry{Key: "legacy-half", Date: "2026-01-01", Ref: "JE-1", Lines: []Line{
		{Account: "1000", Debit: 10.005}, {Account: "2000", Credit: 10.005},
	}}
	doc := Doc{Rev: 1, Company: "Legacy Cents", Accounts: validationChart(), Entries: []Entry{legacy}}
	raw, err := json.Marshal(doc)
	if err != nil {
		t.Fatal(err)
	}
	id, err := newID()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.pool.Exec(ctx, `INSERT INTO companies (id, owner_user_id, tenant_id, name, data) VALUES ($1,$2,$3,$4,$5)`, id, "owner-a", "owner-a", doc.Company, raw); err != nil {
		t.Fatal(err)
	}
	// Identical stored row plus one new valid row: grandfathered, import succeeds.
	incoming := Doc{Company: "Import", Accounts: validationChart(), Entries: []Entry{legacy, balancedEntry()}}
	if _, st, err := s.Merge(ctx, acc("owner-a"), id, incoming); err != nil {
		t.Fatalf("repeat import of a stored three-decimal row was refused: %v", err)
	} else if st.AddedEntries != 1 {
		t.Fatalf("stats = %+v", st)
	}
	// A new row with a third decimal is refused and names it.
	bad := Entry{Key: "new-half", Date: "2026-01-02", Ref: "BAD-CENTS", Lines: []Line{
		{Account: "1000", Debit: 10.005}, {Account: "2000", Credit: 10.005},
	}}
	_, _, err = s.Merge(ctx, acc("owner-a"), id, Doc{Company: "Import", Accounts: validationChart(), Entries: []Entry{bad}})
	var ve *EntryError
	if !errors.As(err, &ve) || ve.Code != "entry_bad_amount" {
		t.Fatalf("import of a three-decimal row returned %v, want entry_bad_amount", err)
	}
	if ve.Ref != "BAD-CENTS" || !strings.Contains(ve.Message, "BAD-CENTS") || !strings.Contains(ve.Message, "10.005") {
		t.Fatalf("message does not name the row and amount: %q", ve.Message)
	}
}
