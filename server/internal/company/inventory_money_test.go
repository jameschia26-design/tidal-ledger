package company

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

// Card 316: an inventory adjustment is a records list like the sales documents,
// so it must persist and come back on GET, and History must record the change.
func TestHandlerInventoryAdjustmentsRoundTripAndHistory(t *testing.T) {
	store := newFakeStore()
	store.docs[testID] = Doc{Rev: 1, Company: "Synthetic Co"}
	store.tenants[testID] = "owner-a"
	h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})
	path := "/api/v1/companies/" + testID + "/records"
	body := `{"rev":1,"records":{"inventory.adjustments":[{"id":"ADJ-001","date":"2026-12-05","item":"I001","change":5,"reason":"Count correction"}]}}`
	if w := do(t, h, http.MethodPut, path, body, nil); w.Code != http.StatusOK {
		t.Fatalf("save adjustment: %d %s", w.Code, w.Body.String())
	}
	w := do(t, h, http.MethodGet, "/api/v1/companies/"+testID, "", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("get company: %d %s", w.Code, w.Body.String())
	}
	var got Doc
	decodeBody(t, w, &got)
	var rows []struct {
		ID     string  `json:"id"`
		Item   string  `json:"item"`
		Change float64 `json:"change"`
	}
	if err := json.Unmarshal(got.Records["inventory.adjustments"], &rows); err != nil {
		t.Fatalf("adjustments not restored: %s (%v)", got.Records["inventory.adjustments"], err)
	}
	if len(rows) != 1 || rows[0].ID != "ADJ-001" || rows[0].Item != "I001" || rows[0].Change != 5 {
		t.Fatalf("adjustment row lost: %+v", rows)
	}
	found := false
	for _, c := range store.changes {
		if c.Section == "records:inventory.adjustments" && c.Action == "update" && strings.Contains(string(c.After), "ADJ-001") {
			found = true
		}
	}
	if !found {
		t.Fatalf("history did not record the adjustment: %+v", store.changes)
	}
}

// Card 316: float residue on a whole cent is accepted but must not be stored.
// A legacy third-decimal row is left alone on an unrelated save.
func TestHandlerSaveStoresWholeCentMoneyAndKeepsLegacyRows(t *testing.T) {
	legacy := Entry{Key: "legacy", Date: "2026-01-01", Ref: "JE-1", Posted: true, Lines: []Line{
		{Account: "1000", Debit: 10.005}, {Account: "2000", Credit: 10.005},
	}}
	store := newFakeStore()
	store.docs[testID] = Doc{
		Rev: 1, Company: "Cents Co",
		Accounts: []Account{{ID: "1000", Desc: "Cash"}, {ID: "2000", Desc: "Revenue"}},
		Entries:  []Entry{legacy},
	}
	store.tenants[testID] = "owner-a"
	h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})
	path := "/api/v1/companies/" + testID + "/records"

	noisy := `{"rev":1,"entries":[{"key":"legacy","date":"2026-01-01","ref":"JE-1","posted":true,"lines":[{"account":"1000","debit":10.005},{"account":"2000","credit":10.005}]},` +
		`{"key":"noise","date":"2026-01-01","ref":"JE-2","posted":true,"lines":[{"account":"1000","debit":0.30000000000000004},{"account":"2000","credit":0.30000000000000004}]}],` +
		`"records":{"sales.invoices":[{"id":"INV1","total":0.30000000000000004,"amount":0.1}]}}`
	if w := do(t, h, http.MethodPut, path, noisy, nil); w.Code != http.StatusOK {
		t.Fatalf("save noisy amount: %d %s", w.Code, w.Body.String())
	}
	get := do(t, h, http.MethodGet, "/api/v1/companies/"+testID, "", nil)
	if get.Code != http.StatusOK {
		t.Fatalf("get company: %d %s", get.Code, get.Body.String())
	}
	if strings.Contains(get.Body.String(), "0.30000000000000004") {
		t.Fatalf("GET returned binary residue: %s", get.Body.String())
	}
	var got Doc
	decodeBody(t, get, &got)
	for _, e := range got.Entries {
		if e.Key == "noise" && (e.Lines[0].Debit != 0.3 || e.Lines[1].Credit != 0.3) {
			t.Fatalf("stored cents are not 0.3: %+v", e.Lines)
		}
	}
	var invoices []struct {
		Total  float64 `json:"total"`
		Amount float64 `json:"amount"`
	}
	if err := json.Unmarshal(got.Records["sales.invoices"], &invoices); err != nil || len(invoices) != 1 || invoices[0].Total != 0.3 {
		t.Fatalf("records money not rounded: %s (%v)", got.Records["sales.invoices"], err)
	}
	export := do(t, h, http.MethodGet, "/api/v1/companies/"+testID+"/export", "", nil)
	if export.Code != http.StatusOK {
		t.Fatalf("export: %d %s", export.Code, export.Body.String())
	}
	if strings.Contains(export.Body.String(), "0.30000000000000004") || !strings.Contains(export.Body.String(), `"total":0.3`) {
		t.Fatalf("export disagrees with GET: %s", export.Body.String())
	}

	// The legacy 10.005 row is not carried by this unrelated save: it must stay as stored.
	unrelated := `{"rev":2,"records":{"inventory.adjustments":[{"id":"ADJ-001","date":"2026-12-05","item":"I001","change":5}]}}`
	if w := do(t, h, http.MethodPut, path, unrelated, nil); w.Code != http.StatusOK {
		t.Fatalf("unrelated save: %d %s", w.Code, w.Body.String())
	}
	get = do(t, h, http.MethodGet, "/api/v1/companies/"+testID, "", nil)
	if !strings.Contains(get.Body.String(), "10.005") {
		t.Fatalf("legacy row was silently rewritten: %s", get.Body.String())
	}

	// A genuinely new third decimal is still refused before anything is stored.
	bad := `{"rev":3,"entries":[{"key":"bad","date":"2026-01-01","ref":"JE-3","posted":true,"lines":[{"account":"1000","debit":10.006},{"account":"2000","credit":10.006}]}]}`
	if w := do(t, h, http.MethodPut, path, bad, nil); w.Code != http.StatusBadRequest || !strings.Contains(w.Body.String(), "entry_bad_amount") {
		t.Fatalf("new third decimal: %d %s, want 400 entry_bad_amount", w.Code, w.Body.String())
	}
}
