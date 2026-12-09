package company

import "testing"

// Card 258: a renamed or deleted customer, vendor or item travels with the
// records save, so Change ID and Delete survive a reload of a saved company.
func TestSaveRecordsCarriesPartiesAndItems(t *testing.T) {
	stored := Doc{Company: "One", Customers: []Party{{ID: "C001", Name: "A"}}, Vendors: []Party{{ID: "V001", Name: "B"}}, Items: []Item{{ID: "I001", Desc: "Thing"}}}
	renamed := []Party{{ID: "C900", Name: "A"}}
	vendors := []Party{}
	items := []Item{{ID: "I001", Desc: "Thing renamed"}}
	applyRecords(&stored, RecordsDoc{Customers: &renamed, Vendors: &vendors, Items: &items})
	if len(stored.Customers) != 1 || stored.Customers[0].ID != "C900" {
		t.Fatalf("customer rename not saved: %+v", stored.Customers)
	}
	if len(stored.Vendors) != 0 {
		t.Fatalf("vendor delete not saved: %+v", stored.Vendors)
	}
	if stored.Items[0].Desc != "Thing renamed" {
		t.Fatalf("item rename not saved: %+v", stored.Items)
	}
}

// Card 246 defect 2: two autosaves can land out of order. Each sends the whole
// pay-check list the browser held at its flush time, so an older list must not
// remove a check that a newer save already stored.
func TestSaveRecordsStaleSnapshotKeepsNewerCheck(t *testing.T) {
	stored := Doc{Company: "One", PayChecks: []PayCheck{
		{CheckNo: "501", Date: "2026-12-05", ID: "E001", Name: "A", Gross: 900, Net: 810, Cash: "1000"},
		{CheckNo: "502", Date: "2026-12-05", ID: "E002", Name: "B", Gross: 1200, Net: 1080, Cash: "1000"},
	}}
	stale := []PayCheck{{CheckNo: "501", Date: "2026-12-05", ID: "E001", Name: "A", Gross: 900, Net: 810, Cash: "1000"}}
	applyRecords(&stored, RecordsDoc{PayChecks: &stale})
	if len(stored.PayChecks) != 2 || stored.PayChecks[1].CheckNo != "502" {
		t.Fatalf("stale snapshot removed a newer check: %+v", stored.PayChecks)
	}
}

// A void saved from the browser must reach the stored check, and an unvoid must too.
func TestSaveRecordsCarriesVoidAndUnvoid(t *testing.T) {
	stored := Doc{Company: "One", PayChecks: []PayCheck{{CheckNo: "501", Date: "2026-12-05", ID: "E001", Name: "A", Gross: 900, Net: 810, Cash: "1000"}}}
	voided := []PayCheck{{CheckNo: "501", Date: "2026-12-05", ID: "E001", Name: "A", Gross: 900, Net: 810, Cash: "1000", Void: true}}
	applyRecords(&stored, RecordsDoc{PayChecks: &voided})
	if len(stored.PayChecks) != 1 || !stored.PayChecks[0].Void {
		t.Fatalf("void not saved: %+v", stored.PayChecks)
	}
	restored := []PayCheck{{CheckNo: "0501", Date: "2026-12-05", ID: "E001", Name: "A", Gross: 900, Net: 810, Cash: "1000"}}
	applyRecords(&stored, RecordsDoc{PayChecks: &restored})
	if len(stored.PayChecks) != 1 || stored.PayChecks[0].Void {
		t.Fatalf("unvoid not saved, or 0501 did not match 501: %+v", stored.PayChecks)
	}
}

// Re-saving the same list, including a check with no number, adds nothing.
func TestSaveRecordsResaveDoesNotDuplicate(t *testing.T) {
	stored := Doc{Company: "One"}
	list := []PayCheck{
		{CheckNo: "501", Date: "2026-12-05", ID: "E001", Name: "A", Gross: 900, Net: 810, Cash: "1000"},
		{Date: "2026-12-06", ID: "E002", Name: "B", Gross: 1200, Net: 1000, Cash: "1000"},
	}
	for i := 0; i < 3; i++ {
		applyRecords(&stored, RecordsDoc{PayChecks: &list})
	}
	if len(stored.PayChecks) != 2 {
		t.Fatalf("re-save duplicated checks: %+v", stored.PayChecks)
	}
}

// Two identical unnumbered checks in one snapshot are two checks, not one.
func TestSaveRecordsKeepsTwoUnnumberedChecks(t *testing.T) {
	stored := Doc{Company: "One"}
	list := []PayCheck{
		{Date: "2026-12-06", ID: "E002", Name: "B", Gross: 1200, Net: 1000, Cash: "1000"},
		{Date: "2026-12-06", ID: "E002", Name: "B", Gross: 1200, Net: 1000, Cash: "1000"},
	}
	applyRecords(&stored, RecordsDoc{PayChecks: &list})
	applyRecords(&stored, RecordsDoc{PayChecks: &list})
	if len(stored.PayChecks) != 2 {
		t.Fatalf("two unnumbered checks collapsed or doubled: %+v", stored.PayChecks)
	}
}

// Card 246 defect 3: a different check that reuses a number must not be merged
// into the stored one, or the second check disappears silently.
func TestSaveRecordsSameNumberDifferentCheckKept(t *testing.T) {
	stored := Doc{Company: "One", PayChecks: []PayCheck{
		{CheckNo: "501", Date: "2026-12-05", ID: "E001", Name: "A", Gross: 900, Net: 810, Cash: "1000"},
	}}
	other := []PayCheck{
		{CheckNo: "501", Date: "2026-12-09", ID: "E002", Name: "B", Gross: 1200, Net: 1080, Cash: "1000"},
	}
	applyRecords(&stored, RecordsDoc{PayChecks: &other})
	if len(stored.PayChecks) != 2 {
		t.Fatalf("same-number check merged, one lost: %+v", stored.PayChecks)
	}
}
