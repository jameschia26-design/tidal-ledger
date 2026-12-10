package company

import (
	"context"
	"testing"
)

// Card 315 follow-up: a keyless (imported) row is matched to the stored journal
// by its content, so the content match must cover every field that changes the
// stored row and must count occurrences. Otherwise a row inside a closed period
// can be unposted, voided or halved in number without the server noticing.

func keylessJuneEntry() Entry {
	return Entry{Date: "2026-03-01", Ref: "JE-LEGACY", Memo: "before the lock", Posted: true, Lines: []Line{
		{Account: "1000", Desc: "Cash", Debit: 10}, {Account: "2000", Desc: "Revenue", Credit: 10},
	}}
}

func newClosedKeylessCompany(t *testing.T, s *PG, a Access, entries []Entry) (string, int64) {
	t.Helper()
	ctx := context.Background()
	sum, err := s.Create(ctx, a, a.UserID, Doc{
		Company:     "Keyless Closed Co",
		CompanyInfo: &CompanyInfo{Name: "Keyless Closed Co", FiscalYearStart: "2026-01-01"},
		Accounts:    closedAccounts(),
		Entries:     entries,
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Update(ctx, a, sum.ID, Doc{Company: "Keyless Closed Co", CompanyInfo: &CompanyInfo{
		Name: "Keyless Closed Co", FiscalYearStart: "2026-01-01", ClosedThrough: "2026-06-30",
	}}); err != nil {
		t.Fatal(err)
	}
	got, err := s.Get(ctx, a, sum.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Entries) != len(entries) {
		t.Fatalf("stored %d entries, want %d", len(got.Entries), len(entries))
	}
	return sum.ID, got.Rev
}

// A keyless row inside the closed period may be saved back exactly as stored, but
// any field that changes the stored row is a change to a dated balance and must
// be refused. Unposting and voiding were invisible to the old fingerprint.
func TestSaveRecordsRefusesChangingKeylessRowInClosedPeriod(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	a := acc("owner-a")

	edits := map[string]func(Entry) Entry{
		"unposted":      func(e Entry) Entry { e.Posted = false; return e },
		"voided":        func(e Entry) Entry { e.Void = true; return e },
		"line desc":     func(e Entry) Entry { e.Lines[0].Desc = "Petty cash"; return e },
		"line amount":   func(e Entry) Entry { e.Lines[0].Debit = 12; e.Lines[1].Credit = 12; return e },
		"other account": func(e Entry) Entry { e.Lines[0].Account = "2000"; return e },
		"reference":     func(e Entry) Entry { e.Ref = "JE-RENAMED"; return e },
		"date":          func(e Entry) Entry { e.Date = "2026-03-02"; return e },
		"memo":          func(e Entry) Entry { e.Memo = "edited after the lock"; return e },
	}
	for name, edit := range edits {
		t.Run(name, func(t *testing.T) {
			// A fresh company per field: one refused save must not limit the next subtest.
			id, rev := newClosedKeylessCompany(t, s, a, []Entry{keylessJuneEntry()})
			entries := []Entry{edit(keylessJuneEntry())}
			_, err := s.SaveRecords(ctx, a, id, RecordsDoc{Rev: &rev, Entries: &entries})
			wantPeriodClosed(t, err)
			got, err := s.Get(ctx, a, id)
			if err != nil {
				t.Fatal(err)
			}
			if got.Rev != rev || len(got.Entries) != 1 || !sameEntry(got.Entries[0], keylessJuneEntry()) {
				t.Fatalf("refused change altered the company: rev=%d entries=%+v", got.Rev, got.Entries)
			}
		})
	}

	t.Run("unchanged keyless row still saves with another section", func(t *testing.T) {
		id, rev := newClosedKeylessCompany(t, s, a, []Entry{keylessJuneEntry()})
		entries := []Entry{keylessJuneEntry()}
		customers := []Party{{ID: "C1", Name: "One"}}
		if _, err := s.SaveRecords(ctx, a, id, RecordsDoc{Rev: &rev, Entries: &entries, Customers: &customers}); err != nil {
			t.Fatalf("grandfathered keyless row refused: %v", err)
		}
	})
}

// Two identical keyless rows are two records: dropping one is a change to a dated
// balance inside the closed period and must be refused. A single content match
// used to satisfy both rows, so the delete slipped through.
func TestSaveRecordsRefusesDeletingOneOfTwoIdenticalKeylessRows(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	a := acc("owner-a")
	id, rev := newClosedKeylessCompany(t, s, a, []Entry{keylessJuneEntry(), keylessJuneEntry()})

	one := []Entry{keylessJuneEntry()}
	_, err := s.SaveRecords(ctx, a, id, RecordsDoc{Rev: &rev, Entries: &one})
	wantPeriodClosed(t, err)
	got, err := s.Get(ctx, a, id)
	if err != nil {
		t.Fatal(err)
	}
	if got.Rev != rev || len(got.Entries) != 2 {
		t.Fatalf("refused delete changed the company: rev=%d entries=%+v", got.Rev, got.Entries)
	}

	t.Run("both identical rows still save unchanged", func(t *testing.T) {
		freshID, freshRev := newClosedKeylessCompany(t, s, a, []Entry{keylessJuneEntry(), keylessJuneEntry()})
		two := []Entry{keylessJuneEntry(), keylessJuneEntry()}
		customers := []Party{{ID: "C1", Name: "One"}}
		if _, err := s.SaveRecords(ctx, a, freshID, RecordsDoc{Rev: &freshRev, Entries: &two, Customers: &customers}); err != nil {
			t.Fatalf("unchanged identical rows refused: %v", err)
		}
	})
}
