// Package company stores one accounting company per database row, owned by one
// signed-in user. The document is JSON so the browser and server share one shape.
package company

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"sage/server/internal/auth"
)

const MaxDocument = 32 << 20

type Line struct {
	Account string  `json:"account"`
	Desc    string  `json:"desc"`
	Debit   float64 `json:"debit"`
	Credit  float64 `json:"credit"`
}

type Entry struct {
	Key    string `json:"key,omitempty"`
	Date   string `json:"date"`
	Ref    string `json:"ref"`
	Memo   string `json:"memo"`
	Posted bool   `json:"posted"`
	Lines  []Line `json:"lines"`
}

type Account struct {
	ID       string   `json:"id"`
	Desc     string   `json:"desc"`
	Type     string   `json:"type,omitempty"`
	TypeCode string   `json:"typeCode,omitempty"`
	Balance  *float64 `json:"balance,omitempty"`
}

type Party struct {
	ID      string  `json:"id"`
	Name    string  `json:"name"`
	Phone   string  `json:"phone,omitempty"`
	Balance float64 `json:"balance"`
}

type Employee struct {
	ID        string  `json:"id"`
	Name      string  `json:"name"`
	PayMethod string  `json:"payMethod,omitempty"`
	Frequency string  `json:"frequency,omitempty"`
	Rate      float64 `json:"rate,omitempty"`
	Phone     string  `json:"phone,omitempty"`
}

type Item struct {
	ID       string  `json:"id"`
	Desc     string  `json:"desc"`
	Cls      string  `json:"cls,omitempty"`
	Price    float64 `json:"price,omitempty"`
	Cost     float64 `json:"cost,omitempty"`
	OnHand   float64 `json:"onHand,omitempty"`
	Reorder  float64 `json:"reorder,omitempty"`
	Inactive bool    `json:"inactive,omitempty"`
}

type Doc struct {
	Company   string     `json:"company"`
	Accounts  []Account  `json:"accounts"`
	Customers []Party    `json:"customers"`
	Vendors   []Party    `json:"vendors"`
	Employees []Employee `json:"employees"`
	Items     []Item     `json:"items"`
	Entries   []Entry    `json:"entries"`
	Balances  string     `json:"balances,omitempty"`
}

type Summary struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	UpdatedAt time.Time `json:"updatedAt"`
	Accounts  int       `json:"accounts"`
	Entries   int       `json:"entries"`
}

type MergeStats struct {
	AddedAccounts  int `json:"addedAccounts"`
	AddedCustomers int `json:"addedCustomers"`
	AddedVendors   int `json:"addedVendors"`
	AddedEmployees int `json:"addedEmployees"`
	AddedItems     int `json:"addedItems"`
	AddedEntries   int `json:"addedEntries"`
	SkippedEntries int `json:"skippedEntries"`
}

type PG struct{ pool *pgxpool.Pool }

func New(pool *pgxpool.Pool) *PG { return &PG{pool: pool} }

func newID() (string, error) {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(b[:]), nil
}

func validate(doc Doc) error {
	if strings.TrimSpace(doc.Company) == "" || len(doc.Company) > 200 {
		return errors.New("company name is required")
	}
	if len(doc.Accounts) > 10000 || len(doc.Customers) > 100000 || len(doc.Vendors) > 100000 ||
		len(doc.Employees) > 100000 || len(doc.Items) > 100000 || len(doc.Entries) > 500000 {
		return errors.New("company has too many records")
	}
	raw, err := json.Marshal(doc)
	if err != nil {
		return errors.New("company data is not valid JSON")
	}
	if len(raw) > MaxDocument {
		return errors.New("company data is too large")
	}
	return nil
}

func (s *PG) Create(ctx context.Context, owner string, doc Doc) (Summary, error) {
	if err := validate(doc); err != nil {
		return Summary{}, err
	}
	id, err := newID()
	if err != nil {
		return Summary{}, err
	}
	raw, _ := json.Marshal(doc)
	var updated time.Time
	if err := s.pool.QueryRow(ctx, `INSERT INTO companies (id, owner_user_id, name, data) VALUES ($1,$2,$3,$4) RETURNING updated_at`, id, owner, doc.Company, raw).Scan(&updated); err != nil {
		return Summary{}, err
	}
	return Summary{ID: id, Name: doc.Company, UpdatedAt: updated, Accounts: len(doc.Accounts), Entries: len(doc.Entries)}, nil
}

func (s *PG) List(ctx context.Context, owner string) ([]Summary, error) {
	rows, err := s.pool.Query(ctx, `SELECT id, name, updated_at,
		COALESCE(jsonb_array_length(data->'accounts'), 0),
		COALESCE(jsonb_array_length(data->'entries'), 0)
		FROM companies WHERE owner_user_id = $1 ORDER BY updated_at DESC`, owner)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Summary{}
	for rows.Next() {
		var v Summary
		if err := rows.Scan(&v.ID, &v.Name, &v.UpdatedAt, &v.Accounts, &v.Entries); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

func (s *PG) Get(ctx context.Context, owner, id string) (Doc, error) {
	var raw []byte
	err := s.pool.QueryRow(ctx, `SELECT data FROM companies WHERE id = $1 AND owner_user_id = $2`, id, owner).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return Doc{}, auth.ErrNotFound
	}
	if err != nil {
		return Doc{}, err
	}
	var doc Doc
	if err := json.Unmarshal(raw, &doc); err != nil {
		return Doc{}, err
	}
	return doc, nil
}

func (s *PG) Merge(ctx context.Context, owner, id string, incoming Doc) (Doc, MergeStats, error) {
	if err := validate(incoming); err != nil {
		return Doc{}, MergeStats{}, err
	}
	var merged Doc
	var stats MergeStats
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var raw []byte
		if err := tx.QueryRow(ctx, `SELECT data FROM companies WHERE id = $1 AND owner_user_id = $2 FOR UPDATE`, id, owner).Scan(&raw); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return auth.ErrNotFound
			}
			return err
		}
		if err := json.Unmarshal(raw, &merged); err != nil {
			return err
		}
		stats = merge(&merged, incoming)
		if err := validate(merged); err != nil {
			return err
		}
		updated, _ := json.Marshal(merged)
		_, err := tx.Exec(ctx, `UPDATE companies SET data = $2, updated_at = now() WHERE id = $1`, id, updated)
		return err
	})
	if err != nil {
		return Doc{}, MergeStats{}, err
	}
	return merged, stats, nil
}

// merge adds only records the company does not already have. Existing records win;
// an imported entry is identified by its backup GUID, with a content fingerprint
// for entries created in the browser.
func merge(existing *Doc, incoming Doc) MergeStats {
	var st MergeStats
	accountIDs := map[string]bool{}
	for _, a := range existing.Accounts {
		accountIDs[strings.ToUpper(strings.TrimSpace(a.ID))] = true
	}
	for _, a := range incoming.Accounts {
		key := strings.ToUpper(strings.TrimSpace(a.ID))
		if key == "" || accountIDs[key] {
			continue
		}
		accountIDs[key] = true
		existing.Accounts = append(existing.Accounts, a)
		st.AddedAccounts++
	}
	customerIDs := map[string]bool{}
	customerNames := map[string]bool{}
	for _, p := range existing.Customers {
		customerIDs[strings.ToUpper(strings.TrimSpace(p.ID))] = true
		customerNames[strings.ToUpper(strings.TrimSpace(p.Name))] = true
	}
	for _, p := range incoming.Customers {
		id, name := strings.ToUpper(strings.TrimSpace(p.ID)), strings.ToUpper(strings.TrimSpace(p.Name))
		if id == "" && name == "" || customerIDs[id] || name != "" && customerNames[name] {
			continue
		}
		customerIDs[id] = true
		customerNames[name] = true
		existing.Customers = append(existing.Customers, p)
		st.AddedCustomers++
	}
	vendorIDs := map[string]bool{}
	vendorNames := map[string]bool{}
	for _, p := range existing.Vendors {
		vendorIDs[strings.ToUpper(strings.TrimSpace(p.ID))] = true
		vendorNames[strings.ToUpper(strings.TrimSpace(p.Name))] = true
	}
	for _, p := range incoming.Vendors {
		id, name := strings.ToUpper(strings.TrimSpace(p.ID)), strings.ToUpper(strings.TrimSpace(p.Name))
		if id == "" && name == "" || vendorIDs[id] || name != "" && vendorNames[name] {
			continue
		}
		vendorIDs[id] = true
		vendorNames[name] = true
		existing.Vendors = append(existing.Vendors, p)
		st.AddedVendors++
	}
	employeeIDs := map[string]bool{}
	for _, e := range existing.Employees {
		employeeIDs[strings.ToUpper(strings.TrimSpace(e.ID))] = true
	}
	for _, e := range incoming.Employees {
		id := strings.ToUpper(strings.TrimSpace(e.ID))
		if id == "" || employeeIDs[id] {
			continue
		}
		employeeIDs[id] = true
		existing.Employees = append(existing.Employees, e)
		st.AddedEmployees++
	}
	itemIDs := map[string]bool{}
	for _, i := range existing.Items {
		itemIDs[strings.ToUpper(strings.TrimSpace(i.ID))] = true
	}
	for _, i := range incoming.Items {
		id := strings.ToUpper(strings.TrimSpace(i.ID))
		if id == "" || itemIDs[id] {
			continue
		}
		itemIDs[id] = true
		existing.Items = append(existing.Items, i)
		st.AddedItems++
	}
	seen := map[string]bool{}
	for _, e := range existing.Entries {
		if key := entryKey(e); key != "" {
			seen[key] = true
		}
		seen[fingerprint(e)] = true
	}
	for _, e := range incoming.Entries {
		key := entryKey(e)
		fp := fingerprint(e)
		if key != "" && seen[key] || seen[fp] {
			st.SkippedEntries++
			continue
		}
		if key != "" {
			seen[key] = true
		}
		seen[fp] = true
		existing.Entries = append(existing.Entries, e)
		st.AddedEntries++
	}
	return st
}

func entryKey(e Entry) string {
	key := strings.TrimSpace(e.Key)
	if key == "" {
		return ""
	}
	return "k:" + key
}

func fingerprint(e Entry) string {
	lines := make([]string, 0, len(e.Lines))
	for _, l := range e.Lines {
		lines = append(lines, strings.ToUpper(strings.TrimSpace(l.Account))+"|"+
			strconv.FormatFloat(l.Debit, 'f', 2, 64)+"|"+
			strconv.FormatFloat(l.Credit, 'f', 2, 64))
	}
	sort.Strings(lines)
	return "f:" + e.Date + "|" + e.Ref + "|" + e.Memo + "|" + strings.Join(lines, ";")
}
