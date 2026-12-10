package company

import (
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
