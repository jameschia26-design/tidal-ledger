package company

import (
	"context"
	"errors"
	"testing"
)

// Card 246: a records save built from an older revision must be refused, so a
// second tab cannot silently undo a void or drop a payroll journal row.
func TestSaveRecordsRefusesStaleRevision(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	created, err := s.Create(ctx, acc("owner-a"), "owner-a", Doc{Company: "Synthetic Co", Accounts: []Account{{ID: "1000", Desc: "Cash"}}})
	if err != nil {
		t.Fatal(err)
	}
	if created.Rev != 1 {
		t.Fatalf("new company rev = %d, want 1", created.Rev)
	}

	// Tab A voids a check at revision 1.
	voided := []PayCheck{{Date: "2026-12-10", ID: "E001", Name: "A", Gross: 10, Net: 10, Cash: "1000", CheckNo: "601", Void: true}}
	rev1 := int64(1)
	sumA, err := s.SaveRecords(ctx, acc("owner-a"), created.ID, RecordsDoc{Rev: &rev1, PayChecks: &voided})
	if err != nil {
		t.Fatalf("first save: %v", err)
	}
	if sumA.Rev != 2 {
		t.Fatalf("rev after save = %d, want 2", sumA.Rev)
	}

	// Tab B still holds revision 1 and tries to write its own copy, which has the
	// check live and no journal row.
	stale := []PayCheck{{Date: "2026-12-10", ID: "E001", Name: "A", Gross: 10, Net: 10, Cash: "1000", CheckNo: "601"}}
	if _, err := s.SaveRecords(ctx, acc("owner-a"), created.ID, RecordsDoc{Rev: &rev1, PayChecks: &stale}); !errors.Is(err, ErrStale) {
		t.Fatalf("stale save accepted: %v", err)
	}

	// The void survives.
	got, err := s.Get(ctx, acc("owner-a"), created.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(got.PayChecks) != 1 || !got.PayChecks[0].Void {
		t.Fatalf("stale save undid the void: %+v", got.PayChecks)
	}
	if got.Rev != 2 {
		t.Fatalf("refused save still bumped rev to %d", got.Rev)
	}

	// The tab that reloaded at revision 2 saves normally.
	rev2 := int64(2)
	if _, err := s.SaveRecords(ctx, acc("owner-a"), created.ID, RecordsDoc{Rev: &rev2, PayChecks: &stale}); err != nil {
		t.Fatalf("save at current rev: %v", err)
	}
}
