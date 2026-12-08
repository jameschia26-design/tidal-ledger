package company

import "testing"

// Card 258: a renamed or deleted customer, vendor or item travels with the
// records save, so Change ID and Delete survive a reload of a saved company.
func TestSaveRecordsCarriesPartiesAndItems(t *testing.T) {
	stored := Doc{Company: "One", Customers: []Party{{ID: "C001", Name: "A"}}, Vendors: []Party{{ID: "V001", Name: "B"}}, Items: []Item{{ID: "I001", Desc: "Thing"}}}
	renamed := []Party{{ID: "C900", Name: "A"}}
	vendors := []Party{}
	items := []Item{{ID: "I001", Desc: "Thing renamed"}}
	applyRecords(&stored, RecordsDoc{Customers: &renamed, Vendors: &vendors, Items: &items})
	if len(stored.Customers) != 1 || stored.Customers[0].ID != "C900" {
		t.Fatalf("customer rename not saved: %+v", stored.Customers)
	}
	if len(stored.Vendors) != 0 {
		t.Fatalf("vendor delete not saved: %+v", stored.Vendors)
	}
	if stored.Items[0].Desc != "Thing renamed" {
		t.Fatalf("item rename not saved: %+v", stored.Items)
	}
}
