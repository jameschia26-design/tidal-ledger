package company

import (
	"encoding/json"
	"testing"
)

func line(account string, debit, credit float64) Line {
	return Line{Account: account, Debit: debit, Credit: credit}
}

func TestMergeSkipsExistingRecordsAndEntries(t *testing.T) {
	existing := Doc{
		Company:   "One",
		Accounts:  []Account{{ID: "1000"}, {ID: "3000"}},
		Customers: []Party{{ID: "C1", Name: "Acme"}},
		Entries: []Entry{
			{Key: "guid-1", Date: "2026-01-01", Ref: "JE-1", Lines: []Line{line("1000", 10, 0), line("3000", 0, 10)}},
			{Date: "2026-01-02", Ref: "JE-2", Memo: "no key", Lines: []Line{line("1000", 5, 0), line("3000", 0, 5)}},
		},
	}
	incoming := Doc{
		Company:   "Second",
		Accounts:  []Account{{ID: "1000"}, {ID: "4000"}},
		Customers: []Party{{ID: "C1", Name: "Acme"}, {ID: "C2", Name: "Beta"}},
		Entries: []Entry{
			{Key: "guid-1", Date: "2026-01-01", Ref: "JE-1", Lines: []Line{line("1000", 10, 0), line("3000", 0, 10)}},
			{Date: "2026-01-02", Ref: "JE-2", Memo: "no key", Lines: []Line{line("3000", 0, 5), line("1000", 5, 0)}},
			{Key: "guid-3", Date: "2026-01-03", Ref: "JE-3", Lines: []Line{line("1000", 7, 0), line("4000", 0, 7)}},
		},
	}
	stats := merge(&existing, incoming)
	if stats.AddedAccounts != 1 || stats.AddedCustomers != 1 || stats.AddedEntries != 1 || stats.SkippedEntries != 2 {
		t.Fatalf("stats = %+v", stats)
	}
	if len(existing.Accounts) != 3 || len(existing.Customers) != 2 || len(existing.Entries) != 3 {
		t.Fatalf("merged lengths: %d/%d/%d", len(existing.Accounts), len(existing.Customers), len(existing.Entries))
	}
	if existing.Company != "One" {
		t.Fatalf("merge changed company name: %q", existing.Company)
	}
}

func TestMergeIsIdempotent(t *testing.T) {
	incoming := Doc{Company: "One", Accounts: []Account{{ID: "1000"}}, Entries: []Entry{{Key: "g", Date: "2026-01-01", Lines: []Line{line("1000", 1, 0)}}}}
	var existing Doc
	first := merge(&existing, incoming)
	second := merge(&existing, incoming)
	if first.AddedEntries != 1 || second.AddedEntries != 0 || second.SkippedEntries != 1 {
		t.Fatalf("first=%+v second=%+v", first, second)
	}
	if len(existing.Entries) != 1 {
		t.Fatalf("entries = %d", len(existing.Entries))
	}
}

// Card 245: the sales-rep fields ride on the employee record, so an import must
// keep them and a repeated import must not duplicate the record.
func TestMergeKeepsEmployeeSalesRepFields(t *testing.T) {
	incoming := Doc{Company: "One", Employees: []Employee{
		{ID: "E004", Name: "Synthetic Sales Rep D", Kind: "Sales Rep", Commission: 5},
	}}
	var existing Doc
	if stats := merge(&existing, incoming); stats.AddedEmployees != 1 {
		t.Fatalf("stats = %+v", stats)
	}
	if got := existing.Employees[0]; got.Kind != "Sales Rep" || got.Commission != 5 {
		t.Fatalf("employee fields lost: %+v", got)
	}
	if stats := merge(&existing, incoming); stats.AddedEmployees != 0 || len(existing.Employees) != 1 {
		t.Fatalf("repeat import duplicated the rep: stats=%+v len=%d", stats, len(existing.Employees))
	}
}

func TestMergeAddsSalesTaxesAndAgenciesByID(t *testing.T) {
	existing := Doc{
		Company:     "One",
		SalesTaxes:  []SalesTax{{ID: "TAX1", Name: "City", Rate: 4, Agencies: []string{"TA1"}}},
		TaxAgencies: []TaxAgency{{ID: "TA1", Name: "City agency", Rate: 4, Account: "2200"}},
	}
	incoming := Doc{
		Company:     "Second",
		SalesTaxes:  []SalesTax{{ID: "tax1", Name: "Duplicate"}, {ID: "TAX2", Name: "State", Rate: 5, Agencies: []string{"TA1", "TA2"}}},
		TaxAgencies: []TaxAgency{{ID: "ta1", Name: "Duplicate"}, {ID: "TA2", Name: "State agency", Rate: 5, Account: "2200"}},
	}
	stats := merge(&existing, incoming)
	if stats.AddedSalesTaxes != 1 || stats.AddedTaxAgencies != 1 {
		t.Fatalf("stats = %+v", stats)
	}
	if len(existing.SalesTaxes) != 2 || len(existing.TaxAgencies) != 2 {
		t.Fatalf("merged lengths: %d/%d", len(existing.SalesTaxes), len(existing.TaxAgencies))
	}
	if existing.SalesTaxes[1].ID != "TAX2" || existing.TaxAgencies[1].ID != "TA2" {
		t.Fatalf("merged records: %+v %+v", existing.SalesTaxes, existing.TaxAgencies)
	}
}

func TestMergeAddsCreditMemosByID(t *testing.T) {
	existing := Doc{
		Company:     "One",
		CreditMemos: []CreditMemo{{ID: "CM1", Customer: "C1", CreditNo: "CM1", Lines: []DocLine{{Item: "I001", Qty: 1, Price: 25}}}},
	}
	incoming := Doc{
		Company:           "Second",
		CreditMemos:       []CreditMemo{{ID: "cm1", CreditNo: "duplicate"}, {ID: "CM2", Customer: "C1", Tax: 6, AppliedTo: "INV001"}},
		VendorCreditMemos: []VendorCreditMemo{{ID: "VCM1", Vendor: "V1", AppliedTo: "BILL001"}, {ID: "vcm1", Vendor: "duplicate"}},
	}
	stats := merge(&existing, incoming)
	if stats.AddedCreditMemos != 1 || stats.AddedVendorCreditMemos != 1 {
		t.Fatalf("stats = %+v", stats)
	}
	if len(existing.CreditMemos) != 2 || len(existing.VendorCreditMemos) != 1 {
		t.Fatalf("merged lengths: %d/%d", len(existing.CreditMemos), len(existing.VendorCreditMemos))
	}
	if existing.CreditMemos[1].ID != "CM2" || existing.CreditMemos[1].AppliedTo != "INV001" {
		t.Fatalf("merged credit memo: %+v", existing.CreditMemos[1])
	}
	if existing.VendorCreditMemos[0].ID != "VCM1" || existing.VendorCreditMemos[0].AppliedTo != "BILL001" {
		t.Fatalf("merged vendor credit memo: %+v", existing.VendorCreditMemos[0])
	}
}

// Card 249: defaults ride in the company document. An import fills them only
// when the company has none, so merging a backup never overwrites local edits.
func TestMergeKeepsCompanyDefaults(t *testing.T) {
	incoming := Doc{Company: "One", Defaults: json.RawMessage(`{"vendors":{"terms":"Due in number of days"}}`)}
	var existing Doc
	merge(&existing, incoming)
	if string(existing.Defaults) != string(incoming.Defaults) {
		t.Fatalf("defaults not adopted: %s", existing.Defaults)
	}
	existing.Defaults = json.RawMessage(`{"vendors":{"terms":"C.O.D."}}`)
	merge(&existing, incoming)
	if string(existing.Defaults) != `{"vendors":{"terms":"C.O.D."}}` {
		t.Fatalf("merge overwrote local defaults: %s", existing.Defaults)
	}
}

func TestValidateRejectsNonObjectDefaults(t *testing.T) {
	doc := Doc{Company: "One", Defaults: json.RawMessage(`[]`)}
	if err := validate(doc); err == nil {
		t.Fatal("expected non-object defaults to be rejected")
	}
}

// Card 248: memorized templates are records, merged by id and never duplicated.
func TestMergeAddsMemorizedByID(t *testing.T) {
	existing := Doc{Company: "One", Memorized: []Memorized{{ID: "MEM1", Name: "Monthly", Kind: "invoice", Body: json.RawMessage(`{"customer":"C1"}`)}}}
	incoming := Doc{Company: "Two", Memorized: []Memorized{
		{ID: "mem1", Name: "Duplicate", Body: json.RawMessage(`{}`)},
		{ID: "MEM2", Name: "Weekly", Kind: "journal", Frequency: "weekly", NextDate: "2027-01-01", Body: json.RawMessage(`{"lines":[]}`)},
	}}
	merge(&existing, incoming)
	if len(existing.Memorized) != 2 || existing.Memorized[1].ID != "MEM2" || existing.Memorized[1].Frequency != "weekly" {
		t.Fatalf("memorized = %+v", existing.Memorized)
	}
}

// Card 246: payroll tax rows are company setup, merged by id like other records.
func TestMergeAddsPayrollTaxByID(t *testing.T) {
	existing := Doc{Company: "One", PayrollTaxes: []PayrollTax{{ID: "CPF", Name: "CPF", Kind: "cpf", PaidBy: "Both", LiabilityAccount: "2250"}}}
	incoming := Doc{Company: "Two", PayrollTaxes: []PayrollTax{
		{ID: "cpf", Name: "Duplicate", Kind: "cpf", LiabilityAccount: "9999"},
		{ID: "CUSTOM1", Name: "Union dues", Kind: "percent", Rate: 1, PaidBy: "Employee", LiabilityAccount: "2280"},
	}}
	merge(&existing, incoming)
	if len(existing.PayrollTaxes) != 2 || existing.PayrollTaxes[1].ID != "CUSTOM1" || existing.PayrollTaxes[1].Rate != 1 {
		t.Fatalf("payroll taxes = %+v", existing.PayrollTaxes)
	}
}

// Card 247: fixed assets are records, merged by id (case-insensitive) so a
// re-import neither duplicates nor drops an asset and its accumulated figure.
func TestMergeAddsFixedAssetsByID(t *testing.T) {
	existing := Doc{Company: "One", FixedAssets: []FixedAsset{
		{ID: "FA001", Description: "Synthetic van", DateAcquired: "2026-01-01", Cost: 24000, Salvage: 2400, LifeMonths: 60, Method: "Straight-line", Accumulated: 100},
	}}
	incoming := Doc{Company: "Two", FixedAssets: []FixedAsset{
		{ID: "fa001", Description: "Duplicate", Cost: 999},
		{ID: " FA002 ", Description: "Synthetic press", DateAcquired: "2026-02-01", Cost: 1200, Salvage: 0, LifeMonths: 24, Method: "Straight-line", Accumulated: 50},
	}}
	merge(&existing, incoming)
	if len(existing.FixedAssets) != 2 {
		t.Fatalf("fixed assets = %+v", existing.FixedAssets)
	}
	if existing.FixedAssets[0].Description != "Synthetic van" || existing.FixedAssets[0].Accumulated != 100 {
		t.Fatalf("existing asset changed: %+v", existing.FixedAssets[0])
	}
	if existing.FixedAssets[1].ID != " FA002 " || existing.FixedAssets[1].Cost != 1200 {
		t.Fatalf("added asset = %+v", existing.FixedAssets[1])
	}
	// A repeated import must not add anything again.
	merge(&existing, incoming)
	if len(existing.FixedAssets) != 2 {
		t.Fatalf("repeat import duplicated assets: %d", len(existing.FixedAssets))
	}
}

// A legacy duplicate in an incoming backup is kept as two rows on the first
// import into an empty company; a repeat import adds nothing more.
func TestMergeKeepsIncomingLegacyDuplicateFixedAssets(t *testing.T) {
	var existing Doc
	incoming := Doc{Company: "Two", FixedAssets: []FixedAsset{
		{ID: "FA001", Description: "First", Cost: 100},
		{ID: " fa001 ", Description: "Second", Cost: 200},
	}}
	merge(&existing, incoming)
	if len(existing.FixedAssets) != 2 || existing.FixedAssets[0].Description != "First" || existing.FixedAssets[1].Description != "Second" {
		t.Fatalf("duplicate pair collapsed: %+v", existing.FixedAssets)
	}
	merge(&existing, incoming)
	if len(existing.FixedAssets) != 2 {
		t.Fatalf("repeat import changed the duplicate pair: %d", len(existing.FixedAssets))
	}
}

// Card 247 audit: an asset's key is its stable identity, not a field to rebuild on
// import. A merge carries it unchanged, so a renamed asset keeps the months already
// posted under its key, and a repeat import still adds nothing.
func TestMergeKeepsFixedAssetKeys(t *testing.T) {
	existing := Doc{Company: "One", FixedAssets: []FixedAsset{
		{ID: "FA009", AssetKey: "FA001", Description: "Renamed van", Cost: 100},
	}}
	incoming := Doc{Company: "Two", FixedAssets: []FixedAsset{
		{ID: "FA009", AssetKey: "FA001", Description: "Imported copy", Cost: 100},
		{ID: "LEG1", AssetKey: "LEG1#2", Description: "Legacy pair, second row", Cost: 200},
	}}
	merge(&existing, incoming)
	if len(existing.FixedAssets) != 2 {
		t.Fatalf("fixed assets = %+v", existing.FixedAssets)
	}
	if existing.FixedAssets[0].AssetKey != "FA001" {
		t.Fatalf("existing key changed: %+v", existing.FixedAssets[0])
	}
	if existing.FixedAssets[1].AssetKey != "LEG1#2" {
		t.Fatalf("incoming key was not carried: %+v", existing.FixedAssets[1])
	}
	merge(&existing, incoming)
	if len(existing.FixedAssets) != 2 || existing.FixedAssets[1].AssetKey != "LEG1#2" {
		t.Fatalf("repeat import changed the register: %+v", existing.FixedAssets)
	}
}

// Card 246: recorded pay checks merge by check number, so a re-import neither
// duplicates a numbered check nor loses one that has no number yet.
func TestMergeAddsPayCheckByNumber(t *testing.T) {
	existing := Doc{Company: "One", PayChecks: []PayCheck{
		{CheckNo: "503", Date: "2026-12-05", ID: "E001", Name: "Synthetic Employee A", Gross: 900, Net: 719.5, Cash: "1000"},
	}}
	incoming := Doc{Company: "Two", PayChecks: []PayCheck{
		{CheckNo: "503", Date: "2026-12-05", ID: "E001", Name: "Duplicate", Gross: 900, Net: 719.5, Cash: "1000"},
		{CheckNo: "504", Date: "2026-12-05", ID: "E002", Name: "Synthetic Employee B", Gross: 1200, Net: 1000, Cash: "1000"},
		{Date: "2026-12-06", ID: "E002", Name: "Synthetic Employee B", Gross: 1200, Net: 1000, Cash: "1000"},
	}}
	merge(&existing, incoming)
	if len(existing.PayChecks) != 3 {
		t.Fatalf("pay checks = %+v", existing.PayChecks)
	}
	if existing.PayChecks[0].Name != "Synthetic Employee A" || existing.PayChecks[1].CheckNo != "504" || existing.PayChecks[2].Date != "2026-12-06" {
		t.Fatalf("pay checks = %+v", existing.PayChecks)
	}
	// Re-importing the same checks adds nothing.
	merge(&existing, incoming)
	if len(existing.PayChecks) != 3 {
		t.Fatalf("re-import duplicated pay checks: %+v", existing.PayChecks)
	}
}

// Card 246 audit: 0505 and 505 are one check. A leading zero must not let an import
// record the same check twice.
func TestMergeTreatsLeadingZeroCheckNumberAsSame(t *testing.T) {
	existing := Doc{Company: "One", PayChecks: []PayCheck{{CheckNo: "505", Date: "2026-12-05", ID: "E001", Name: "A", Gross: 900, Net: 810, Cash: "1000"}}}
	incoming := Doc{Company: "One", PayChecks: []PayCheck{{CheckNo: "0505", Date: "2026-12-05", ID: "E001", Name: "A", Gross: 900, Net: 810, Cash: "1000"}}}
	merge(&existing, incoming)
	if len(existing.PayChecks) != 1 {
		t.Fatalf("0505 duplicated check 505: %+v", existing.PayChecks)
	}
}

// Card 246 audit: a void reversal is a dated journal row. A merge must add it once and
// keep the check's own row, so an import cannot drop the void or double it.
func TestMergeKeepsVoidReversalOnce(t *testing.T) {
	check := Entry{Key: "pay-505", Date: "2026-12-05", Ref: "PAY-505", Posted: true, Lines: []Line{line("7000", 810, 0), line("1000", 0, 810)}}
	rev := Entry{Key: "void-505", Date: "2026-12-10", Ref: "VOID-505", Posted: true, Lines: []Line{line("7000", 0, 810), line("1000", 810, 0)}}
	existing := Doc{Company: "One", Entries: []Entry{check}}
	incoming := Doc{Company: "One", Entries: []Entry{check, rev}}
	merge(&existing, incoming)
	merge(&existing, incoming)
	if len(existing.Entries) != 2 {
		t.Fatalf("entries = %+v", existing.Entries)
	}
	if existing.Entries[0].Key != "pay-505" || existing.Entries[0].Void || existing.Entries[1].Key != "void-505" || existing.Entries[1].Date != "2026-12-10" {
		t.Fatalf("entries = %+v", existing.Entries)
	}
}

// Card 246 audit: a saved company carries the void state only in its document, so a
// document round trip must keep both the check's flag and the reversal row's own void
// flag. A restored document that lost either one would resurrect a voided check or
// void one twice.
func TestSavedDocRoundTripKeepsVoidFlags(t *testing.T) {
	check := PayCheck{CheckNo: "505", Date: "2026-12-05", ID: "E001", Name: "A", Gross: 900, Net: 719.5, Cash: "1000", Void: true}
	pay := Entry{Key: "pay-505", Date: "2026-12-05", Ref: "PAY-505", Posted: true, Lines: []Line{line("7000", 900, 0), line("1000", 0, 719.5)}}
	rev := Entry{Key: "void-505", Date: "2026-12-10", Ref: "VOID-505", Posted: true, Lines: []Line{line("7000", 0, 900), line("1000", 719.5, 0)}}

	for _, state := range []struct {
		name      string
		checkVoid bool
		revVoid   bool
	}{
		{"voided", true, false},
		{"unvoided", false, true},
	} {
		var doc Doc
		check.Void, rev.Void = state.checkVoid, state.revVoid
		applyRecords(&doc, RecordsDoc{Entries: &[]Entry{pay, rev}, PayChecks: &[]PayCheck{check}})
		raw, err := json.Marshal(doc)
		if err != nil {
			t.Fatalf("%s: marshal: %v", state.name, err)
		}
		var back Doc
		if err := json.Unmarshal(raw, &back); err != nil {
			t.Fatalf("%s: unmarshal: %v", state.name, err)
		}
		if len(back.Entries) != 2 || len(back.PayChecks) != 1 {
			t.Fatalf("%s: rows lost: %+v", state.name, back)
		}
		if back.Entries[0].Key != "pay-505" || back.Entries[1].Key != "void-505" || back.Entries[1].Date != "2026-12-10" {
			t.Fatalf("%s: reversal not restored: %+v", state.name, back.Entries)
		}
		if back.Entries[0].Void || back.Entries[1].Void != state.revVoid {
			t.Fatalf("%s: void flags changed: %+v", state.name, back.Entries)
		}
		if back.PayChecks[0].CheckNo != "505" || back.PayChecks[0].Void != state.checkVoid {
			t.Fatalf("%s: check not restored: %+v", state.name, back.PayChecks)
		}
	}
}

// A row's held months (shared-ID history) must survive a saved-company round trip, or a reopen
// would hand the shared month back to the rows and post it a second time.
func TestSavedDocRoundTripKeepsHeldMonths(t *testing.T) {
	var doc Doc
	applyRecords(&doc, RecordsDoc{FixedAssets: &[]FixedAsset{
		{ID: "LEG1", AssetKey: "LEG1", Description: "first", Accumulated: 100, HeldMonths: []string{"2026-11"}},
		{ID: "LEG2", AssetKey: "LEG1#2", Description: "second", Accumulated: 100, HeldMonths: []string{"2026-11"}},
	}})
	raw, err := json.Marshal(doc)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	var back Doc
	if err := json.Unmarshal(raw, &back); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if len(back.FixedAssets) != 2 {
		t.Fatalf("rows lost: %+v", back.FixedAssets)
	}
	for i, a := range back.FixedAssets {
		if len(a.HeldMonths) != 1 || a.HeldMonths[0] != "2026-11" {
			t.Fatalf("row %d lost its held month: %+v", i, a)
		}
	}
}

// Card 278: two imported entries that look the same are two records when each
// carries its own backup key, and a repeated import adds neither of them again.
func TestMergeKeepsSameLookingKeyedEntries(t *testing.T) {
	incoming := Doc{Company: "One", Entries: []Entry{
		{Key: "guid-a", Date: "2026-02-01", Ref: "JE-9", Memo: "rent", Lines: []Line{line("6100", 100, 0), line("1000", 0, 100)}},
		{Key: "guid-b", Date: "2026-02-01", Ref: "JE-9", Memo: "rent", Lines: []Line{line("6100", 100, 0), line("1000", 0, 100)}},
	}}
	var existing Doc
	first := merge(&existing, incoming)
	if first.AddedEntries != 2 || first.SkippedEntries != 0 || len(existing.Entries) != 2 {
		t.Fatalf("first=%+v entries=%d", first, len(existing.Entries))
	}
	second := merge(&existing, incoming)
	if second.AddedEntries != 0 || second.SkippedEntries != 2 || len(existing.Entries) != 2 {
		t.Fatalf("second=%+v entries=%d", second, len(existing.Entries))
	}
}

// Card 278: keyless rows are matched against the company's own counts, so an
// import that holds three identical rows against two already stored adds one.
func TestMergeCountsKeylessRowsAgainstTheCompany(t *testing.T) {
	row := Entry{Date: "2026-03-01", Ref: "JE-3", Memo: "same", Lines: []Line{line("6100", 50, 0), line("1000", 0, 50)}}
	existing := Doc{Company: "One", Entries: []Entry{row, row}}
	incoming := Doc{Company: "Two", Entries: []Entry{row, row, row}}
	stats := merge(&existing, incoming)
	if stats.AddedEntries != 1 || stats.SkippedEntries != 2 || len(existing.Entries) != 3 {
		t.Fatalf("stats=%+v entries=%d", stats, len(existing.Entries))
	}
}

// Card 278: a keyed import that matches a browser-made row is still added — the
// two may be different records — but the import reports the possible duplicate.
func TestMergeReportsKeyedEntryMatchingKeylessRow(t *testing.T) {
	existing := Doc{Company: "One", Entries: []Entry{
		{Date: "2026-04-01", Ref: "JE-4", Memo: "power", Lines: []Line{line("6100", 100, 0), line("6200", 20, 0), line("1000", 0, 120)}},
	}}
	incoming := Doc{Company: "Two", Entries: []Entry{
		{Key: "guid-4", Date: "2026-04-01", Ref: "JE-4", Memo: "power", Lines: []Line{line("6100", 100, 0), line("6200", 20, 0), line("1000", 0, 120)}},
	}}
	stats := merge(&existing, incoming)
	if stats.AddedEntries != 1 || len(existing.Entries) != 2 {
		t.Fatalf("stats=%+v entries=%d", stats, len(existing.Entries))
	}
	if len(stats.PossibleDuplicates) != 1 {
		t.Fatalf("possible duplicates = %+v", stats.PossibleDuplicates)
	}
	if got := stats.PossibleDuplicates[0]; got.Date != "2026-04-01" || got.Ref != "JE-4" || got.Memo != "power" || got.Amount != 120 {
		t.Fatalf("possible duplicate = %+v", got)
	}
	// The keyed row now exists, so a repeat import adds nothing and reports nothing.
	again := merge(&existing, incoming)
	if again.AddedEntries != 0 || len(again.PossibleDuplicates) != 0 || len(existing.Entries) != 2 {
		t.Fatalf("again=%+v entries=%d", again, len(existing.Entries))
	}
}

// Card 278 defect: a keyless incoming row that is identical to an existing keyed
// row is the same record. The company's keyed rows must count as already present,
// or a merge records a duplicate.
func TestMergeKeylessEntryMatchesExistingKeyedEntry(t *testing.T) {
	existing := Doc{Company: "One", Entries: []Entry{
		{Key: "guid-5", Date: "2026-05-01", Ref: "JE-5", Memo: "fuel", Lines: []Line{line("6100", 80, 0), line("1000", 0, 80)}},
	}}
	incoming := Doc{Company: "Two", Entries: []Entry{
		{Date: "2026-05-01", Ref: "JE-5", Memo: "fuel", Lines: []Line{line("6100", 80, 0), line("1000", 0, 80)}},
	}}
	stats := merge(&existing, incoming)
	if stats.AddedEntries != 0 || stats.SkippedEntries != 1 || len(existing.Entries) != 1 {
		t.Fatalf("stats=%+v entries=%d", stats, len(existing.Entries))
	}
	// Two identical keyless rows against the one stored row leave one new record.
	incoming.Entries = append(incoming.Entries, incoming.Entries[0])
	stats = merge(&existing, incoming)
	if stats.AddedEntries != 1 || stats.SkippedEntries != 1 || len(existing.Entries) != 2 {
		t.Fatalf("second stats=%+v entries=%d", stats, len(existing.Entries))
	}
}

// Card 278: keyed rows are still matched by key alone. A keyed import whose content
// matches an existing keyed row but whose key is new is a distinct record: it is
// added and is not reported as a possible duplicate of a non-browser row.
func TestMergeKeyedEntryMatchesExistingKeyedByKeyOnly(t *testing.T) {
	existing := Doc{Company: "One", Entries: []Entry{
		{Key: "guid-6", Date: "2026-05-02", Ref: "JE-6", Memo: "oil", Lines: []Line{line("6100", 60, 0), line("1000", 0, 60)}},
	}}
	incoming := Doc{Company: "Two", Entries: []Entry{
		{Key: "guid-7", Date: "2026-05-02", Ref: "JE-6", Memo: "oil", Lines: []Line{line("6100", 60, 0), line("1000", 0, 60)}},
	}}
	stats := merge(&existing, incoming)
	if stats.AddedEntries != 1 || len(existing.Entries) != 2 || len(stats.PossibleDuplicates) != 0 {
		t.Fatalf("stats=%+v entries=%d", stats, len(existing.Entries))
	}
}
