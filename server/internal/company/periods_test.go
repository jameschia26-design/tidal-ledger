package company

import (
	"encoding/json"
	"testing"
)

// Card 276: the fiscal setup rides in Company Information and a records save
// carries it, so closing a period survives a reload. A save without the section
// leaves what is stored alone.
func TestSaveRecordsCarriesFiscalSetup(t *testing.T) {
	stored := Doc{Company: "One"}
	applyRecords(&stored, RecordsDoc{Periods: &CompanyPeriods{FiscalYearStart: "2027-04-01", ClosedThrough: "2027-06-30"}})
	if stored.CompanyInfo == nil || stored.CompanyInfo.FiscalYearStart != "2027-04-01" || stored.CompanyInfo.ClosedThrough != "2027-06-30" {
		t.Fatalf("fiscal setup not saved: %+v", stored.CompanyInfo)
	}
	// The name set through Maintain > Company Information is not lost by a records save.
	applyRecords(&stored, RecordsDoc{})
	if stored.CompanyInfo.FiscalYearStart != "2027-04-01" {
		t.Fatalf("stored fiscal setup cleared: %+v", stored.CompanyInfo)
	}
	raw, err := json.Marshal(stored)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	var back Doc
	if err := json.Unmarshal(raw, &back); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if back.CompanyInfo == nil || back.CompanyInfo.FiscalYearStart != "2027-04-01" || back.CompanyInfo.ClosedThrough != "2027-06-30" {
		t.Fatalf("fiscal setup lost in round trip: %+v", back.CompanyInfo)
	}
}

func TestValidateFiscalDates(t *testing.T) {
	doc := func(start, closed string) Doc {
		return Doc{Company: "One", CompanyInfo: &CompanyInfo{Name: "One", FiscalYearStart: start, ClosedThrough: closed}}
	}
	if err := validate(doc("2027-01-01", "2027-06-30")); err != nil {
		t.Fatalf("valid fiscal setup refused: %v", err)
	}
	if err := validate(doc("", "")); err != nil {
		t.Fatalf("empty fiscal setup refused: %v", err)
	}
	for _, bad := range []string{"2027-1-1", "01/01/2027", "2027-02-30", "2027-13-01", "tomorrow"} {
		if err := validate(doc(bad, "")); err == nil {
			t.Fatalf("fiscal year start %q was accepted", bad)
		}
		if err := validate(doc("2027-01-01", bad)); err == nil {
			t.Fatalf("closedThrough %q was accepted", bad)
		}
	}
}

// Update builds its own CompanyInfo instead of calling validateDoc, so it must
// run the same calendar check. These two values are the ones the audit sent.
func TestValidateInfoChecksFiscalDates(t *testing.T) {
	doc := func(start, closed string) Doc {
		return Doc{Company: "One", CompanyInfo: &CompanyInfo{Name: "One", FiscalYearStart: start, ClosedThrough: closed}}
	}
	if _, _, err := validateInfo(doc("2026-01-01", "2026-06-30")); err != nil {
		t.Fatalf("valid fiscal setup refused: %v", err)
	}
	for _, bad := range []string{"2027-13-01", "not-a-date", "2027-02-30", "01/01/2027"} {
		if _, _, err := validateInfo(doc(bad, "")); err == nil {
			t.Errorf("update fiscal year start %q was accepted", bad)
		}
		if _, _, err := validateInfo(doc("", bad)); err == nil {
			t.Errorf("update closedThrough %q was accepted", bad)
		}
	}
}
