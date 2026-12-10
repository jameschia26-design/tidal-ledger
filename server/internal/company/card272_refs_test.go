package company

import (
	"encoding/json"
	"strings"
	"testing"
)

// Removing account 6100 while a stored journal line still names it must be
// refused with a plain reason; the save stores nothing.
func TestSaveRecordsRefusesRemovingReferencedAccount(t *testing.T) {
	stored := Doc{
		Company:  "One",
		Accounts: []Account{{ID: "1000", Desc: "Cash"}, {ID: "6100", Desc: "Old expense"}},
		Entries: []Entry{{Key: "k1", Date: "2026-01-01", Ref: "JE-1",
			Lines: []Line{{Account: "1000", Debit: 10}, {Account: "6100", Credit: 10}}}},
	}
	next := []Account{{ID: "1000", Desc: "Cash"}}
	if err := validateAccountRefs(Doc{Company: "One", Accounts: next, Entries: stored.Entries}, &stored); err == nil {
		t.Fatal("removing 6100 with a stored JE-1 line was accepted")
	} else if !strings.Contains(err.Error(), "6100") || !strings.Contains(err.Error(), "journal lines") {
		t.Fatalf("refusal does not name the account and use: %v", err)
	}
}

// A proper rename moves the journal line with the account, so the final
// document has no stranded reference and the save passes.
func TestSaveRecordsAllowsRenameThatMovesReferences(t *testing.T) {
	stored := Doc{
		Company:  "One",
		Accounts: []Account{{ID: "1000", Desc: "Cash"}, {ID: "6100", Desc: "Old expense"}},
		Entries: []Entry{{Key: "k1", Date: "2026-01-01", Ref: "JE-1",
			Lines: []Line{{Account: "1000", Debit: 10}, {Account: "6100", Credit: 10}}}},
	}
	moved := []Entry{{Key: "k1", Date: "2026-01-01", Ref: "JE-1",
		Lines: []Line{{Account: "1000", Debit: 10}, {Account: "6200", Credit: 10}}}}
	next := Doc{Company: "One",
		Accounts: []Account{{ID: "1000", Desc: "Cash"}, {ID: "6200", Desc: "Old expense"}},
		Entries:  moved}
	if err := validateAccountRefs(next, &stored); err != nil {
		t.Fatalf("rename moving every reference was refused: %v", err)
	}
}

// Removing an account named only by a stored bank check is refused too: the
// check register strands, not just the journal.
func TestSaveRecordsRefusesRemovingCheckAccount(t *testing.T) {
	stored := Doc{
		Company:  "One",
		Accounts: []Account{{ID: "1000", Desc: "Cash"}},
	}
	stored.Records = map[string]json.RawMessage{
		"bank.checks": json.RawMessage(`[{"id":"check:1000:103","account":"1000","number":"103","date":"2026-12-05","payee":"V","amount":25,"expense":"6500"}]`),
	}
	// SaveRecords preserves Records: the next document keeps the stored checks
	// while dropping the chart, so 1000 (the check account) is still stranded.
	next := Doc{Company: "One", Accounts: []Account{}}
	next.Records = stored.Records
	if err := validateAccountRefs(next, &stored); err == nil {
		t.Fatal("removing 1000 named by a stored bank check was accepted")
	} else if !strings.Contains(err.Error(), "1000") || !strings.Contains(err.Error(), "bank checks") {
		t.Fatalf("refusal does not name the account and use: %v", err)
	}
}

// A reference that was already missing before this save is grandfathered: an
// unrelated edit must not strand old data.
func TestSaveRecordsGrandfathersPreExistingMissingReference(t *testing.T) {
	stored := Doc{
		Company:  "One",
		Accounts: []Account{{ID: "1000", Desc: "Cash"}},
		Entries: []Entry{{Key: "k1", Date: "2026-01-01", Ref: "JE-1",
			Lines: []Line{{Account: "1000", Debit: 10}, {Account: "9999", Credit: 10}}}},
	}
	next := stored
	next.Customers = []Party{{ID: "C1", Name: "Buyer"}}
	if err := validateAccountRefs(next, &stored); err != nil {
		t.Fatalf("unrelated save re-validated a pre-existing missing ref: %v", err)
	}
}
