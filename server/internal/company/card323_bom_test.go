package company

import (
	"encoding/json"
	"testing"
)

// Card 323: an assembly's bill of materials rides on its item record, so one
// company save carries the item and what it is built from. An older company
// without the field must still load, and a component quantity keeps its
// precision (it is a quantity, not money).
func TestItemBillOfMaterialsRoundTrip(t *testing.T) {
	doc := Doc{
		Company:  "Assembly Co",
		Accounts: []Account{{ID: "1000", Desc: "Cash", Type: "Cash"}},
		Items: []Item{{
			ID: "A1", Desc: "Synthetic Assembly", Cls: "Assembly", OnHand: 2,
			Components: []ItemComponent{{Item: "C1", Qty: 2}, {Item: "C2", Qty: 0.125}},
		}, {ID: "C1", Desc: "Synthetic Component", Cls: "Stock", OnHand: 10}},
	}
	raw, err := json.Marshal(doc)
	if err != nil {
		t.Fatal(err)
	}
	normalized, err := normalizeStoredMoney(raw, nil)
	if err != nil {
		t.Fatal(err)
	}
	var stored Doc
	if err := json.Unmarshal(normalized, &stored); err != nil {
		t.Fatal(err)
	}
	if len(stored.Items) != 2 || len(stored.Items[0].Components) != 2 {
		t.Fatalf("bill of materials did not survive the stored document: %+v", stored.Items)
	}
	if got := stored.Items[0].Components[1].Qty; got != 0.125 {
		t.Fatalf("component quantity was rounded as money: %v", got)
	}
	if stored.Items[0].Components[0].Item != "C1" {
		t.Fatalf("component ID lost: %+v", stored.Items[0].Components[0])
	}

	var older Item
	if err := json.Unmarshal([]byte(`{"id":"I1","desc":"Old item","cls":"Stock"}`), &older); err != nil {
		t.Fatal(err)
	}
	if older.Components != nil {
		t.Fatalf("an item without a bill of materials must read as none, got %+v", older.Components)
	}
}
