package company

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

// Card 319: a deposit ticket is a records list like the sales documents, so it
// must persist, come back on GET, and appear in History.
func TestHandlerDepositTicketsRoundTripAndHistory(t *testing.T) {
	store := newFakeStore()
	store.docs[testID] = Doc{Rev: 1, Company: "Synthetic Co"}
	store.tenants[testID] = "owner-a"
	h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})
	path := "/api/v1/companies/" + testID + "/records"
	body := `{"rev":1,"records":{"bank.deposits":[{"id":"103","date":"2026-12-05","account":"1000","receipts":["R001"],"total":0.1,"memo":"Synthetic deposit ticket","lines":[{"receipt":"R001","amount":0.1}]}]}}`
	if w := do(t, h, http.MethodPut, path, body, nil); w.Code != http.StatusOK {
		t.Fatalf("save deposit: %d %s", w.Code, w.Body.String())
	}
	w := do(t, h, http.MethodGet, "/api/v1/companies/"+testID, "", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("get company: %d %s", w.Code, w.Body.String())
	}
	var got Doc
	decodeBody(t, w, &got)
	var rows []struct {
		ID       string   `json:"id"`
		Receipts []string `json:"receipts"`
		Total    float64  `json:"total"`
	}
	if err := json.Unmarshal(got.Records["bank.deposits"], &rows); err != nil {
		t.Fatalf("deposits not restored: %s (%v)", got.Records["bank.deposits"], err)
	}
	if len(rows) != 1 || rows[0].ID != "103" || len(rows[0].Receipts) != 1 || rows[0].Receipts[0] != "R001" || rows[0].Total != 0.1 {
		t.Fatalf("deposit row lost: %+v", rows)
	}
	found := false
	for _, c := range store.changes {
		if c.Section == "records:bank.deposits" && c.Action == "update" && strings.Contains(string(c.After), "R001") {
			found = true
		}
	}
	if !found {
		t.Fatalf("history did not record the deposit: %+v", store.changes)
	}
}

// Card 319: two tabs must not put one receipt on two tickets. The server is the
// last check, because the second tab never saw the first tab's save.
func TestHandlerDepositRefusesReceiptOnTwoTickets(t *testing.T) {
	store := newFakeStore()
	store.docs[testID] = Doc{Rev: 1, Company: "Synthetic Co"}
	store.tenants[testID] = "owner-a"
	h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})
	path := "/api/v1/companies/" + testID + "/records"
	body := `{"rev":1,"records":{"bank.deposits":[` +
		`{"id":"103","date":"2026-12-05","account":"1000","receipts":["R001"],"total":0.1,"lines":[{"receipt":"R001","amount":0.1}]},` +
		`{"id":"104","date":"2026-12-05","account":"1000","receipts":["R001"],"total":0.1,"lines":[{"receipt":"R001","amount":0.1}]}]}}`
	w := do(t, h, http.MethodPut, path, body, nil)
	if w.Code != http.StatusBadRequest {
		t.Fatalf("second ticket covering R001: %d %s, want 400", w.Code, w.Body.String())
	}
	err := validateRecords(map[string]json.RawMessage{"bank.deposits": json.RawMessage(`[` +
		`{"id":"103","receipts":["R001"],"total":0.1,"lines":[{"receipt":"R001","amount":0.1}]},` +
		`{"id":"104","receipts":["R001"],"total":0.1,"lines":[{"receipt":"R001","amount":0.1}]}]`)})
	if err == nil || !strings.Contains(err.Error(), "already on deposit") {
		t.Fatalf("reason for a twice-covered receipt: %v, want already on deposit", err)
	}
	if _, ok := store.docs[testID].Records["bank.deposits"]; ok {
		t.Fatal("a refused save must store nothing")
	}
}

func TestHandlerDepositRefusesTotalThatIsNotItsReceipts(t *testing.T) {
	store := newFakeStore()
	store.docs[testID] = Doc{Rev: 1, Company: "Synthetic Co"}
	store.tenants[testID] = "owner-a"
	h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})
	path := "/api/v1/companies/" + testID + "/records"
	body := `{"rev":1,"records":{"bank.deposits":[{"id":"103","date":"2026-12-05","account":"1000","receipts":["R001"],"total":0.11,"lines":[{"receipt":"R001","amount":0.1}]}]}}`
	w := do(t, h, http.MethodPut, path, body, nil)
	if w.Code != http.StatusBadRequest {
		t.Fatalf("mismatched total: %d %s, want 400", w.Code, w.Body.String())
	}
	err := validateRecords(map[string]json.RawMessage{"bank.deposits": json.RawMessage(
		`[{"id":"103","receipts":["R001"],"total":0.11,"lines":[{"receipt":"R001","amount":0.1}]}]`)})
	if err == nil || !strings.Contains(err.Error(), "total does not equal") {
		t.Fatalf("reason for a mismatched total: %v, want total does not equal", err)
	}
}

// A stored ticket may name a receipt the company no longer holds (the receipt was
// deleted). That must still load so the screen can show it, not refuse the company.
func TestHandlerDepositWithStaleReceiptLoads(t *testing.T) {
	store := newFakeStore()
	store.docs[testID] = Doc{Rev: 1, Company: "Synthetic Co"}
	store.tenants[testID] = "owner-a"
	h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})
	path := "/api/v1/companies/" + testID + "/records"
	body := `{"rev":1,"records":{"bank.deposits":[{"id":"103","date":"2026-12-05","account":"1000","receipts":["R999"],"total":1,"lines":[{"receipt":"R999","amount":1}]}]}}`
	if w := do(t, h, http.MethodPut, path, body, nil); w.Code != http.StatusOK {
		t.Fatalf("stale receipt id: %d %s, want 200", w.Code, w.Body.String())
	}
	if w := do(t, h, http.MethodGet, "/api/v1/companies/"+testID, "", nil); w.Code != http.StatusOK || !strings.Contains(w.Body.String(), "R999") {
		t.Fatalf("stale ticket not restored: %d %s", w.Code, w.Body.String())
	}
}
