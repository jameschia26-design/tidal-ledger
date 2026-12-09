package company

import (
	"encoding/json"
	"strings"
	"testing"
)

// Card 272: the chart travels with the records save, so an account added,
// renamed or deleted in the browser survives a reload of a saved company.
func TestSaveRecordsCarriesAccounts(t *testing.T) {
	stored := Doc{Company: "One", Accounts: []Account{{ID: "1000", Desc: "Cash", Type: "Cash"}}}
	next := []Account{{ID: "1000", Desc: "Cash", Type: "Cash"}, {ID: "1010", Desc: "Petty cash", Type: "Cash"}}
	applyRecords(&stored, RecordsDoc{Accounts: &next})
	if len(stored.Accounts) != 2 || stored.Accounts[1].ID != "1010" {
		t.Fatalf("account not saved: %+v", stored.Accounts)
	}
}

// A save that does not carry a chart must leave the stored one alone.
func TestSaveRecordsNilAccountsKeepsStoredChart(t *testing.T) {
	stored := Doc{Company: "One", Accounts: []Account{{ID: "1000", Desc: "Cash", Type: "Cash"}}}
	applyRecords(&stored, RecordsDoc{})
	if len(stored.Accounts) != 1 || stored.Accounts[0].ID != "1000" {
		t.Fatalf("stored chart changed: %+v", stored.Accounts)
	}
}

func TestValidateAccounts(t *testing.T) {
	base := func(accounts ...Account) Doc { return Doc{Company: "One", Accounts: accounts} }
	ok := base(
		Account{ID: "1000", Desc: "Cash"},
		Account{ID: "1010", Desc: strings.Repeat("x", 200)},
	)
	if err := validate(ok); err != nil {
		t.Fatalf("valid chart refused: %v", err)
	}
	cases := map[string]Doc{
		"empty id":       base(Account{ID: " ", Desc: "Cash"}),
		"duplicate id":   base(Account{ID: "1000", Desc: "Cash"}, Account{ID: "1000", Desc: "Bank"}),
		"case duplicate": base(Account{ID: "Acme", Desc: "Cash"}, Account{ID: "ACME", Desc: "Bank"}),
		"long id":        base(Account{ID: strings.Repeat("1", 65), Desc: "Cash"}),
		"long desc":      base(Account{ID: "1000", Desc: strings.Repeat("x", 201)}),
	}
	for name, doc := range cases {
		if err := validate(doc); err == nil {
			t.Fatalf("%s was accepted", name)
		}
	}
}

// Card 272 audit: every field the browser edits must survive the JSON round trip.
func TestAccountFieldsRoundTrip(t *testing.T) {
	balance := 123.45
	stored := Doc{Company: "One", Accounts: []Account{{ID: "1000", Desc: "Cash", Type: "Cash", TypeCode: "0", Inactive: true, Balance: &balance}}}
	raw, err := json.Marshal(stored)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	var back Doc
	if err := json.Unmarshal(raw, &back); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if len(back.Accounts) != 1 || !back.Accounts[0].Inactive || back.Accounts[0].Balance == nil || *back.Accounts[0].Balance != 123.45 {
		t.Fatalf("account fields lost: %+v", back.Accounts)
	}
	// A records save carrying the chart keeps the same fields.
	applyRecords(&back, RecordsDoc{Accounts: &[]Account{{ID: "1000", Desc: "Cash", Inactive: true, Balance: &balance}}})
	if !back.Accounts[0].Inactive || back.Accounts[0].Balance == nil {
		t.Fatalf("save dropped account fields: %+v", back.Accounts)
	}
}
