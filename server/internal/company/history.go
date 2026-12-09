package company

import (
	"context"
	"encoding/json"
	"reflect"
	"sort"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"

	"sage/server/internal/auth"
)

// MaxChangePayload caps one history row's before/after JSON. A larger section is
// replaced by a note saying how big it was, with truncated set.
const MaxChangePayload = 64 << 10

const (
	defaultChangeLimit = 50
	maxChangeLimit     = 200
)

// Change is one append-only company history row. An entry carries the whole
// entry as before/after; any other section carries a compact copy of that
// section. A nil side means the record did not exist on that side.
type Change struct {
	ID        int64           `json:"id"`
	CompanyID string          `json:"companyId,omitempty"`
	UserID    string          `json:"userId"`
	At        time.Time       `json:"at"`
	Action    string          `json:"action"`
	Section   string          `json:"section"`
	Ref       string          `json:"ref,omitempty"`
	Before    json.RawMessage `json:"before,omitempty"`
	After     json.RawMessage `json:"after,omitempty"`
	Truncated bool            `json:"truncated,omitempty"`
}

func capPayload(raw []byte) (json.RawMessage, bool) {
	if raw == nil {
		return nil, false
	}
	if len(raw) > MaxChangePayload {
		note, _ := json.Marshal(map[string]any{"truncated": true, "bytes": len(raw)})
		return note, true
	}
	return json.RawMessage(raw), false
}

func entryRef(e Entry) string {
	if e.Key != "" {
		return e.Key
	}
	if e.Ref != "" {
		return e.Ref
	}
	return e.Date
}

func entryChange(action string, before, after *Entry) Change {
	c := Change{Action: action, Section: "entries"}
	if before != nil {
		c.Ref = entryRef(*before)
		raw, _ := json.Marshal(before)
		c.Before, c.Truncated = capPayload(raw)
	}
	if after != nil {
		c.Ref = entryRef(*after)
		raw, _ := json.Marshal(after)
		var cut bool
		c.After, cut = capPayload(raw)
		c.Truncated = c.Truncated || cut
	}
	return c
}

// diffEntries matches entries by backup key, else by content fingerprint, and
// reports one row per added, changed or removed entry.
func diffEntries(before, after []Entry) []Change {
	buckets := map[string][]Entry{}
	order := make([]string, 0, len(before))
	for _, e := range before {
		k := entryDiffKey(e)
		if _, ok := buckets[k]; !ok {
			order = append(order, k)
		}
		buckets[k] = append(buckets[k], e)
	}
	var out []Change
	for _, e := range after {
		k := entryDiffKey(e)
		bucket := buckets[k]
		matched := -1
		for i := range bucket {
			// Comparing the structs directly keeps an unchanged entry off the
			// JSON path; a records save over a 20k journal used to marshal every
			// entry twice just to prove nothing changed.
			if reflect.DeepEqual(bucket[i], e) {
				matched = i
				break
			}
		}
		if matched >= 0 {
			buckets[k] = append(bucket[:matched], bucket[matched+1:]...)
			continue
		}
		if len(bucket) > 0 {
			old := bucket[0]
			buckets[k] = bucket[1:]
			out = append(out, entryChange("update", &old, &e))
			continue
		}
		out = append(out, entryChange("create", nil, &e))
	}
	for _, k := range order {
		for _, old := range buckets[k] {
			out = append(out, entryChange("delete", &old, nil))
		}
	}
	return out
}

// entryDiffKey is a backup key when the entry has one, otherwise its content
// fingerprint, so a browser-made entry is still recognised across saves.
func entryDiffKey(e Entry) string {
	if key := entryKey(e); key != "" {
		return key
	}
	return fingerprint(e)
}

// diffDocs compares every section of two company documents and returns one row
// per changed section plus one per changed entry.
func diffDocs(action string, before, after Doc) []Change {
	out := diffEntries(before.Entries, after.Entries)
	sections := []struct {
		name          string
		before, after any
	}{
		{"company", before.Company, after.Company},
		{"companyInfo", before.CompanyInfo, after.CompanyInfo},
		{"accounts", before.Accounts, after.Accounts},
		{"customers", before.Customers, after.Customers},
		{"vendors", before.Vendors, after.Vendors},
		{"employees", before.Employees, after.Employees},
		{"items", before.Items, after.Items},
		{"salesTaxes", before.SalesTaxes, after.SalesTaxes},
		{"taxAgencies", before.TaxAgencies, after.TaxAgencies},
		{"creditMemos", before.CreditMemos, after.CreditMemos},
		{"vendorCreditMemos", before.VendorCreditMemos, after.VendorCreditMemos},
		{"balances", before.Balances, after.Balances},
		{"defaults", before.Defaults, after.Defaults},
		{"memorized", before.Memorized, after.Memorized},
		{"fixedAssets", before.FixedAssets, after.FixedAssets},
		{"payrollTaxes", before.PayrollTaxes, after.PayrollTaxes},
		{"payChecks", before.PayChecks, after.PayChecks},
	}
	for _, s := range sections {
		braw, _ := json.Marshal(s.before)
		araw, _ := json.Marshal(s.after)
		if sameJSON(braw, araw) {
			continue
		}
		beforeJSON, cut1 := capPayload(braw)
		afterJSON, cut2 := capPayload(araw)
		out = append(out, Change{Action: action, Section: s.name, Before: beforeJSON, After: afterJSON, Truncated: cut1 || cut2})
	}
	keys := map[string]bool{}
	for k := range before.Records {
		keys[k] = true
	}
	for k := range after.Records {
		keys[k] = true
	}
	names := make([]string, 0, len(keys))
	for k := range keys {
		names = append(names, k)
	}
	sort.Strings(names)
	for _, k := range names {
		braw, _ := json.Marshal(before.Records[k])
		araw, _ := json.Marshal(after.Records[k])
		if sameJSON(braw, araw) {
			continue
		}
		beforeJSON, cut1 := capPayload(braw)
		afterJSON, cut2 := capPayload(araw)
		out = append(out, Change{Action: action, Section: "records:" + k, Ref: k, Before: beforeJSON, After: afterJSON, Truncated: cut1 || cut2})
	}
	return out
}

// sameJSON compares two JSON values regardless of key order or spacing, so a
// re-serialised section that did not really change writes no history row.
func sameJSON(a, b []byte) bool {
	var av, bv any
	if json.Unmarshal(a, &av) != nil || json.Unmarshal(b, &bv) != nil {
		return string(a) == string(b)
	}
	return reflect.DeepEqual(av, bv)
}

// writeChanges appends rows inside the caller's transaction, so a failed company
// write never leaves history behind.
func writeChanges(ctx context.Context, tx pgx.Tx, companyID, userID, action string, changes []Change) error {
	for _, c := range changes {
		rowAction := c.Action
		if rowAction == "" {
			rowAction = action
		}
		var before, after any
		if len(c.Before) > 0 {
			before = []byte(c.Before)
		}
		if len(c.After) > 0 {
			after = []byte(c.After)
		}
		if _, err := tx.Exec(ctx,
			`INSERT INTO company_changes (company_id, user_id, action, section, entry_key, before, after, truncated)
			 VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
			companyID, userID, rowAction, c.Section, c.Ref, before, after, c.Truncated); err != nil {
			return err
		}
	}
	return nil
}

// ListChanges returns a company's history newest first. The company must be in one
// of the caller's workspaces and not deleted, exactly like Get; the cursor is the
// last id seen.
func (s *PG) ListChanges(ctx context.Context, a Access, id string, limit int, before int64) ([]Change, error) {
	if limit <= 0 {
		limit = defaultChangeLimit
	}
	if limit > maxChangeLimit {
		limit = maxChangeLimit
	}
	var live bool
	if err := s.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM companies WHERE id = $1 AND tenant_id = ANY($2) AND deleted_at IS NULL)`, id, a.TenantIDs()).Scan(&live); err != nil {
		return nil, err
	}
	if !live {
		return nil, auth.ErrNotFound
	}
	q := `SELECT id, company_id, user_id, at, action, section, entry_key, before, after, truncated
		FROM company_changes WHERE company_id = $1`
	args := []any{id}
	if before > 0 {
		q += ` AND id < $2`
		args = append(args, before)
	}
	q += ` ORDER BY id DESC LIMIT ` + strconv.Itoa(limit)
	rows, err := s.pool.Query(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Change{}
	for rows.Next() {
		var c Change
		var beforeRaw, afterRaw []byte
		if err := rows.Scan(&c.ID, &c.CompanyID, &c.UserID, &c.At, &c.Action, &c.Section, &c.Ref, &beforeRaw, &afterRaw, &c.Truncated); err != nil {
			return nil, err
		}
		c.Before, _ = capPayload(beforeRaw)
		c.After, _ = capPayload(afterRaw)
		out = append(out, c)
	}
	return out, rows.Err()
}
