package company

import (
	"context"
	"encoding/json"
	"fmt"
	"testing"
	"time"
)

// Card 274: a records save carries only the sections the browser edited. Every
// other section must stay byte-identical, a journal entry patch must touch only
// the named entries, and a one-entry edit must stay far below the old payload.
func patchEntry(n int, memo string) Entry {
	return Entry{Key: fmt.Sprintf("guid-%d", n), Date: "2026-01-01", Ref: fmt.Sprintf("JE-%d", n), Memo: memo, Posted: true,
		Lines: []Line{{Account: "1000", Debit: 10}, {Account: "2000", Credit: 10}}}
}

// rawDoc reads the stored company JSON so a test can compare sections byte for byte.
func rawDoc(t *testing.T, s *PG, id string) map[string]json.RawMessage {
	t.Helper()
	var raw []byte
	if err := s.pool.QueryRow(context.Background(), `SELECT data FROM companies WHERE id = $1`, id).Scan(&raw); err != nil {
		t.Fatal(err)
	}
	var out map[string]json.RawMessage
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

// createFullCompany stores a company that uses every section a records save can carry.
func createFullCompany(t *testing.T, s *PG) string {
	t.Helper()
	doc := Doc{
		Company:           "Synthetic Partial Co",
		CompanyInfo:       &CompanyInfo{Name: "Synthetic Partial Co", Address: "1 Test St", FiscalYearStart: "2026-01-01"},
		Accounts:          []Account{{ID: "1000", Desc: "Cash"}, {ID: "2000", Desc: "Revenue"}},
		Customers:         []Party{{ID: "C1", Name: "Customer One"}},
		Vendors:           []Party{{ID: "V1", Name: "Vendor One"}},
		Employees:         []Employee{{ID: "E1", Name: "Employee One"}},
		Items:             []Item{{ID: "I1", Desc: "Item One"}},
		SalesTaxes:        []SalesTax{{ID: "T1", Name: "Tax", Rate: 7, Agencies: []string{"A1"}}},
		TaxAgencies:       []TaxAgency{{ID: "A1", Name: "Agency", Rate: 7, Account: "1000"}},
		CreditMemos:       []CreditMemo{{ID: "CM1", Customer: "C1", Date: "2026-01-02", CreditNo: "CM1"}},
		VendorCreditMemos: []VendorCreditMemo{{ID: "VCM1", Vendor: "V1", Date: "2026-01-02", CreditNo: "VCM1"}},
		Entries:           []Entry{balancedEntry(), patchEntry(2, "second"), patchEntry(3, "third")},
		Defaults:          json.RawMessage(`{"customer":"C1","item":"I1"}`),
		Memorized:         []Memorized{{ID: "M1", Name: "Memo", Kind: "invoice", Frequency: "monthly", NextDate: "2026-02-01", Body: json.RawMessage(`{"lines":[]}`)}},
		FixedAssets: []FixedAsset{{ID: "FA1", AssetKey: "fa-key-1", Description: "Laptop", DateAcquired: "2026-01-01", Cost: 1200, Salvage: 0,
			LifeMonths: 36, Method: "straight", AssetAccount: "1000", AccumDepAccount: "1000", ExpenseAccount: "2000"}},
		PayrollTaxes: []PayrollTax{{ID: "PT1", Name: "CPF", Kind: "cpf", PaidBy: "Both", LiabilityAccount: "2000"}},
		PayChecks:    []PayCheck{{ID: "E1", Name: "Employee One", CheckNo: "0001", Date: "2026-01-31", Gross: 100, Net: 80}},
		Records:      map[string]json.RawMessage{"sales.invoices": json.RawMessage(`[{"id":"INV1","total":10}]`)},
	}
	sum, err := s.Create(context.Background(), acc("owner-a"), "owner-a", doc)
	if err != nil {
		t.Fatal(err)
	}
	return sum.ID
}

// TestPGSaveRecordsLeavesUnsentSectionsByteIdentical sends one edited section and
// requires every other top-level key of the stored JSON to be unchanged bytes.
func TestPGSaveRecordsLeavesUnsentSectionsByteIdentical(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	id := createFullCompany(t, s)
	before := rawDoc(t, s, id)
	got, err := s.Get(ctx, acc("owner-a"), id)
	if err != nil {
		t.Fatal(err)
	}
	rev := got.Rev
	if _, err := s.SaveRecords(ctx, acc("owner-a"), id, RecordsDoc{Rev: &rev,
		Accounts: &[]Account{{ID: "1000", Desc: "Cash (edited)"}, {ID: "2000", Desc: "Revenue"}}}); err != nil {
		t.Fatal(err)
	}
	after := rawDoc(t, s, id)
	if len(before) != len(after) {
		t.Fatalf("top-level keys changed: before %d, after %d", len(before), len(after))
	}
	for key, was := range before {
		if key == "rev" || key == "accounts" {
			continue
		}
		if string(after[key]) != string(was) {
			t.Fatalf("section %q changed on a one-section save:\n was %s\n now %s", key, was, after[key])
		}
	}
	var accounts []Account
	if err := json.Unmarshal(after["accounts"], &accounts); err != nil || accounts[0].Desc != "Cash (edited)" {
		t.Fatalf("edited section not stored: %s %v", after["accounts"], err)
	}
}

// A patch upserts by key or appends and deletes only the named keys; unknown
// delete keys are ignored and unlisted entries stay byte-identical.
func TestPGSaveRecordsEntryPatchTouchesOnlyNamedEntries(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	id := createFullCompany(t, s)
	before := rawDoc(t, s, id)
	got, err := s.Get(ctx, acc("owner-a"), id)
	if err != nil {
		t.Fatal(err)
	}
	rev := got.Rev
	edit := patchEntry(2, "second (edited)")
	added := patchEntry(4, "fourth")
	if _, err := s.SaveRecords(ctx, acc("owner-a"), id, RecordsDoc{Rev: &rev, EntryPatch: &EntryPatch{
		Upsert: []Entry{edit, added},
		Delete: []string{"guid-3", "not-a-stored-key"},
	}}); err != nil {
		t.Fatal(err)
	}
	after := rawDoc(t, s, id)
	for key, was := range before {
		if key == "rev" || key == "entries" {
			continue
		}
		if string(after[key]) != string(was) {
			t.Fatalf("section %q changed on an entry patch: was %s now %s", key, was, after[key])
		}
	}
	var entries []Entry
	if err := json.Unmarshal(after["entries"], &entries); err != nil {
		t.Fatal(err)
	}
	byKey := map[string]Entry{}
	for _, e := range entries {
		byKey[e.Key] = e
	}
	if len(entries) != 3 {
		t.Fatalf("entries = %d, want 3 (one deleted, one appended)", len(entries))
	}
	if byKey["guid-ok"].Memo != "" || byKey["guid-ok"].Ref != "JE-1" {
		t.Fatalf("untouched entry changed: %+v", byKey["guid-ok"])
	}
	if byKey["guid-2"].Memo != "second (edited)" || byKey["guid-4"].Memo != "fourth" {
		t.Fatalf("patch not applied: %+v", byKey)
	}
	if _, ok := byKey["guid-3"]; ok {
		t.Fatal("deleted entry still stored")
	}
}

// Patch and full entries in one request is ambiguous, so it is refused and nothing is written.
func TestPGSaveRecordsRefusesPatchWithEntries(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	id := createFullCompany(t, s)
	before := rawDoc(t, s, id)
	got, err := s.Get(ctx, acc("owner-a"), id)
	if err != nil {
		t.Fatal(err)
	}
	rev := got.Rev
	_, err = s.SaveRecords(ctx, acc("owner-a"), id, RecordsDoc{Rev: &rev,
		Entries:    &[]Entry{patchEntry(9, "replace everything")},
		EntryPatch: &EntryPatch{Upsert: []Entry{patchEntry(8, "patch")}}})
	if err == nil {
		t.Fatal("patch + entries accepted")
	}
	after := rawDoc(t, s, id)
	if string(after["entries"]) != string(before["entries"]) || string(after["rev"]) != string(before["rev"]) {
		t.Fatal("refused save wrote something")
	}
}

// An unkeyed upsert has no identity, so it is refused instead of appending a duplicate every save.
func TestPGSaveRecordsRefusesUnkeyedPatchUpsert(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	id := createFullCompany(t, s)
	got, err := s.Get(ctx, acc("owner-a"), id)
	if err != nil {
		t.Fatal(err)
	}
	rev := got.Rev
	bare := patchEntry(7, "no key")
	bare.Key = ""
	if _, err := s.SaveRecords(ctx, acc("owner-a"), id, RecordsDoc{Rev: &rev, EntryPatch: &EntryPatch{Upsert: []Entry{bare}}}); err == nil {
		t.Fatal("unkeyed patch upsert accepted")
	}
}

// History carries one row for the entry the patch changed, not one per stored entry.
func TestPGSaveRecordsEntryPatchHistoryOnlyForChangedEntry(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	id := createFullCompany(t, s)
	got, err := s.Get(ctx, acc("owner-a"), id)
	if err != nil {
		t.Fatal(err)
	}
	rev := got.Rev
	if _, err := s.SaveRecords(ctx, acc("owner-a"), id, RecordsDoc{Rev: &rev, EntryPatch: &EntryPatch{
		Upsert: []Entry{patchEntry(2, "second (edited)")},
	}}); err != nil {
		t.Fatal(err)
	}
	changes, err := s.ListChanges(ctx, acc("owner-a"), id, 50, 0)
	if err != nil {
		t.Fatal(err)
	}
	rows := 0
	for _, c := range changes {
		// Only this save's rows matter; the create wrote one per stored entry.
		if c.Section == "entries" && c.Action == "update" {
			rows++
			if c.Ref != "guid-2" {
				t.Fatalf("history row for %q, want guid-2", c.Ref)
			}
		}
	}
	if rows != 1 {
		t.Fatalf("entries history rows for the save = %d, want 1", rows)
	}
}

// A stored entry that predates the journal rule stays grandfathered through a
// patch, while a patched-in entry that breaks the rule is still refused.
func TestPGSaveRecordsEntryPatchValidatesOnlyChangedEntries(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	legacy := patchEntry(1, "legacy")
	legacy.Lines[0].Debit = 999
	doc := Doc{
		Company:  "Synthetic Legacy Co",
		Accounts: []Account{{ID: "1000", Desc: "Cash"}, {ID: "2000", Desc: "Revenue"}},
		Entries:  []Entry{legacy, patchEntry(2, "second")},
	}
	// Create refuses a journal that breaks today's rule, so store the legacy
	// document the way an import from an older file would have.
	raw, err := json.Marshal(doc)
	if err != nil {
		t.Fatal(err)
	}
	id := "0123456789abcdef0123456789abcdef"
	if _, err := s.pool.Exec(ctx, `INSERT INTO companies (id, owner_user_id, tenant_id, name, data) VALUES ($1,'owner-a','owner-a',$2,$3)`, id, doc.Company, raw); err != nil {
		t.Fatal(err)
	}
	stored, err := s.Get(ctx, acc("owner-a"), id)
	if err != nil {
		t.Fatal(err)
	}
	rev := stored.Rev
	if _, err := s.SaveRecords(ctx, acc("owner-a"), id, RecordsDoc{Rev: &rev,
		EntryPatch: &EntryPatch{Upsert: []Entry{patchEntry(2, "second (edited)")}}}); err != nil {
		t.Fatalf("unchanged legacy entry blocked a patch: %v", err)
	}
	after, err := s.Get(ctx, acc("owner-a"), id)
	if err != nil {
		t.Fatal(err)
	}
	bad := patchEntry(3, "bad")
	bad.Lines[1].Credit = 1
	if _, err := s.SaveRecords(ctx, acc("owner-a"), id, RecordsDoc{Rev: &after.Rev, EntryPatch: &EntryPatch{Upsert: []Entry{bad}}}); err == nil {
		t.Fatal("invalid patched entry accepted")
	}
}

// TestPGSaveRecordsPartialSaveCost records what a one-entry edit costs on a 20k
// and a 60k entry company. The request itself is a patch, so its size is tiny.
func TestPGSaveRecordsPartialSaveCost(t *testing.T) {
	if testing.Short() {
		t.Skip("timing test")
	}
	s := testPG(t)
	ctx := context.Background()
	for _, n := range []int{20000, 60000} {
		entries := make([]Entry, n)
		for i := range entries {
			entries[i] = patchEntry(i+1, fmt.Sprintf("entry %d", i+1))
		}
		sum, err := s.Create(ctx, acc("owner-a"), "owner-a", Doc{Company: fmt.Sprintf("Synthetic %dk", n/1000),
			Accounts: []Account{{ID: "1000", Desc: "Cash"}, {ID: "2000", Desc: "Revenue"}}, Entries: entries})
		if err != nil {
			t.Fatal(err)
		}
		patch := EntryPatch{Upsert: []Entry{patchEntry(n/2+1, "edited")}}
		body, err := json.Marshal(RecordsDoc{Rev: &sum.Rev, EntryPatch: &patch})
		if err != nil {
			t.Fatal(err)
		}
		if len(body) > 50<<10 {
			t.Fatalf("%d entries: single-entry patch is %d bytes, want under 50 KiB", n, len(body))
		}
		start := time.Now()
		if _, err := s.SaveRecords(ctx, acc("owner-a"), sum.ID, RecordsDoc{Rev: &sum.Rev, EntryPatch: &patch}); err != nil {
			t.Fatal(err)
		}
		t.Logf("%d entries: patch request %d bytes, save took %v", n, len(body), time.Since(start))
	}
}

// applyEntryPatch is the store's only patch application path; check its edges
// without Postgres so the test always runs.
func TestApplyEntryPatchOrderAndEdges(t *testing.T) {
	stored := []Entry{patchEntry(1, "one"), patchEntry(2, "two"), patchEntry(3, "three")}
	out := applyEntryPatch(stored, EntryPatch{
		Upsert: []Entry{patchEntry(2, "two (edited)"), patchEntry(4, "four")},
		Delete: []string{"guid-3", "guid-missing", ""},
	})
	if len(out) != 3 || out[0].Key != "guid-1" || out[1].Key != "guid-2" || out[2].Key != "guid-4" {
		t.Fatalf("unexpected order: %+v", out)
	}
	if out[1].Memo != "two (edited)" || out[0].Memo != "one" {
		t.Fatalf("unexpected content: %+v", out)
	}
	// Deletes run first, so an upsert of a deleted key is appended again at the end.
	out = applyEntryPatch(stored, EntryPatch{Upsert: []Entry{patchEntry(2, "back")}, Delete: []string{"guid-2"}})
	if len(out) != 3 || out[2].Key != "guid-2" || out[2].Memo != "back" {
		t.Fatalf("delete+upsert: %+v", out)
	}
	// The caller's slice is not mutated.
	if stored[2].Key != "guid-3" || len(stored) != 3 {
		t.Fatalf("stored entries mutated: %+v", stored)
	}
}
