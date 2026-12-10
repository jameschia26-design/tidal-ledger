package company

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

// Card 322: written checks and reconciliations are records lists like the sales
// documents. They must be accepted on save, come back on GET, and land in History.
func TestHandlerBankChecksAndReconciliationsRoundTrip(t *testing.T) {
	store := newFakeStore()
	store.docs[testID] = Doc{Rev: 1, Company: "Synthetic Co"}
	store.tenants[testID] = "owner-a"
	h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})
	path := "/api/v1/companies/" + testID + "/records"
	body := `{"rev":1,"records":{` +
		`"bank.checks":[{"id":"check:1000:103","account":"1000","number":"103","date":"2026-12-05","payee":"Synthetic Vendor","amount":150.50,"expense":"6500"}],` +
		`"bank.reconciliations":[{"account":"1000","date":"2026-12-31","endingCents":12345,"cleared":["check:1000:103"]}]}}`
	if w := do(t, h, http.MethodPut, path, body, nil); w.Code != http.StatusOK {
		t.Fatalf("save bank records: %d %s", w.Code, w.Body.String())
	}
	w := do(t, h, http.MethodGet, "/api/v1/companies/"+testID, "", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("get company: %d %s", w.Code, w.Body.String())
	}
	var got Doc
	decodeBody(t, w, &got)
	var checks []struct {
		ID     string  `json:"id"`
		Number string  `json:"number"`
		Amount float64 `json:"amount"`
	}
	if err := json.Unmarshal(got.Records["bank.checks"], &checks); err != nil {
		t.Fatalf("checks not restored: %s (%v)", got.Records["bank.checks"], err)
	}
	if len(checks) != 1 || checks[0].ID != "check:1000:103" || checks[0].Amount != 150.5 {
		t.Fatalf("check row lost: %+v", checks)
	}
	var recs []struct {
		Account     string   `json:"account"`
		EndingCents int64    `json:"endingCents"`
		Cleared     []string `json:"cleared"`
	}
	if err := json.Unmarshal(got.Records["bank.reconciliations"], &recs); err != nil {
		t.Fatalf("reconciliations not restored: %s (%v)", got.Records["bank.reconciliations"], err)
	}
	if len(recs) != 1 || recs[0].Account != "1000" || recs[0].EndingCents != 12345 || len(recs[0].Cleared) != 1 {
		t.Fatalf("reconciliation row lost: %+v", recs)
	}
	found := 0
	for _, c := range store.changes {
		if strings.HasPrefix(c.Section, "records:bank.") && c.Action == "update" {
			found++
		}
	}
	if found != 2 {
		t.Fatalf("history did not record both bank lists: %+v", store.changes)
	}
}

// A list the allowlist does not know is still refused rather than stored.
func TestHandlerUnknownBankRecordListRefused(t *testing.T) {
	store := newFakeStore()
	store.docs[testID] = Doc{Rev: 1, Company: "Synthetic Co"}
	store.tenants[testID] = "owner-a"
	h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})
	body := `{"rev":1,"records":{"bank.invented":[{"id":"X"}]}}`
	w := do(t, h, http.MethodPut, "/api/v1/companies/"+testID+"/records", body, nil)
	if w.Code != http.StatusBadRequest {
		t.Fatalf("unknown bank list: %d %s, want 400", w.Code, w.Body.String())
	}
}

// A check number is unique per account. The Write Checks form picks a fresh
// number, but the records save endpoint is reachable directly, so the store
// enforces the rule instead of trusting the form.
func TestSaveRecordsRefusesDuplicateCheckNumber(t *testing.T) {
	store := newFakeStore()
	store.docs[testID] = Doc{Rev: 12, Company: "Synthetic Co"}
	store.tenants[testID] = "owner-a"
	h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})
	rev := int64(12)
	checks := json.RawMessage(`[` +
		`{"id":"check:1000:103","account":"1000","number":"103","date":"2026-12-05","payee":"Synthetic Vendor A","amount":25,"expense":"6500"},` +
		`{"id":"check:1000:103-again","account":"1000","number":"103","date":"2026-12-06","payee":"Synthetic Vendor B","amount":30,"expense":"6500"}]`)
	_, err := store.SaveRecords(context.Background(), acc("owner-a"), testID, RecordsDoc{
		Rev: &rev, Records: map[string]json.RawMessage{"bank.checks": checks},
	})
	if err == nil {
		t.Fatal("a save with two checks sharing account 1000 and number 103 was accepted")
	}
	if !strings.Contains(err.Error(), "duplicate check number 103 for account 1000") {
		t.Fatalf("refusal does not name the duplicate: %v", err)
	}
	if !strings.Contains(err.Error(), "voided check keeps its number") {
		t.Fatalf("refusal does not explain that a voided check keeps its number: %v", err)
	}
	if store.docs[testID].Rev != 12 || len(store.docs[testID].Records) != 0 {
		t.Fatalf("refused save changed the company: rev %d records %v", store.docs[testID].Rev, store.docs[testID].Records)
	}
	body := `{"rev":12,"records":{"bank.checks":` + string(checks) + `}}`
	if w := do(t, h, http.MethodPut, "/api/v1/companies/"+testID+"/records", body, nil); w.Code != http.StatusBadRequest {
		t.Fatalf("duplicate check number via the endpoint: %d %s, want 400", w.Code, w.Body.String())
	}
}

// A voided check is a reversal, not a deletion: its number stays taken.
func TestSaveRecordsRefusesReusingVoidedCheckNumber(t *testing.T) {
	store := newFakeStore()
	store.docs[testID] = Doc{Rev: 4, Company: "Synthetic Co"}
	store.tenants[testID] = "owner-a"
	rev := int64(4)
	checks := json.RawMessage(`[` +
		`{"id":"check:1000:103","account":"1000","number":"103","date":"2026-12-05","payee":"Synthetic Vendor A","amount":25,"expense":"6500","void":true,"voidDate":"2026-12-06"},` +
		`{"id":"check:1000:103-new","account":"1000","number":"103","date":"2026-12-07","payee":"Synthetic Vendor B","amount":30,"expense":"6500"}]`)
	_, err := store.SaveRecords(context.Background(), acc("owner-a"), testID, RecordsDoc{
		Rev: &rev, Records: map[string]json.RawMessage{"bank.checks": checks},
	})
	if err == nil || !strings.Contains(err.Error(), "duplicate check number 103 for account 1000") {
		t.Fatalf("voided check number was reused: %v", err)
	}
}

// The number is unique per account, not across the company.
func TestSaveRecordsAllowsSameCheckNumberOnAnotherAccount(t *testing.T) {
	store := newFakeStore()
	store.docs[testID] = Doc{Rev: 2, Company: "Synthetic Co"}
	store.tenants[testID] = "owner-a"
	rev := int64(2)
	checks := json.RawMessage(`[` +
		`{"id":"check:1000:103","account":"1000","number":"103","date":"2026-12-05","payee":"Synthetic Vendor A","amount":25,"expense":"6500"},` +
		`{"id":"check:2000:103","account":"2000","number":"103","date":"2026-12-05","payee":"Synthetic Vendor B","amount":30,"expense":"6500"}]`)
	if _, err := store.SaveRecords(context.Background(), acc("owner-a"), testID, RecordsDoc{
		Rev: &rev, Records: map[string]json.RawMessage{"bank.checks": checks},
	}); err != nil {
		t.Fatalf("same number on another account was refused: %v", err)
	}
	var kept []json.RawMessage
	if err := json.Unmarshal(store.docs[testID].Records["bank.checks"], &kept); err != nil || len(kept) != 2 {
		t.Fatalf("checks not stored: %v (%v)", kept, err)
	}
}

// A company stored before the rule keeps its old rows: an unrelated save must
// still work. Only a records save that carries bank.checks is checked.
func TestSaveRecordsKeepsLegacyDuplicateCheckNumbersOnUnrelatedSave(t *testing.T) {
	store := newFakeStore()
	legacy := json.RawMessage(`[` +
		`{"id":"check:1000:103","account":"1000","number":"103","date":"2026-12-05","payee":"Synthetic Vendor A","amount":25,"expense":"6500"},` +
		`{"id":"check:1000:103-old","account":"1000","number":"103","date":"2026-12-06","payee":"Synthetic Vendor B","amount":30,"expense":"6500"}]`)
	store.docs[testID] = Doc{Rev: 7, Company: "Synthetic Co", Records: map[string]json.RawMessage{"bank.checks": legacy}}
	store.tenants[testID] = "owner-a"
	rev := int64(7)
	customers := []Party{{ID: "C1", Name: "Synthetic Customer"}}
	if _, err := store.SaveRecords(context.Background(), acc("owner-a"), testID, RecordsDoc{
		Rev: &rev, Customers: &customers,
		Records: map[string]json.RawMessage{"bank.reconciliations": json.RawMessage(`[]`)},
	}); err != nil {
		t.Fatalf("unrelated save of a company with a stored duplicate was refused: %v", err)
	}
	if store.docs[testID].Rev != 8 {
		t.Fatalf("unrelated save did not commit: rev %d", store.docs[testID].Rev)
	}
	var kept []json.RawMessage
	if err := json.Unmarshal(store.docs[testID].Records["bank.checks"], &kept); err != nil || len(kept) != 2 {
		t.Fatalf("legacy checks were dropped: %v (%v)", kept, err)
	}
}
