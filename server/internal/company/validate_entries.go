package company

import (
	"encoding/json"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"
)

const (
	maxEntryLines    = 1000
	maxEntryAmount   = 1e12
	maxEntryYear     = 2200
	minEntryYear     = 1900
	maxLegacyBadRefs = 10
)

// EntryError is a journal entry that cannot be saved. Code is stable for the
// browser; Message names the entry and its reference so a person can fix it.
type EntryError struct {
	Code    string `json:"code"`
	Index   int    `json:"index"`
	Ref     string `json:"ref,omitempty"`
	Message string `json:"message"`
	// Date and ClosedThrough are set on period_closed, so the browser can show
	// which row and which lock refused it without parsing the sentence.
	Date          string `json:"date,omitempty"`
	ClosedThrough string `json:"closedThrough,omitempty"`
}

func (e *EntryError) Error() string { return e.Message }

// validateEntries checks every entry against the company chart. It is the single
// rule used by create and import; a records save uses validateEntriesAgainst so a
// stored entry that predates the rule is not blocked just by being saved again.
func validateEntries(entries []Entry, chart []Account) error {
	return validateEntriesAgainst(entries, nil, chart)
}

// validateEntriesAgainst skips an entry that is deep-equal to one already stored,
// matched by backup key when it has one and by content fingerprint otherwise. Only
// new or changed entries are validated.
func validateEntriesAgainst(entries, previous []Entry, chart []Account) error {
	byKey, fingerprints := indexEntries(previous, hasUnkeyed(entries))
	accounts := chartSet(chart)
	for i, e := range entries {
		if entryUnchanged(e, byKey, fingerprints) {
			continue
		}
		if err := validateEntry(i, e, accounts); err != nil {
			return err
		}
	}
	return nil
}

// reportInvalidEntries counts imported entries that do not meet the rule and
// returns the first few references. Imports still add them: old data must survive.
func reportInvalidEntries(entries, previous []Entry, chart []Account, limit int) (int, []string) {
	byKey, fingerprints := indexEntries(previous, hasUnkeyed(entries))
	accounts := chartSet(chart)
	count := 0
	refs := []string{}
	for i, e := range entries {
		if entryUnchanged(e, byKey, fingerprints) {
			continue
		}
		if validateEntry(i, e, accounts) == nil {
			continue
		}
		count++
		if len(refs) < limit {
			ref := strings.TrimSpace(e.Ref)
			if ref == "" {
				ref = fmt.Sprintf("entry %d", i+1)
			}
			refs = append(refs, ref)
		}
	}
	return count, refs
}

// hasUnkeyed reports whether any incoming entry needs a content match, which is
// the only reason a save builds fingerprints for the stored journal.
func hasUnkeyed(entries []Entry) bool {
	for _, e := range entries {
		if entryKey(e) == "" {
			return true
		}
	}
	return false
}

// indexEntries counts stored fingerprints, not just records them: two identical
// keyless rows are two records, so each stored row may satisfy one incoming row.
func indexEntries(entries []Entry, withFingerprints bool) (map[string]Entry, map[string]int) {
	byKey := make(map[string]Entry, len(entries))
	var fingerprints map[string]int
	if withFingerprints {
		fingerprints = make(map[string]int, len(entries))
	}
	for _, e := range entries {
		if key := entryKey(e); key != "" {
			byKey[key] = e
		}
		if withFingerprints {
			fingerprints[fingerprint(e)]++
		}
	}
	return byKey, fingerprints
}

// entryUnchanged reports whether e is already stored. A keyless match consumes one
// stored occurrence, so two identical stored rows absorb exactly two identical
// incoming rows and removing one of them stays a visible change.
func entryUnchanged(e Entry, byKey map[string]Entry, fingerprints map[string]int) bool {
	if key := entryKey(e); key != "" {
		previous, ok := byKey[key]
		return ok && sameEntry(previous, e)
	}
	fp := fingerprint(e)
	if fingerprints[fp] == 0 {
		return false
	}
	fingerprints[fp]--
	return true
}

func sameEntry(a, b Entry) bool {
	if a.Key != b.Key || a.Date != b.Date || a.Ref != b.Ref || a.Memo != b.Memo ||
		a.Posted != b.Posted || a.Void != b.Void || len(a.Lines) != len(b.Lines) {
		return false
	}
	for i := range a.Lines {
		if a.Lines[i] != b.Lines[i] {
			return false
		}
	}
	return true
}

func chartSet(chart []Account) map[string]bool {
	accounts := make(map[string]bool, len(chart))
	for _, a := range chart {
		id := strings.ToUpper(strings.TrimSpace(a.ID))
		if id != "" {
			accounts[id] = true
		}
	}
	return accounts
}

func validateEntry(index int, e Entry, accounts map[string]bool) error {
	label := entryLabel(index, e.Ref)
	if len(e.Lines) == 0 {
		return entryFailure("entry_too_few_lines", index, e.Ref, "%s: an entry needs at least one line.", label)
	}
	if len(e.Lines) > maxEntryLines {
		return entryFailure("entry_too_many_lines", index, e.Ref, "%s: an entry has %d lines; the limit is %d.", label, len(e.Lines), maxEntryLines)
	}
	date := strings.TrimSpace(e.Date)
	parsed, err := time.Parse("2006-01-02", date)
	if err != nil || parsed.Year() < minEntryYear || parsed.Year() > maxEntryYear {
		return entryFailure("entry_bad_date", index, e.Ref, "%s: date %q is not a real date (YYYY-MM-DD, %d-%d).", label, e.Date, minEntryYear, maxEntryYear)
	}
	var debits, credits int64
	for i, l := range e.Lines {
		account := strings.ToUpper(strings.TrimSpace(l.Account))
		if account == "" || !accounts[account] {
			return entryFailure("entry_unknown_account", index, e.Ref, "%s: line %d uses account %q, which is not in the chart.", label, i+1, l.Account)
		}
		debit, debitOK := amountCents(l.Debit)
		credit, creditOK := amountCents(l.Credit)
		if !debitOK || !creditOK {
			return entryFailure("entry_bad_amount", index, e.Ref, "%s: line %d needs an amount of 0 to %.0f with at most two decimals.", label, i+1, maxEntryAmount)
		}
		hasDebit, hasCredit := debit > 0, credit > 0
		if hasDebit == hasCredit {
			if hasDebit {
				return entryFailure("entry_bad_amount", index, e.Ref, "%s: line %d has both a debit and a credit; enter one side.", label, i+1)
			}
			return entryFailure("entry_bad_amount", index, e.Ref, "%s: line %d has no amount.", label, i+1)
		}
		debits += debit
		credits += credit
	}
	if debits != credits {
		return entryFailure("entry_unbalanced", index, e.Ref, "%s: debits %s and credits %s do not match.", label, centsMoney(debits), centsMoney(credits))
	}
	return nil
}

// validateClosedPeriods refuses a new or changed entry dated in a closed period,
// or before the fiscal year starts, and refuses deleting one. previous is the
// stored journal, so a row that is unchanged is grandfathered. info is the
// company calendar that will be in force after the save.
//
// It mirrors the browser's periodProblem: a date on or before closedThrough is
// in a Closed period, and a date before fiscalYearStart falls outside the
// fiscal periods. A malformed date is left to validateEntry, which names it.
func validateClosedPeriods(entries, previous []Entry, info *CompanyInfo) error {
	if info == nil {
		return nil
	}
	closed := strings.TrimSpace(info.ClosedThrough)
	start := strings.TrimSpace(info.FiscalYearStart)
	if closed == "" && start == "" {
		return nil
	}
	byKey, fingerprints := indexEntries(previous, hasUnkeyed(entries))
	for i, e := range entries {
		if entryUnchanged(e, byKey, fingerprints) {
			continue
		}
		if err := closedPeriodFailure(i, e, start, closed); err != nil {
			return err
		}
	}
	// A removed row is a change to a dated balance too, so deleting one inside
	// the lock is refused exactly like editing it.
	nextByKey, nextFingerprints := indexEntries(entries, hasUnkeyed(previous))
	for i, e := range previous {
		if entryUnchanged(e, nextByKey, nextFingerprints) {
			continue
		}
		if err := closedPeriodFailure(i, e, start, closed); err != nil {
			return err
		}
	}
	return nil
}

func closedPeriodFailure(index int, e Entry, start, closed string) error {
	date := strings.TrimSpace(e.Date)
	sentence, refused := periodSentence(date, start, closed)
	if !refused {
		return nil
	}
	return &EntryError{Code: "period_closed", Index: index, Ref: strings.TrimSpace(e.Ref), Date: date, ClosedThrough: closed,
		Message: entryLabel(index, e.Ref) + ": " + sentence}
}

// datedRow is one stored row with an effective date, wherever it lives: a
// free-JSON record list row, a typed section row, or a journal entry.
type datedRow struct {
	label string
	date  string
	key   string
	raw   string
}

// recordRowID is the identity of a free-JSON record row. An id field wins;
// rows without one (legacy deposits, reconciliations) are matched as a
// multiset by content, like keyless journal entries.
func recordRowID(m map[string]any) string {
	if s, _ := m["id"].(string); strings.TrimSpace(s) != "" {
		return "id:" + strings.ToLower(strings.TrimSpace(s))
	}
	if n, _ := m["number"].(string); strings.TrimSpace(n) != "" {
		if a, _ := m["account"].(string); strings.TrimSpace(a) != "" {
			return "check:" + strings.ToLower(strings.TrimSpace(a)) + "\x00" + strings.TrimSpace(normCheckNumber(n))
		}
	}
	raw, _ := json.Marshal(m)
	return "raw:" + string(raw)
}

// recordRows decodes one stored list into dated rows. A malformed row is
// skipped: validateStoredRecords already refuses a malformed list.
func recordRows(records map[string]json.RawMessage, key string) []datedRow {
	raw, ok := records[key]
	if len(raw) == 0 || !ok {
		return nil
	}
	var rows []map[string]any
	if err := json.Unmarshal(raw, &rows); err != nil {
		return nil
	}
	out := make([]datedRow, 0, len(rows))
	for i, m := range rows {
		date, _ := m["date"].(string)
		id := recordRowID(m)
		rawRow, _ := json.Marshal(m)
		label := fmt.Sprintf("%s row %d", key, i+1)
		if s, _ := m["id"].(string); strings.TrimSpace(s) != "" {
			label = fmt.Sprintf("%s %s", key, strings.TrimSpace(s))
		}
		out = append(out, datedRow{label: label, date: strings.TrimSpace(date), key: id, raw: string(rawRow)})
	}
	return out
}

// datedRecordRows lists every dated row the company stores outside the
// journal: the twelve browser-owned record lists plus the typed sections
// with an effective date. Memorized next dates are templates, not postings,
// so they are not listed. Payroll tax rows carry no date and are not listed.
func datedRecordRows(doc Doc) []datedRow {
	var out []datedRow
	for _, key := range []string{
		"sales.quotes", "sales.orders", "sales.invoices", "sales.receipts",
		"purchase.orders", "purchase.receipts", "purchase.bills", "purchase.payments",
		"bank.deposits", "bank.checks", "bank.reconciliations",
		"inventory.adjustments", "inventory.builds",
	} {
		out = append(out, recordRows(doc.Records, key)...)
	}
	for _, m := range doc.CreditMemos {
		out = append(out, datedRow{label: "creditMemo " + strings.TrimSpace(m.ID), date: strings.TrimSpace(m.Date), key: "creditMemo:" + strings.ToLower(strings.TrimSpace(m.ID)), raw: fmt.Sprintf("%+v", m)})
	}
	for _, m := range doc.VendorCreditMemos {
		out = append(out, datedRow{label: "vendorCreditMemo " + strings.TrimSpace(m.ID), date: strings.TrimSpace(m.Date), key: "vendorCreditMemo:" + strings.ToLower(strings.TrimSpace(m.ID)), raw: fmt.Sprintf("%+v", m)})
	}
	for _, c := range doc.PayChecks {
		out = append(out, datedRow{label: "payCheck " + strings.TrimSpace(c.ID), date: strings.TrimSpace(c.Date), key: "payCheck:" + strings.ToLower(strings.TrimSpace(c.CheckNo)) + "\x00" + c.Date + "\x00" + strings.TrimSpace(c.ID), raw: fmt.Sprintf("%+v", c)})
	}
	for _, a := range doc.FixedAssets {
		out = append(out, datedRow{label: "fixedAsset " + strings.TrimSpace(a.ID), date: strings.TrimSpace(a.DateAcquired), key: "fixedAsset:" + strings.ToLower(strings.TrimSpace(a.ID)), raw: fmt.Sprintf("%+v", a)})
	}
	return out
}

// validateClosedRecords refuses a new or changed dated row outside the journal
// that falls on or before closedThrough (or before fiscalYearStart), through
// the same periodSentence helper as validateClosedPeriods. previous is the
// stored document, so an unchanged row is grandfathered; deleting one inside
// the lock is refused.
func validateClosedRecords(doc, previous Doc) error {
	info := doc.CompanyInfo
	if info == nil {
		return nil
	}
	closed := strings.TrimSpace(info.ClosedThrough)
	start := strings.TrimSpace(info.FiscalYearStart)
	if closed == "" && start == "" {
		return nil
	}
	before := datedRecordRows(previous)
	byKey := map[string]string{}
	byRaw := map[string]int{}
	for _, r := range before {
		if r.key != "" {
			byKey[r.key] = r.raw
		} else if r.raw != "" {
			byRaw[r.raw]++
		}
	}
	fail := func(r datedRow) error {
		_, refused := periodSentence(r.date, start, closed)
		if !refused {
			return nil
		}
		return &EntryError{Code: "period_closed", Date: r.date, ClosedThrough: closed,
			Message: fmt.Sprintf("%s: %s falls in a closed period (closed through %s), so nothing changed.", r.label, periodDay(r.date), periodDay(closed))}
	}
	for _, r := range datedRecordRows(doc) {
		unchanged := false
		if r.key != "" {
			unchanged = byKey[r.key] == r.raw && r.raw != ""
		} else if r.raw != "" && byRaw[r.raw] > 0 {
			byRaw[r.raw]--
			unchanged = true
		}
		if unchanged {
			continue
		}
		if err := fail(r); err != nil {
			return err
		}
	}
	// A removed row is a change too: deleting one inside the lock is refused.
	after := map[string]string{}
	afterRaw := map[string]int{}
	for _, r := range datedRecordRows(doc) {
		if r.key != "" {
			after[r.key] = r.raw
		} else if r.raw != "" {
			afterRaw[r.raw]++
		}
	}
	for _, r := range before {
		still := false
		if r.key != "" {
			still = after[r.key] == r.raw && r.raw != ""
		} else if r.raw != "" && afterRaw[r.raw] > 0 {
			afterRaw[r.raw]--
			still = true
		}
		if still {
			continue
		}
		if err := fail(r); err != nil {
			return err
		}
	}
	return nil
}

// periodSentence is the one calendar rule every dated row meets: a date before
// the fiscal year start or on or before closedThrough is refused. It returns the
// plain sentence, shared by journal entries and every other dated record.
func periodSentence(date, start, closed string) (string, bool) {
	if !validPeriodDate(date) || date == "" {
		return "", false
	}
	if start != "" && date < start {
		note := fmt.Sprintf("The fiscal year starts %s.", periodDay(start))
		if closed != "" {
			note = fmt.Sprintf("The fiscal year starts %s and periods are closed through %s.", periodDay(start), periodDay(closed))
		}
		return fmt.Sprintf("%s falls outside the fiscal periods, so nothing changed. %s", periodDay(date), note), true
	}
	if closed == "" || date > closed {
		return "", false
	}
	sentence := fmt.Sprintf("%s falls on or before the closed-through date %s, so nothing changed.", periodDay(date), periodDay(closed))
	if start != "" {
		if n := periodNumber(start, date); n > 0 {
			sentence = fmt.Sprintf("%s falls in Closed period %d, so nothing changed. Periods are closed through %s.", periodDay(date), n, periodDay(closed))
		}
	}
	return sentence, true
}

// periodDay prints a date the way the browser's fmtDate does: m/d/yy.
func periodDay(s string) string {
	t, err := time.Parse("2006-01-02", s)
	if err != nil {
		return s
	}
	return fmt.Sprintf("%d/%d/%02d", int(t.Month()), t.Day(), t.Year()%100)
}

// periodNumber is the 1-based monthly period holding date, counted from the
// fiscal year start with the browser's clamping when a month is short.
func periodNumber(start, date string) int {
	// ponytail: a company is not expected to span a century here; the browser caps its own list at 1200 months.
	for n := 1; n <= 1200; n++ {
		if date < addMonthsISO(start, n) {
			return n
		}
	}
	return 0
}

// addMonthsISO matches the browser's UTC addMonths: same day, clamped to the
// last day of the target month.
func addMonthsISO(start string, months int) string {
	t, err := time.Parse("2006-01-02", start)
	if err != nil {
		return start
	}
	first := time.Date(t.Year(), t.Month()+time.Month(months), 1, 0, 0, 0, 0, time.UTC)
	lastDay := time.Date(first.Year(), first.Month()+1, 0, 0, 0, 0, 0, time.UTC).Day()
	day := t.Day()
	if day > lastDay {
		day = lastDay
	}
	return time.Date(first.Year(), first.Month(), day, 0, 0, 0, 0, time.UTC).Format("2006-01-02")
}

func entryLabel(index int, ref string) string {
	if ref = strings.TrimSpace(ref); ref != "" {
		return fmt.Sprintf("Entry %d (%s)", index+1, ref)
	}
	return fmt.Sprintf("Entry %d", index+1)
}

func entryFailure(code string, index int, ref, format string, args ...any) error {
	return &EntryError{Code: code, Index: index, Ref: strings.TrimSpace(ref), Message: fmt.Sprintf(format, args...)}
}

// amountCents accepts a finite, non-negative amount that is a whole number of
// cents and converts it to integer cents, avoiding float rounding on the balance
// check. A value that differs from a cent only by float noise, such as 0.1+0.2
// carried as 0.30000000000000004, is rounded once and accepted; a real third
// decimal such as 10.005 is refused.
func amountCents(v float64) (int64, bool) {
	if math.IsNaN(v) || math.IsInf(v, 0) || v < 0 || v > maxEntryAmount {
		return 0, false
	}
	scaled := v * 100
	cents := math.Round(scaled)
	// The tolerance is a few float steps of the scaled value, never a half cent:
	// it absorbs binary residue but cannot turn 10.005 into ten dollars.
	tolerance := 4 * (math.Nextafter(scaled, math.Inf(1)) - scaled)
	if tolerance < 1e-9 {
		tolerance = 1e-9
	}
	if math.Abs(scaled-cents) > tolerance {
		return 0, false
	}
	return int64(cents), true
}

// validateImportAmounts refuses a new or changed imported row whose debit or
// credit is not a whole number of cents, and names the row. A row already stored
// unchanged is grandfathered by the same match the rest of the import uses, so
// moving an existing company's backup between companies is never blocked.
func validateImportAmounts(entries, previous []Entry) error {
	byKey, fingerprints := indexEntries(previous, hasUnkeyed(entries))
	for i, e := range entries {
		if entryUnchanged(e, byKey, fingerprints) {
			continue
		}
		for j, l := range e.Lines {
			if _, ok := amountCents(l.Debit); !ok {
				return entryFailure("entry_bad_amount", i, e.Ref, "%s: line %d debit %s is not a whole number of cents, so nothing was imported.", entryLabel(i, e.Ref), j+1, amountText(l.Debit))
			}
			if _, ok := amountCents(l.Credit); !ok {
				return entryFailure("entry_bad_amount", i, e.Ref, "%s: line %d credit %s is not a whole number of cents, so nothing was imported.", entryLabel(i, e.Ref), j+1, amountText(l.Credit))
			}
		}
	}
	return nil
}

func amountText(v float64) string {
	return strconv.FormatFloat(v, 'f', -1, 64)
}

func centsMoney(cents int64) string {
	return fmt.Sprintf("%d.%02d", cents/100, cents%100)
}
