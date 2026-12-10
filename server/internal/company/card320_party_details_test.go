package company

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

// Card 320: a customer or vendor record keeps every maintain-window field it
// stores, the save round trip does not drop them, and bad values are refused.
func TestPartyDetailsRoundTripAndSave(t *testing.T) {
	limit := int64(123456)
	stored := Doc{Company: "One", Customers: []Party{{
		ID: "C025", Name: "Saved Co", Phone: "(555) 111-2222", Balance: 12.34,
		Details: map[string]string{
			"billContact": "Ada Lovelace", "addr1": "9 Main Street", "city": "Springfield",
			"st": "IL", "zip": "62704", "country": "USA", "terms": "Net 15",
		},
		Flags:            map[string]bool{"inactive": true, "prospect": true},
		CreditLimitCents: &limit,
	}}, Vendors: []Party{{
		ID: "V001", Name: "Vendor One",
		Details: map[string]string{"billContact": "Buyer", "terms": "Net 30", "type1099": "MISC"},
	}}}

	raw, err := json.Marshal(stored)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	var back Doc
	if err := json.Unmarshal(raw, &back); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if back.Customers[0].Details["billContact"] != "Ada Lovelace" || back.Customers[0].Details["terms"] != "Net 15" {
		t.Fatalf("customer details lost in round trip: %+v", back.Customers[0])
	}
	if back.Customers[0].CreditLimitCents == nil || *back.Customers[0].CreditLimitCents != limit {
		t.Fatalf("credit limit lost in round trip: %+v", back.Customers[0].CreditLimitCents)
	}
	if !back.Customers[0].Flags["inactive"] || !back.Customers[0].Flags["prospect"] {
		t.Fatalf("flags lost in round trip: %+v", back.Customers[0].Flags)
	}

	target := Doc{Company: "One"}
	applyRecords(&target, RecordsDoc{Customers: &stored.Customers, Vendors: &stored.Vendors})
	if target.Customers[0].Details["city"] != "Springfield" || target.Vendors[0].Details["type1099"] != "MISC" {
		t.Fatalf("records save dropped party details: %+v %+v", target.Customers, target.Vendors)
	}
	if err := validate(target); err != nil {
		t.Fatalf("valid party details refused: %v", err)
	}
	// A party saved before this build has no details map and must still validate.
	if err := validate(Doc{Company: "One", Customers: []Party{{ID: "C1", Name: "Old"}}}); err != nil {
		t.Fatalf("legacy party refused: %v", err)
	}
}

func TestPartyValidationRefusesBadValues(t *testing.T) {
	negative := int64(-1)
	zero := int64(0)
	cases := []struct {
		name    string
		doc     Doc
		wantErr string
	}{
		{"negative credit limit", Doc{Company: "One", Customers: []Party{{ID: "C1", Name: "One", CreditLimitCents: &negative}}}, "non-negative"},
		{"duplicate customer id", Doc{Company: "One", Customers: []Party{{ID: "C1", Name: "One"}, {ID: "c1", Name: "Two"}}}, "unique"},
		{"duplicate vendor id", Doc{Company: "One", Vendors: []Party{{ID: "V1", Name: "One"}, {ID: "V1", Name: "Two"}}}, "unique"},
		{"unknown terms", Doc{Company: "One", Customers: []Party{{ID: "C1", Name: "One", Details: map[string]string{"terms": "Net 45"}}}}, "terms"},
		{"full card number", Doc{Company: "One", Customers: []Party{{ID: "C1", Name: "One", Details: map[string]string{"cardNo": "4111 1111 1111 1111"}}}}, "card numbers are not stored"},
		{"blank id", Doc{Company: "One", Customers: []Party{{ID: "  ", Name: "One"}}}, "needs an id"},
		{"detail value too long", Doc{Company: "One", Customers: []Party{{ID: "C1", Name: "One", Details: map[string]string{"addr1": strings.Repeat("x", maxPartyDetailValue+1)}}}}, "too long"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			err := validate(c.doc)
			if err == nil || !strings.Contains(err.Error(), c.wantErr) {
				t.Fatalf("want an error containing %q, got %v", c.wantErr, err)
			}
		})
	}
	// A zero limit is still a valid, explicit limit.
	if err := validate(Doc{Company: "One", Customers: []Party{{ID: "C1", Name: "One", CreditLimitCents: &zero}}}); err != nil {
		t.Fatalf("zero credit limit refused: %v", err)
	}
}

// Card 320 follow-up: a records save refused for a party field must carry the
// store's plain sentence in the response body, not the generic bad_request code.
// The browser can then name the card number, terms or duplicate ID that is wrong.
func TestHandlerPartyRefusalKeepsTheSentence(t *testing.T) {
	cases := []struct {
		name string
		body string
		want string
	}{
		{"card number", `{"rev":1,"customers":[{"id":"C1","name":"One","balance":0,"details":{"cardNo":"4111 1111 1111 1111"}}]}`, "card numbers are not stored; keep only the last four digits"},
		{"unknown terms", `{"rev":1,"vendors":[{"id":"V1","name":"One","balance":0,"details":{"terms":"Net 45"}}]}`, "terms must be one of the listed credit terms"},
		{"duplicate id", `{"rev":1,"customers":[{"id":"C1","name":"One","balance":0},{"id":"c1","name":"Two","balance":0}]}`, "customer ids must be unique"},
		{"overlong detail", `{"rev":1,"vendors":[{"id":"V1","name":"One","balance":0,"details":{"addr1":"` + strings.Repeat("x", maxPartyDetailValue+1) + `"}}]}`, "vendor detail"},
		{"negative limit", `{"rev":1,"customers":[{"id":"C1","name":"One","balance":0,"creditLimitCents":-1}]}`, "credit limit must be a non-negative"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			store := newFakeStore()
			store.docs[testID] = Doc{Rev: 1, Company: "Synthetic Co"}
			store.tenants[testID] = "owner-a"
			h := NewHandler(store, &fakeAuth{principal: owner("owner-a")})
			w := do(t, h, http.MethodPut, "/api/v1/companies/"+testID+"/records", tc.body, nil)
			if w.Code != http.StatusBadRequest {
				t.Fatalf("refused save: %d %s, want 400", w.Code, w.Body.String())
			}
			var got map[string]string
			decodeBody(t, w, &got)
			if got["error"] != "bad_party" {
				t.Errorf("error code = %q, want bad_party", got["error"])
			}
			if !strings.Contains(got["message"], tc.want) {
				t.Errorf("message %q does not contain %q", got["message"], tc.want)
			}
			if len(store.docs[testID].Customers) != 0 || len(store.docs[testID].Vendors) != 0 {
				t.Fatalf("a refused save stored parties: %+v %+v", store.docs[testID].Customers, store.docs[testID].Vendors)
			}
		})
	}
}

func TestPartyDetailsLuhnRefusedInAnyField(t *testing.T) {
	// 4111111111111111 passes Luhn; 1234567890123456 does not.
	for _, tc := range []struct {
		name   string
		detail map[string]string
		refuse bool
	}{
		{"cardAddr", map[string]string{"cardAddr": "4111 1111 1111 1111"}, true},
		{"custom1 spaced", map[string]string{"custom1": "4111-1111-1111-1111"}, true},
		{"notes compact", map[string]string{"notes": "4111111111111111"}, true},
		{"non-Luhn reference allowed", map[string]string{"custom1": "1234567890123456"}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			doc := Doc{Company: "One", Customers: []Party{{ID: "C1", Name: "One", Details: tc.detail}}}
			err := validate(doc)
			if tc.refuse {
				if err == nil || !strings.Contains(err.Error(), "card numbers are not stored") {
					t.Fatalf("want Luhn refusal, got %v", err)
				}
			} else if err != nil {
				t.Fatalf("non-Luhn reference refused: %v", err)
			}
		})
	}
}
