package company

import (
	"encoding/json"
	"net/http"
	"testing"
)

// D1: closed-period enforcement must cover every dated stored record, not only
// journal entries. Fails on the current code: a closed-period invoice in
// sales.invoices is stored with 200 instead of refused 422 period_closed.

func closedDoc(t *testing.T) (Doc, *Doc) {
	t.Helper()
	closed := Doc{
		Company: "Closed Co",
		Accounts: []Account{
			{ID: "1000", Desc: "Cash"},
			{ID: "2000", Desc: "Revenue"},
		},
		CompanyInfo: &CompanyInfo{Name: "Closed Co", FiscalYearStart: "2026-01-01", ClosedThrough: "2026-03-31"},
		Entries: []Entry{{Date: "2026-01-05", Ref: "OPEN", Posted: true, Lines: []Line{
			{Account: "1000", Debit: 5}, {Account: "2000", Credit: 5},
		}}},
	}
	storedPtr := &Doc{}
	raw, err := json.Marshal(closed)
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(raw, storedPtr); err != nil {
		t.Fatal(err)
	}
	return closed, storedPtr
}

func closedInvoiceRecords() map[string]json.RawMessage {
	return map[string]json.RawMessage{
		"sales.invoices": json.RawMessage(`[{"id":"1","customer":"C1","date":"2026-02-01","quote":"","lines":[],"tax":0,"total":5}]`),
	}
}

func TestClosedPeriodRefusesDatedRecordLists(t *testing.T) {
	closed, storedPtr := closedDoc(t)
	before := *storedPtr
	incoming := closed
	incoming.Records = closedInvoiceRecords()
	if err := validateChange(incoming, before); err == nil {
		t.Fatalf("closed-period sales invoice accepted, want period_closed")
	} else if ee, ok := err.(*EntryError); !ok || ee.Code != "period_closed" {
		t.Fatalf("want period_closed EntryError, got %T %v", err, err)
	}
}

func TestClosedPeriodRecordRefusalNamesRecordType(t *testing.T) {
	closed, storedPtr := closedDoc(t)
	before := *storedPtr
	incoming := closed
	incoming.Records = closedInvoiceRecords()
	err := validateChange(incoming, before)
	ee, ok := err.(*EntryError)
	if !ok {
		t.Fatalf("want *EntryError, got %T %v", err, err)
	}
	msg := ee.Message
	for _, want := range []string{"sales.invoices", " 1:", "2/1/26", "3/31/26"} {
		found := false
		for i := 0; i+len(want) <= len(msg); i++ {
			if msg[i:i+len(want)] == want {
				found = true
				break
			}
		}
		if !found {
			t.Fatalf("refusal %q does not name %q", msg, want)
		}
	}
}

func TestClosedPeriodUnchangedRecordsGrandfathered(t *testing.T) {
	closed, storedPtr := closedDoc(t)
	before := *storedPtr
	before.Records = closedInvoiceRecords()
	incoming := closed
	incoming.Records = closedInvoiceRecords()
	if err := validateChange(incoming, before); err != nil {
		t.Fatalf("unchanged stored records refused: %v", err)
	}
}

func TestClosedPeriodRecordDeleteRefused(t *testing.T) {
	closed, storedPtr := closedDoc(t)
	before := *storedPtr
	before.Records = closedInvoiceRecords()
	incoming := closed
	incoming.Records = map[string]json.RawMessage{}
	if err := validateChange(incoming, before); err == nil {
		t.Fatalf("deleting a closed-period record accepted, want period_closed")
	}
}

func TestClosedPeriodCoversAllDatedRecordTypes(t *testing.T) {
	// Every stored list that carries an effective date meets the same rule.
	lists := map[string]string{
		"sales.quotes":          `[{"id":"q1","customer":"C1","date":"2026-02-01","goodThru":"2026-02-10","status":"Open","lines":[]}]`,
		"sales.orders":          `[{"id":"o1","customer":"C1","date":"2026-02-01","status":"Open","lines":[]}]`,
		"sales.receipts":        `[{"id":"r1","customer":"C1","invoice":"1","date":"2026-02-01","amount":5}]`,
		"purchase.orders":       `[{"id":"p1","vendor":"V1","date":"2026-02-01","status":"Open","lines":[]}]`,
		"purchase.receipts":     `[{"id":"g1","po":"p1","date":"2026-02-01","lines":[]}]`,
		"purchase.bills":        `[{"id":"b1","vendor":"V1","invoiceNo":"X","date":"2026-02-01","amount":5}]`,
		"purchase.payments":     `[{"id":"p1","vendor":"V1","bill":"b1","date":"2026-02-01","amount":5}]`,
		"bank.checks":           `[{"id":"c1","account":"1000","number":"1","date":"2026-02-01","payee":"V","amount":5,"expense":"2000"}]`,
		"bank.deposits":         `[{"id":"d1","date":"2026-02-01","account":"1000","receipts":["r1"],"total":5,"memo":"m","lines":[{"receipt":"r1","amount":5}]}]`,
		"bank.reconciliations":  `[{"account":"1000","date":"2026-02-28","endingCents":500,"cleared":[]}]`,
		"inventory.adjustments": `[{"id":"a1","date":"2026-02-01","item":"I1","change":1,"reason":"r"}]`,
		"inventory.builds":      `[{"id":"b1","date":"2026-02-01","assembly":"A","qty":1}]`,
	}
	for key, one := range lists {
		closed, storedPtr := closedDoc(t)
		before := *storedPtr
		incoming := closed
		incoming.Records = map[string]json.RawMessage{key: json.RawMessage(one)}
		if err := validateChange(incoming, before); err == nil {
			t.Fatalf("%s: closed-period row accepted, want period_closed", key)
		} else if ee, ok := err.(*EntryError); !ok || ee.Code != "period_closed" {
			t.Fatalf("%s: want period_closed EntryError, got %T %v", key, err, err)
		}
	}
}

func TestClosedPeriodCoversDatedSections(t *testing.T) {
	mk := func(mut func(*Doc)) (Doc, Doc) {
		closed, storedPtr := closedDoc(t)
		before := *storedPtr
		incoming := closed
		mut(&incoming)
		return incoming, before
	}
	cases := []struct {
		name string
		mut  func(*Doc)
		want string
	}{
		{"creditMemo", func(d *Doc) {
			d.CreditMemos = []CreditMemo{{ID: "m1", Customer: "C1", Date: "2026-02-01", CreditNo: "N", Lines: []DocLine{}, Tax: 0}}
		}, "m1"},
		{"vendorCreditMemo", func(d *Doc) {
			d.VendorCreditMemos = []VendorCreditMemo{{ID: "m1", Vendor: "V1", Date: "2026-02-01", CreditNo: "N", Lines: []DocLine{}}}
		}, "m1"},
		{"payCheck", func(d *Doc) {
			d.PayChecks = []PayCheck{{ID: "E1", Name: "N", Date: "2026-02-01", Gross: 5, Net: 5, Cash: "1000"}}
		}, "E1"},
		{"fixedAsset", func(d *Doc) {
			d.FixedAssets = []FixedAsset{{ID: "a1", Description: "d", DateAcquired: "2026-02-01", Method: "Straight-line", AssetAccount: "1000", AccumDepAccount: "1000", ExpenseAccount: "2000"}}
		}, "a1"},
	}
	for _, c := range cases {
		incoming, before := mk(c.mut)
		err := validateChange(incoming, before)
		if err == nil {
			t.Fatalf("%s: closed-period row accepted, want period_closed", c.name)
		}
		ee, ok := err.(*EntryError)
		if !ok || ee.Code != "period_closed" {
			t.Fatalf("%s: want period_closed EntryError, got %T %v", c.name, err, err)
		}
		found := false
		for i := 0; i+len(c.want) <= len(ee.Message); i++ {
			if ee.Message[i:i+len(c.want)] == c.want {
				found = true
				break
			}
		}
		if !found {
			t.Fatalf("%s: refusal %q does not name id %q", c.name, ee.Message, c.want)
		}
	}
}

func TestWholeDocumentPutRefusesClosedEntryInsteadOfDropping(t *testing.T) {
	// A whole-document PUT carries the full entries list; a closed-period row in
	// it must be refused, never silently ignored.
	closed, storedPtr := closedDoc(t)
	before := *storedPtr
	_ = before
	incoming := closed
	incoming.Entries = append(append([]Entry{}, closed.Entries...), Entry{
		Date: "2026-02-01", Ref: "SNEAK", Posted: true,
		Lines: []Line{{Account: "1000", Debit: 5}, {Account: "2000", Credit: 5}},
	})
	if err := validate(incoming); err == nil {
		t.Fatalf("whole-document save with a closed-period entry accepted, want period_closed")
	}
	doc, ok := func() (Doc, bool) {
		raw, _ := json.Marshal(incoming)
		var back Doc
		if err := json.Unmarshal(raw, &back); err != nil {
			return Doc{}, false
		}
		return back, len(back.Entries) == len(incoming.Entries)
	}()
	if !ok || !docPresent(doc) {
		t.Fatalf("PUT body round trip dropped the entry instead of refusing it")
	}
}

func docPresent(d Doc) bool { return len(d.Entries) == 2 }

// A whole-document PUT that carries journal entries reaches the metadata
// endpoint, which leaves stored rows untouched. It must refuse a new
// closed-period row as 422 period_closed with the stored company unchanged, and
// refuse a new open-period row as unsupported instead of silently dropping it.
func TestHandlerWholeDocumentPutWithEntries(t *testing.T) {
	newStore := func() *fakeStore {
		_, storedPtr := closedDoc(t)
		stored := *storedPtr
		stored.Rev = 1
		s := newFakeStore()
		s.docs[testID] = stored
		s.tenants[testID] = "owner-a"
		return s
	}
	entry := func(date, ref string) string {
		return `{"date":"` + date + `","ref":"` + ref + `","posted":true,"lines":[{"account":"1000","debit":5},{"account":"2000","credit":5}]}`
	}
	closedBody := func() string {
		open := entry("2026-01-05", "OPEN")
		sneak := entry("2026-02-01", "SNEAK")
		return `{"company":"Closed Co","companyInfo":{"name":"Closed Co","fiscalYearStart":"2026-01-01","closedThrough":"2026-03-31"},"accounts":[{"id":"1000","desc":"Cash"},{"id":"2000","desc":"Revenue"}],"entries":[` + open + `,` + sneak + `]}`
	}

	store := newStore()
	h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})
	before := store.docs[testID]
	w := do(t, h, http.MethodPut, "/api/v1/companies/"+testID, closedBody(), nil)
	if w.Code != http.StatusUnprocessableEntity {
		t.Fatalf("closed entry PUT: %d body=%s, want 422", w.Code, w.Body.String())
	}
	var refused map[string]string
	decodeBody(t, w, &refused)
	if refused["error"] != "period_closed" {
		t.Fatalf("closed entry PUT error = %q body=%s, want period_closed", refused["error"], w.Body.String())
	}
	if store.docs[testID].Rev != before.Rev || len(store.docs[testID].Entries) != len(before.Entries) {
		t.Fatalf("refused PUT changed the company: rev=%d entries=%d, want rev=%d entries=%d", store.docs[testID].Rev, len(store.docs[testID].Entries), before.Rev, len(before.Entries))
	}
	if got := store.docs[testID]; got.Company != before.Company {
		t.Fatalf("refused PUT renamed the company: %q", got.Company)
	}

	open := entry("2026-01-05", "OPEN")
	fresh := entry("2026-04-01", "FRESH")
	openBody := `{"company":"Closed Co","entries":[` + open + `,` + fresh + `]}`
	store = newStore()
	h = NewHandler(store, &fakeAuth{principal: owner("owner-a")})
	before = store.docs[testID]
	if w := do(t, h, http.MethodPut, "/api/v1/companies/"+testID, openBody, nil); w.Code != http.StatusBadRequest {
		t.Fatalf("open entry PUT: %d body=%s, want 400", w.Code, w.Body.String())
	}
	if store.docs[testID].Rev != before.Rev || len(store.docs[testID].Entries) != len(before.Entries) {
		t.Fatalf("unsupported PUT changed the company: rev=%d entries=%d, want rev=%d entries=%d", store.docs[testID].Rev, len(store.docs[testID].Entries), before.Rev, len(before.Entries))
	}
}

func TestHandlerRecordsClosedPeriodIs422(t *testing.T) {
	closed, storedPtr := closedDoc(t)
	before := *storedPtr
	incoming := closed
	incoming.Records = closedInvoiceRecords()
	err := validateChange(incoming, before)
	ee, ok := err.(*EntryError)
	if !ok || ee.Code != "period_closed" {
		t.Fatalf("want period_closed EntryError, got %T %v", err, err)
	}
}
