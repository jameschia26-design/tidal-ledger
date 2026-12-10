// Package company stores one accounting company per database row. A company
// belongs to a workspace (tenant); every active member can work on it and only an
// admin can delete or restore it. The document is JSON so the browser and server
// share one shape.
package company

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"sage/server/internal/auth"
)

const MaxDocument = 32 << 20

// Access is one caller's standing for the current request: their user id and
// every active tenant membership (tenant id -> role). It is rebuilt per request
// from storage, so a removed or deactivated member loses access on the next call.
type Access struct {
	UserID  string
	Tenants map[string]string
}

// TenantIDs returns the caller's active tenants in a stable order.
func (a Access) TenantIDs() []string {
	ids := make([]string, 0, len(a.Tenants))
	for id := range a.Tenants {
		if id != "" {
			ids = append(ids, id)
		}
	}
	sort.Strings(ids)
	return ids
}

// AdminTenantIDs returns only the tenants where the caller is an admin.
func (a Access) AdminTenantIDs() []string {
	ids := make([]string, 0, len(a.Tenants))
	for id, role := range a.Tenants {
		if id != "" && role == auth.RoleAdmin {
			ids = append(ids, id)
		}
	}
	sort.Strings(ids)
	return ids
}

// CanWork reports an active membership of the tenant, admin or member.
func (a Access) CanWork(tenant string) bool {
	_, ok := a.Tenants[tenant]
	return ok && tenant != ""
}

// IsAdmin reports an active admin membership of the tenant.
func (a Access) IsAdmin(tenant string) bool {
	return a.CanWork(tenant) && a.Tenants[tenant] == auth.RoleAdmin
}

// ResolveTenant picks the workspace for a new company. An explicit tenant must be
// one of the caller's active tenants. An omitted one falls back to the caller's
// only active tenant, else their first admin tenant.
func (a Access) ResolveTenant(requested string) (string, error) {
	if requested != "" {
		if !a.CanWork(requested) {
			return "", ErrBadTenant
		}
		return requested, nil
	}
	ids := a.TenantIDs()
	if len(ids) == 1 {
		return ids[0], nil
	}
	for _, id := range ids {
		if a.IsAdmin(id) {
			return id, nil
		}
	}
	return "", ErrBadTenant
}

// ErrBadTenant means the caller asked to create a company in a workspace they
// are not an active member of.
var ErrBadTenant = errors.New("not a member of that workspace")

// ErrForbiddenRole means the caller is an active member of the company's
// workspace but not an admin, so delete and restore are refused.
var ErrForbiddenRole = errors.New("workspace admin required")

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
	Void   bool   `json:"void,omitempty"`
	Lines  []Line `json:"lines"`
}

type Account struct {
	ID       string   `json:"id"`
	Desc     string   `json:"desc"`
	Type     string   `json:"type,omitempty"`
	TypeCode string   `json:"typeCode,omitempty"`
	Inactive bool     `json:"inactive,omitempty"`
	Balance  *float64 `json:"balance,omitempty"`
}

type Party struct {
	ID      string  `json:"id"`
	Name    string  `json:"name"`
	Phone   string  `json:"phone,omitempty"`
	Balance float64 `json:"balance"`
	// Details is every value the Maintain Customers/Vendors windows store, keyed
	// by the field on screen. Missing means a blank form.
	Details map[string]string `json:"details,omitempty"`
	Flags   map[string]bool   `json:"flags,omitempty"`
	// CreditLimitCents is a whole number of cents; nil means no limit was set.
	CreditLimitCents *int64 `json:"creditLimitCents,omitempty"`
}

type Employee struct {
	ID          string  `json:"id"`
	Name        string  `json:"name"`
	PayMethod   string  `json:"payMethod,omitempty"`
	Frequency   string  `json:"frequency,omitempty"`
	Rate        float64 `json:"rate,omitempty"`
	Phone       string  `json:"phone,omitempty"`
	Kind        string  `json:"kind,omitempty"`
	Commission  float64 `json:"commission,omitempty"`
	Inactive    bool    `json:"inactive,omitempty"`
	Address     string  `json:"address,omitempty"`
	TaxStatus   string  `json:"taxStatus,omitempty"`
	Allowances  float64 `json:"allowances,omitempty"`
	DOB         string  `json:"dob,omitempty"`
	Citizenship string  `json:"citizenship,omitempty"`
	Race        string  `json:"race,omitempty"`
	Religion    string  `json:"religion,omitempty"`
	PRFullCPF   bool    `json:"prFullCpf,omitempty"`
	SHGOverride string  `json:"shgOverride,omitempty"`
}

// ItemComponent is one line of an assembly's bill of materials: the component
// item id and how many of it one assembly unit needs.
type ItemComponent struct {
	Item string  `json:"item"`
	Qty  float64 `json:"qty"`
}

type Item struct {
	ID         string          `json:"id"`
	Desc       string          `json:"desc"`
	Cls        string          `json:"cls,omitempty"`
	Price      float64         `json:"price,omitempty"`
	Cost       float64         `json:"cost,omitempty"`
	OnHand     float64         `json:"onHand,omitempty"`
	Reorder    float64         `json:"reorder,omitempty"`
	Inactive   bool            `json:"inactive,omitempty"`
	Components []ItemComponent `json:"components,omitempty"`
}

// TaxAgency is one taxing authority inside a sales tax: its own rate and the
// payable account the collected tax is credited to.
type TaxAgency struct {
	ID       string  `json:"id"`
	Name     string  `json:"name"`
	Rate     float64 `json:"rate"`
	Vendor   string  `json:"vendor,omitempty"`
	Account  string  `json:"account"`
	Inactive bool    `json:"inactive,omitempty"`
}

// SalesTax is a rate made up of one or more agencies, referenced by id.
type SalesTax struct {
	ID       string   `json:"id"`
	Name     string   `json:"name"`
	Rate     float64  `json:"rate"`
	Freight  bool     `json:"freight,omitempty"`
	Agencies []string `json:"agencies"`
	Inactive bool     `json:"inactive,omitempty"`
}

// CompanyInfo is what Maintain > Company Information edits. It rides inside the
// company document, so one write keeps the name and the details together.
type CompanyInfo struct {
	Name           string `json:"name,omitempty"`
	Address        string `json:"address,omitempty"`
	City           string `json:"city,omitempty"`
	ST             string `json:"st,omitempty"`
	Zip            string `json:"zip,omitempty"`
	Country        string `json:"country,omitempty"`
	Phone          string `json:"phone,omitempty"`
	Fax            string `json:"fax,omitempty"`
	Website        string `json:"website,omitempty"`
	Email          string `json:"email,omitempty"`
	FedID          string `json:"fedId,omitempty"`
	StateID        string `json:"stateId,omitempty"`
	StateUnempID   string `json:"stateUnempId,omitempty"`
	FormOfBusiness string `json:"formOfBusiness,omitempty"`
	// FiscalYearStart and ClosedThrough are the company's own accounting calendar.
	// Empty means it has not been set up yet, so nothing is treated as closed.
	FiscalYearStart string `json:"fiscalYearStart,omitempty"`
	ClosedThrough   string `json:"closedThrough,omitempty"`
}

// CompanyPeriods is the fiscal setup a records save carries. A nil section is
// left as stored, like every other records section.
type CompanyPeriods struct {
	FiscalYearStart string `json:"fiscalYearStart,omitempty"`
	ClosedThrough   string `json:"closedThrough,omitempty"`
}

type DocLine struct {
	Item  string  `json:"item"`
	Qty   float64 `json:"qty"`
	Price float64 `json:"price"`
}

// CreditMemo is a customer return credited against receivables. Lines ride in
// the document like every other saved record; application stays on the invoice.
type CreditMemo struct {
	ID        string    `json:"id"`
	Customer  string    `json:"customer"`
	Date      string    `json:"date"`
	CreditNo  string    `json:"creditNo"`
	Reason    string    `json:"reason,omitempty"`
	Lines     []DocLine `json:"lines"`
	Tax       float64   `json:"tax"`
	TaxCode   string    `json:"taxCode,omitempty"`
	AppliedTo string    `json:"appliedTo,omitempty"`
}

// VendorCreditMemo is the payable-side mirror: a vendor return that reduces A/P.
type VendorCreditMemo struct {
	ID        string    `json:"id"`
	Vendor    string    `json:"vendor"`
	Date      string    `json:"date"`
	CreditNo  string    `json:"creditNo"`
	Reason    string    `json:"reason,omitempty"`
	Lines     []DocLine `json:"lines"`
	AppliedTo string    `json:"appliedTo,omitempty"`
}

// Memorized is a saved form template. Body is the browser's form JSON, kept
// opaque so the server never holds a second copy of the document shape.
type Memorized struct {
	ID        string          `json:"id"`
	Name      string          `json:"name"`
	Kind      string          `json:"kind"`
	Frequency string          `json:"frequency"`
	NextDate  string          `json:"nextDate"`
	LastRun   string          `json:"lastRun,omitempty"`
	Body      json.RawMessage `json:"body"`
}

// FixedAsset is a company asset with its own accumulated depreciation, so the
// register can be rebuilt without re-deriving it from journal descriptions.
type FixedAsset struct {
	ID              string  `json:"id"`
	AssetKey        string  `json:"assetKey,omitempty"` // stable identity: journal keys use it, never the ID
	Description     string  `json:"description"`
	Cls             string  `json:"cls,omitempty"`
	DateAcquired    string  `json:"dateAcquired"`
	Cost            float64 `json:"cost"`
	Salvage         float64 `json:"salvage"`
	LifeMonths      float64 `json:"lifeMonths"`
	Method          string  `json:"method"`
	AssetAccount    string  `json:"assetAccount"`
	AccumDepAccount string  `json:"accumDepAccount"`
	ExpenseAccount  string  `json:"expenseAccount"`
	Accumulated     float64 `json:"accumulated"`
	// Months whose journal history is shared with another row with the same ID; never posted for this row.
	HeldMonths []string `json:"heldMonths,omitempty"`
	Inactive   bool     `json:"inactive,omitempty"`
}

// PayrollTax is one editable payroll deduction or levy row. CPF and SHG use the
// effective-dated statutory tables; percent and SDL rows use Rate/WageLimit.
type PayrollTax struct {
	ID               string  `json:"id"`
	Name             string  `json:"name"`
	Kind             string  `json:"kind"`
	Rate             float64 `json:"rate"`
	WageLimit        float64 `json:"wageLimit"`
	MinAmount        float64 `json:"minAmount"`
	MaxAmount        float64 `json:"maxAmount"`
	PaidBy           string  `json:"paidBy"`
	LiabilityAccount string  `json:"liabilityAccount"`
	ExpenseAccount   string  `json:"expenseAccount,omitempty"`
	Inactive         bool    `json:"inactive,omitempty"`
}

// PayCheckTax is one tax line on a recorded pay check, kept so the register
// can rebuild the check and Payroll Setup knows which taxes were used.
type PayCheckTax struct {
	ID        string  `json:"id"`
	Name      string  `json:"name"`
	Employee  float64 `json:"employee"`
	Employer  float64 `json:"employer"`
	Liability string  `json:"liability"`
	Expense   string  `json:"expense,omitempty"`
}

// PayCheck is a recorded payroll check. It lives in the company document so the
// register and the next check number survive leaving the Payroll screen.
type PayCheck struct {
	CheckNo       string        `json:"checkNo,omitempty"`
	Date          string        `json:"date"`
	ID            string        `json:"id"`
	Name          string        `json:"name"`
	Gross         float64       `json:"gross"`
	Net           float64       `json:"net"`
	Cash          string        `json:"cash"`
	Void          bool          `json:"void,omitempty"`
	PayEnd        string        `json:"payEnd,omitempty"`
	Deductions    float64       `json:"deductions,omitempty"`
	Taxes         []PayCheckTax `json:"taxes,omitempty"`
	EmployerTaxes float64       `json:"employerTaxes,omitempty"`
}

type Doc struct {
	// Rev counts records saves. The browser sends the revision it loaded; a save
	// from an older revision is refused instead of overwriting another tab's work.
	Rev               int64              `json:"rev,omitempty"`
	Company           string             `json:"company"`
	CompanyInfo       *CompanyInfo       `json:"companyInfo,omitempty"`
	Accounts          []Account          `json:"accounts"`
	Customers         []Party            `json:"customers"`
	Vendors           []Party            `json:"vendors"`
	Employees         []Employee         `json:"employees"`
	Items             []Item             `json:"items"`
	SalesTaxes        []SalesTax         `json:"salesTaxes,omitempty"`
	TaxAgencies       []TaxAgency        `json:"taxAgencies,omitempty"`
	CreditMemos       []CreditMemo       `json:"creditMemos,omitempty"`
	VendorCreditMemos []VendorCreditMemo `json:"vendorCreditMemos,omitempty"`
	Entries           []Entry            `json:"entries"`
	Balances          string             `json:"balances,omitempty"`
	Defaults          json.RawMessage    `json:"defaults,omitempty"`
	Memorized         []Memorized        `json:"memorized,omitempty"`
	FixedAssets       []FixedAsset       `json:"fixedAssets,omitempty"`
	PayrollTaxes      []PayrollTax       `json:"payrollTaxes,omitempty"`
	PayChecks         []PayCheck         `json:"payChecks,omitempty"`
	// Records holds the sales and purchase documents (quotes, orders, invoices,
	// receipts, bills, payments), each a JSON array the browser owns. Applied
	// credits live on the invoice or bill, so they only restore from here.
	Records map[string]json.RawMessage `json:"records,omitempty"`
}

// RecordKeys are the only document lists a company may carry in Records.
var RecordKeys = map[string]bool{
	"sales.quotes": true, "sales.orders": true, "sales.invoices": true, "sales.receipts": true,
	"purchase.orders": true, "purchase.receipts": true, "purchase.bills": true, "purchase.payments": true,
	"inventory.adjustments": true, "inventory.builds": true, "inventory.serials": true,
	"bank.deposits": true, "bank.checks": true, "bank.reconciliations": true,
}

const maxRecordList = 100000

func validateRecords(records map[string]json.RawMessage) error {
	return validateRecordLists(records, true)
}

// validateStoredRecords checks a company already on disk. Check numbers are not
// re-checked: a company stored before the rule keeps its rows, so an unrelated
// save can still be written back.
func validateStoredRecords(records map[string]json.RawMessage) error {
	return validateRecordLists(records, false)
}

func validateRecordLists(records map[string]json.RawMessage, incoming bool) error {
	for key, raw := range records {
		if !RecordKeys[key] {
			return errors.New("unknown record list " + key)
		}
		var items []json.RawMessage
		if err := json.Unmarshal(raw, &items); err != nil {
			return errors.New("record list " + key + " is not an array")
		}
		if len(items) > maxRecordList {
			return errors.New("record list " + key + " is too long")
		}
		for _, it := range items {
			if t := strings.TrimSpace(string(it)); len(t) == 0 || t[0] != '{' {
				return errors.New("record list " + key + " holds a non-object")
			}
		}
	}
	if raw, ok := records["bank.deposits"]; ok {
		if err := validateDeposits(raw); err != nil {
			return err
		}
	}
	if incoming {
		if raw, ok := records["bank.checks"]; ok {
			return validateChecks(raw)
		}
	}
	return nil
}

// A written check number is unique per account. A check is never deleted, only
// voided, and a void is a reversal, so a voided check still occupies its number:
// a number once used on an account is never reusable.
func validateChecks(raw json.RawMessage) error {
	var checks []struct {
		Account string `json:"account"`
		Number  string `json:"number"`
	}
	if err := json.Unmarshal(raw, &checks); err != nil {
		return errors.New("record list bank.checks is not valid")
	}
	seen := map[string]bool{}
	for _, c := range checks {
		account := strings.TrimSpace(c.Account)
		number := normCheckNumber(c.Number)
		if account == "" || number == "" {
			continue
		}
		key := account + "\x00" + number
		if seen[key] {
			return fmt.Errorf("duplicate check number %s for account %s; a voided check keeps its number, so a number once used is not reusable", strings.TrimSpace(c.Number), account)
		}
		seen[key] = true
	}
	return nil
}

// normCheckNumber matches the browser: leading zeros are ignored so 0103 and 103
// name the same check.
func normCheckNumber(s string) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return ""
	}
	if strings.Trim(s, "0123456789") != "" {
		return s
	}
	if t := strings.TrimLeft(s, "0"); t != "" {
		return t
	}
	return "0"
}

func depositCents(v float64) int64 { return int64(math.Round(v * 100)) }

// A receipt can sit on one deposit ticket only: two tickets covering it would
// count the same money twice. A ticket's total must be the exact cents of the
// receipts it lists. A receipt the company no longer holds is not refused here,
// so a stored ticket with a stale id still loads and can be seen.
func validateDeposits(raw json.RawMessage) error {
	type line struct {
		Receipt string   `json:"receipt"`
		Amount  *float64 `json:"amount"`
	}
	var deposits []struct {
		ID       string   `json:"id"`
		Receipts []string `json:"receipts"`
		Total    *float64 `json:"total"`
		Lines    []line   `json:"lines"`
	}
	if err := json.Unmarshal(raw, &deposits); err != nil {
		return errors.New("record list bank.deposits is not valid")
	}
	on := map[string]string{}
	for _, d := range deposits {
		seen := map[string]bool{}
		for _, id := range d.Receipts {
			id = strings.TrimSpace(id)
			if id == "" {
				return errors.New("a deposit ticket has an empty receipt id")
			}
			if seen[id] {
				return errors.New("deposit " + d.ID + " lists receipt " + id + " twice")
			}
			seen[id] = true
			if other, ok := on[id]; ok {
				return errors.New("receipt " + id + " is already on deposit " + other)
			}
			on[id] = d.ID
		}
		if d.Lines == nil {
			continue
		}
		var sum int64
		covered := map[string]bool{}
		for _, l := range d.Lines {
			if l.Amount == nil {
				return errors.New("deposit " + d.ID + " has a line without an amount")
			}
			covered[strings.TrimSpace(l.Receipt)] = true
			sum += depositCents(*l.Amount)
		}
		if d.Total == nil {
			return errors.New("deposit " + d.ID + " has no total")
		}
		if depositCents(*d.Total) != sum {
			return errors.New("deposit " + d.ID + " total does not equal the receipts it covers")
		}
		for _, id := range d.Receipts {
			if !covered[strings.TrimSpace(id)] {
				return errors.New("deposit " + d.ID + " has no amount for receipt " + id)
			}
		}
	}
	return nil
}

// EntryPatch changes only the named journal entries. A browser sends it instead
// of a whole list when every entry it touched has a stable key, so a one-line
// edit never uploads the company's journal. Upserts replace by key or append;
// unknown delete keys are ignored. It and Entries are mutually exclusive.
type EntryPatch struct {
	Upsert []Entry  `json:"upsert"`
	Delete []string `json:"delete"`
}

// Records is what the browser autosaves after every edit. A nil section is left
// as stored, so a client that does not know a section can never wipe it.
type RecordsDoc struct {
	// Rev is the revision the browser loaded. PUT /records requires it; nil is
	// refused at the handler so an older browser cannot overwrite a newer save.
	Rev               *int64                     `json:"rev"`
	Accounts          *[]Account                 `json:"accounts"`
	Employees         *[]Employee                `json:"employees"`
	SalesTaxes        *[]SalesTax                `json:"salesTaxes"`
	TaxAgencies       *[]TaxAgency               `json:"taxAgencies"`
	CreditMemos       *[]CreditMemo              `json:"creditMemos"`
	VendorCreditMemos *[]VendorCreditMemo        `json:"vendorCreditMemos"`
	Entries           *[]Entry                   `json:"entries"`
	EntryPatch        *EntryPatch                `json:"entryPatch"`
	Records           map[string]json.RawMessage `json:"records"`
	Defaults          *json.RawMessage           `json:"defaults"`
	Memorized         *[]Memorized               `json:"memorized"`
	FixedAssets       *[]FixedAsset              `json:"fixedAssets"`
	PayrollTaxes      *[]PayrollTax              `json:"payrollTaxes"`
	PayChecks         *[]PayCheck                `json:"payChecks"`
	Customers         *[]Party                   `json:"customers"`
	Vendors           *[]Party                   `json:"vendors"`
	Items             *[]Item                    `json:"items"`
	Periods           *CompanyPeriods            `json:"periods"`
}

// ErrStale means the save was built from a revision that is no longer current:
// another tab or device saved in between, so applying it would undo that work.
var ErrStale = errors.New("company changed since it was opened")

// reopenedPeriods reports a save that moves closedThrough earlier, which reopens
// periods. That is reserved to workspace admins; closing more is open to every
// member. An empty previous lock cannot be reopened.
func reopenedPeriods(before, after *CompanyInfo) bool {
	if before == nil || after == nil {
		return false
	}
	oldLock := strings.TrimSpace(before.ClosedThrough)
	newLock := strings.TrimSpace(after.ClosedThrough)
	return oldLock != "" && newLock < oldLock
}

// ErrInvalidCompany marks a stored company document that cannot be written back:
// its Company Information holds a date the browser cannot build periods from.
var ErrInvalidCompany = errors.New("company information is not valid")

func applyRecords(doc *Doc, in RecordsDoc) {
	if in.Accounts != nil {
		doc.Accounts = *in.Accounts
	}
	if in.Employees != nil {
		doc.Employees = *in.Employees
	}
	if in.SalesTaxes != nil {
		doc.SalesTaxes = *in.SalesTaxes
	}
	if in.TaxAgencies != nil {
		doc.TaxAgencies = *in.TaxAgencies
	}
	if in.CreditMemos != nil {
		doc.CreditMemos = *in.CreditMemos
	}
	if in.VendorCreditMemos != nil {
		doc.VendorCreditMemos = *in.VendorCreditMemos
	}
	if in.EntryPatch != nil {
		doc.Entries = applyEntryPatch(doc.Entries, *in.EntryPatch)
	}
	if in.Entries != nil {
		doc.Entries = *in.Entries
	}
	if in.Defaults != nil {
		doc.Defaults = append(json.RawMessage(nil), (*in.Defaults)...)
	}
	if in.Memorized != nil {
		doc.Memorized = *in.Memorized
	}
	if in.FixedAssets != nil {
		doc.FixedAssets = *in.FixedAssets
	}
	if in.PayrollTaxes != nil {
		doc.PayrollTaxes = *in.PayrollTaxes
	}
	if in.PayChecks != nil {
		doc.PayChecks = mergePayChecks(doc.PayChecks, *in.PayChecks)
	}
	// The fiscal setup lives inside Company Information, so a records save that
	// carries it never replaces the name and details stored there.
	if in.Periods != nil {
		if doc.CompanyInfo == nil {
			doc.CompanyInfo = &CompanyInfo{}
		}
		doc.CompanyInfo.FiscalYearStart = in.Periods.FiscalYearStart
		doc.CompanyInfo.ClosedThrough = in.Periods.ClosedThrough
	}
	// Renaming or deleting a customer, vendor or item is a records edit, not part
	// of the chart, so these lists travel with the other record sections.
	if in.Customers != nil {
		doc.Customers = *in.Customers
	}
	if in.Vendors != nil {
		doc.Vendors = *in.Vendors
	}
	if in.Items != nil {
		doc.Items = *in.Items
	}
	if len(in.Records) > 0 && doc.Records == nil {
		doc.Records = map[string]json.RawMessage{}
	}
	for k, v := range in.Records {
		doc.Records[k] = v
	}
}

// applyEntryPatch applies a keyed journal patch to the stored entries. Deletes
// run first, so an upsert of a key that is also deleted leaves the upsert stored.
func applyEntryPatch(entries []Entry, p EntryPatch) []Entry {
	remove := make(map[string]bool, len(p.Delete))
	for _, key := range p.Delete {
		if key = strings.TrimSpace(key); key != "" {
			remove[key] = true
		}
	}
	out := make([]Entry, 0, len(entries)+len(p.Upsert))
	index := make(map[string]int, len(entries))
	for _, e := range entries {
		key := strings.TrimSpace(e.Key)
		if key != "" && remove[key] {
			continue
		}
		if key != "" {
			index[key] = len(out)
		}
		out = append(out, e)
	}
	for _, e := range p.Upsert {
		key := strings.TrimSpace(e.Key)
		if at, ok := index[key]; ok && key != "" {
			out[at] = e
			continue
		}
		if key != "" {
			index[key] = len(out)
		}
		out = append(out, e)
	}
	return out
}

// mergePayChecks keeps every stored check. A save is a whole list from one browser
// snapshot, and a save without a revision (or two overlapping saves) can carry an older
// list, so it must not remove a check a newer save added. A check is never deleted from
// the register, only added or voided: the incoming list adds the checks the store lacks
// and carries the void flag of the checks it names. Identity is the number (leading
// zeros ignored) plus date, employee and amounts, so a different check that reuses a
// number stays a separate record, and a re-save never duplicates one.
func mergePayChecks(stored, incoming []PayCheck) []PayCheck {
	key := func(c PayCheck) string {
		num := strings.TrimLeft(strings.ToUpper(strings.TrimSpace(c.CheckNo)), "0")
		return num + "|" + c.Date + "|" + c.ID + "|" + strconv.FormatFloat(c.Gross, 'f', -1, 64) + "|" + strconv.FormatFloat(c.Net, 'f', -1, 64)
	}
	out := append([]PayCheck(nil), stored...)
	// Each stored check absorbs at most one incoming check with its key, so two
	// identical unnumbered checks stay two, and a repeat save adds nothing.
	used := make([]bool, len(out))
	for _, c := range incoming {
		k := key(c)
		matched := false
		for i := range out {
			if !used[i] && key(out[i]) == k {
				used[i] = true
				out[i].Void = c.Void
				matched = true
				break
			}
		}
		if !matched {
			out = append(out, c)
			used = append(used, true)
		}
	}
	return out
}

// SaveRecords replaces the sections the browser edits (chart, staff, taxes,
// credits, journal, documents and record lists) and leaves a section the browser
// did not send as stored.
func (s *PG) SaveRecords(ctx context.Context, a Access, id string, in RecordsDoc) (Summary, error) {
	if err := validateRecords(in.Records); err != nil {
		return Summary{}, err
	}
	// A whole journal and a journal patch cannot both describe the same save.
	if in.Entries != nil && in.EntryPatch != nil {
		return Summary{}, errors.New("send entries or an entry patch, not both")
	}
	if in.EntryPatch != nil {
		for _, e := range in.EntryPatch.Upsert {
			// Without a key a patch upsert has no identity and would append a
			// duplicate on every save.
			if strings.TrimSpace(e.Key) == "" {
				return Summary{}, errors.New("entry patch upserts need a key")
			}
		}
	}
	var sum Summary
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var raw []byte
		var tenant string
		if err := tx.QueryRow(ctx, `SELECT data, tenant_id FROM companies WHERE id = $1 AND tenant_id = ANY($2) AND deleted_at IS NULL FOR UPDATE`, id, a.TenantIDs()).Scan(&raw, &tenant); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return auth.ErrNotFound
			}
			return err
		}
		var stored Doc
		if err := json.Unmarshal(raw, &stored); err != nil {
			return err
		}
		if in.Rev != nil && *in.Rev != stored.Rev {
			return ErrStale
		}
		before := stored
		// applyRecords edits CompanyInfo and the Records map in place, so keep the
		// old values for the reopen check, the history row and legacy money.
		if before.CompanyInfo != nil {
			copied := *before.CompanyInfo
			before.CompanyInfo = &copied
		}
		if before.Records != nil {
			copied := make(map[string]json.RawMessage, len(before.Records))
			for k, v := range before.Records {
				copied[k] = v
			}
			before.Records = copied
		}
		applyRecords(&stored, in)
		if reopenedPeriods(before.CompanyInfo, stored.CompanyInfo) && !a.IsAdmin(tenant) {
			return ErrForbiddenRole
		}
		changes := diffDocs("update", before, stored)
		// A save that carries nothing new is not an edit. Bumping the revision for
		// it would make a screen that only displayed data look like a change and
		// would refuse every other tab's next save.
		if len(changes) == 0 {
			var at time.Time
			if err := tx.QueryRow(ctx, `SELECT updated_at FROM companies WHERE id = $1`, id).Scan(&at); err != nil {
				return err
			}
			sum = Summary{ID: id, TenantID: tenant, Rev: stored.Rev, Name: stored.Company, UpdatedAt: at, Accounts: len(stored.Accounts), Entries: len(stored.Entries)}
			return nil
		}
		stored.Rev++
		// A stored entry that predates the rule is grandfathered: only new or
		// changed entries are validated on a records save. The marshal comes back
		// from the same check, so the company is serialised once per save.
		updated, err := validateChangeRaw(stored, before)
		if err != nil {
			return err
		}
		// A removed or renamed account must not strand a stored reference: only
		// the final document is checked, so a rename that moves every reference
		// passes, and a reference already missing before this save is
		// grandfathered. Refused with a plain reason naming the account.
		if err := validateAccountRefs(stored, &before); err != nil {
			return err
		}
		// Validation accepts whole cents carried with binary residue. Store the
		// cent, not the residue, so GET and export agree; a legacy value that is
		// already stored unchanged is left exactly as it was.
		updated, err = normalizeStoredMoney(updated, &before)
		if err != nil {
			return err
		}
		var at time.Time
		if err := tx.QueryRow(ctx, `UPDATE companies SET data = $2, updated_at = now() WHERE id = $1 RETURNING updated_at`, id, updated).Scan(&at); err != nil {
			return err
		}
		if err := writeChanges(ctx, tx, id, a.UserID, "update", changes); err != nil {
			return err
		}
		sum = Summary{ID: id, TenantID: tenant, Rev: stored.Rev, Name: stored.Company, UpdatedAt: at, Accounts: len(stored.Accounts), Entries: len(stored.Entries)}
		return nil
	})
	return sum, err
}

type Summary struct {
	ID        string     `json:"id"`
	TenantID  string     `json:"tenantId"`
	Rev       int64      `json:"rev"`
	Name      string     `json:"name"`
	CreatedAt *time.Time `json:"createdAt,omitempty"`
	UpdatedAt time.Time  `json:"updatedAt"`
	DeletedAt *time.Time `json:"deletedAt,omitempty"`
	Accounts  int        `json:"accounts"`
	Entries   int        `json:"entries"`
}

type MergeStats struct {
	AddedAccounts          int `json:"addedAccounts"`
	AddedCustomers         int `json:"addedCustomers"`
	AddedVendors           int `json:"addedVendors"`
	AddedEmployees         int `json:"addedEmployees"`
	AddedItems             int `json:"addedItems"`
	AddedSalesTaxes        int `json:"addedSalesTaxes"`
	AddedTaxAgencies       int `json:"addedTaxAgencies"`
	AddedCreditMemos       int `json:"addedCreditMemos"`
	AddedVendorCreditMemos int `json:"addedVendorCreditMemos"`
	AddedEntries           int `json:"addedEntries"`
	SkippedEntries         int `json:"skippedEntries"`
	// LegacyBadEntries counts imported entries that would fail today's journal
	// rule. Imports keep them; the count and first refs let a person review them.
	LegacyBadEntries   int      `json:"legacyBadEntries,omitempty"`
	LegacyBadEntryRefs []string `json:"legacyBadEntryRefs,omitempty"`
	// PossibleDuplicates lists keyed imports that match a browser-made entry.
	// They are added, but the browser can flag them for a human to review.
	PossibleDuplicates []PossibleDuplicate `json:"possibleDuplicates,omitempty"`
}

type PossibleDuplicate struct {
	Date   string  `json:"date"`
	Ref    string  `json:"ref"`
	Memo   string  `json:"memo"`
	Amount float64 `json:"amount"`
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

// normalizeStoredMoney rounds every money field in a document about to be
// stored. Money values are keyed exactly as the export rounds them, so GET and
// export agree. A value identical to the one already stored is kept as-is: a
// legacy third decimal is grandfathered until that row is edited.
func normalizeStoredMoney(raw []byte, before *Doc) ([]byte, error) {
	var doc any
	if err := json.Unmarshal(raw, &doc); err != nil {
		return nil, errors.New("company data is not valid JSON")
	}
	var previous any
	if before != nil {
		if braw, err := json.Marshal(*before); err == nil {
			_ = json.Unmarshal(braw, &previous)
		}
	}
	out, err := json.Marshal(normalizeMoneyJSON(doc, previous, ""))
	if err != nil {
		return nil, errors.New("company data is not valid JSON")
	}
	return out, nil
}

func normalizeMoneyJSON(v, previous any, key string) any {
	switch x := v.(type) {
	case map[string]any:
		prev, _ := previous.(map[string]any)
		for k, child := range x {
			x[k] = normalizeMoneyJSON(child, prev[k], k)
		}
		return x
	case []any:
		prev, _ := previous.([]any)
		for i, child := range x {
			var old any
			if i < len(prev) {
				old = prev[i]
			}
			x[i] = normalizeMoneyJSON(child, old, key)
		}
		return x
	case float64:
		if moneyKeys[key] {
			if old, ok := previous.(float64); ok && old == x {
				return x
			}
			return roundedCents(x)
		}
		return x
	}
	return v
}

// Trimmed account id, upper-cased for comparison. Empty means no reference.
func normAccountID(s string) string {
	return strings.ToUpper(strings.TrimSpace(s))
}

// accountRefs collects every stored account reference in the final document,
// keyed by upper-cased account id. Each id maps to the record types that name
func accountRefs(doc Doc) map[string][]string {
	seen := map[string]map[string]bool{}
	add := func(id, where string) {
		id = normAccountID(id)
		if id == "" {
			return
		}
		if seen[id] == nil {
			seen[id] = map[string]bool{}
		}
		seen[id][where] = true
	}
	// Split "id · description" values the defaults dialogs store.
	splitAccountID := func(v string) string {
		for _, sep := range []string{" · ", " — "} {
			if i := strings.Index(v, sep); i >= 0 {
				return v[:i]
			}
		}
		return v
	}
	for _, e := range doc.Entries {
		for _, l := range e.Lines {
			add(l.Account, "journal lines")
		}
	}
	for _, r := range accountRows(doc.Records, "bank.checks") {
		add(fieldString(r, "account"), "bank checks")
		add(fieldString(r, "expense"), "bank checks")
	}
	for _, r := range accountRows(doc.Records, "bank.deposits") {
		add(fieldString(r, "account"), "deposit tickets")
	}
	for _, r := range accountRows(doc.Records, "bank.reconciliations") {
		add(fieldString(r, "account"), "bank reconciliations")
	}
	// Sales and purchase documents name GL accounts on PO, receipt, bill and
	// credit-memo lines plus A/P display fields; stored as free JSON.
	for _, key := range []string{"purchase.orders", "purchase.receipts", "purchase.bills", "purchase.vendorCredits"} {
		for _, r := range accountRows(doc.Records, key) {
			if key == "purchase.bills" || key == "purchase.vendorCredits" {
				add(fieldString(r, "ap"), key)
			}
			if lines, ok := r["lines"].([]any); ok {
				for _, item := range lines {
					if m, ok := item.(map[string]any); ok {
						add(fieldString(m, "gl"), key)
					}
				}
			}
		}
	}
	for _, a := range doc.FixedAssets {
		add(a.AssetAccount, "fixed assets")
		add(a.AccumDepAccount, "fixed assets")
		add(a.ExpenseAccount, "fixed assets")
	}
	for _, t := range doc.PayrollTaxes {
		add(t.LiabilityAccount, "payroll taxes")
		add(t.ExpenseAccount, "payroll taxes")
	}
	for _, c := range doc.PayChecks {
		add(c.Cash, "pay checks")
		for _, t := range c.Taxes {
			add(t.Liability, "pay checks")
			add(t.Expense, "pay checks")
		}
	}
	for _, t := range doc.TaxAgencies {
		add(t.Account, "sales tax agencies")
	}
	for _, m := range doc.Memorized {
		if len(m.Body) == 0 {
			continue
		}
		var body map[string]any
		if err := json.Unmarshal(m.Body, &body); err != nil {
			continue
		}
		if kind := strings.ToLower(strings.TrimSpace(m.Kind)); kind == "journal" {
			if lines, ok := body["lines"].([]any); ok {
				for _, item := range lines {
					if lm, ok := item.(map[string]any); ok {
						add(fieldString(lm, "account"), "memorized journal templates")
					}
				}
			}
		}
	}
	if len(doc.Defaults) > 0 {
		var d map[string]any
		if err := json.Unmarshal(doc.Defaults, &d); err == nil {
			walkJSON(d, func(v string) {
				// Defaults store plain ids and "id · description" labels; only
				// count values that look like chart ids, not names or terms.
				if isLikelyAccountID(v) {
					add(splitAccountID(v), "defaults")
				}
			})
		}
	}
	out := make(map[string][]string, len(seen))
	for id, wheres := range seen {
		list := make([]string, 0, len(wheres))
		for w := range wheres {
			list = append(list, w)
		}
		sort.Strings(list)
		out[id] = list
	}
	return out
}

// accountRows decodes one stored record list into row maps. A malformed row is
// ignored here: validateStoredRecords already refuses a malformed list.
func accountRows(records map[string]json.RawMessage, key string) []map[string]any {
	raw, ok := records[key]
	if len(raw) == 0 || !ok {
		return nil
	}
	var rows []map[string]any
	if err := json.Unmarshal(raw, &rows); err != nil {
		return nil
	}
	return rows
}

func fieldString(m map[string]any, key string) string {
	s, _ := m[key].(string)
	return s
}

// walkJSON visits every string leaf of decoded JSON.
func walkJSON(v any, fn func(string)) {
	switch x := v.(type) {
	case map[string]any:
		for _, c := range x {
			walkJSON(c, fn)
		}
	case []any:
		for _, c := range x {
			walkJSON(c, fn)
		}
	case string:
		fn(x)
	}
}

// isLikelyAccountID keeps defaults scanning narrow: chart ids are short digit
// strings (1000, 2250, 7010), so names, terms and dates never count as refs.
func isLikelyAccountID(s string) bool {
	s = strings.TrimSpace(s)
	if i := strings.Index(s, " · "); i >= 0 {
		s = strings.TrimSpace(s[:i])
	} else if i := strings.Index(s, " — "); i >= 0 {
		s = strings.TrimSpace(s[:i])
	}
	if len(s) == 0 || len(s) > 16 {
		return false
	}
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}

// validateAccountRefs refuses a final document whose chart no longer carries an
// account that stored records still reference. previous is the stored document:
// a reference that was already missing there is grandfathered, so an unrelated
// save never strands old data; only a newly stranded reference is refused.
// A rename that moves every reference passes because only the final document
// is checked.
func validateAccountRefs(doc Doc, previous *Doc) error {
	chart := make(map[string]bool, len(doc.Accounts))
	for _, a := range doc.Accounts {
		if id := normAccountID(a.ID); id != "" {
			chart[id] = true
		}
	}
	var oldMissing map[string]bool
	if previous != nil {
		oldChart := make(map[string]bool, len(previous.Accounts))
		for _, a := range previous.Accounts {
			if id := normAccountID(a.ID); id != "" {
				oldChart[id] = true
			}
		}
		oldMissing = map[string]bool{}
		for id := range accountRefs(*previous) {
			if !oldChart[id] {
				oldMissing[id] = true
			}
		}
	}
	for id, wheres := range accountRefs(doc) {
		if chart[id] || oldMissing[id] {
			continue
		}
		return &EntryError{Code: "entry_unknown_account",
			Message: fmt.Sprintf("Account %s cannot be removed: it is still used by %s. Move those references to another account first, or keep the account and mark it Inactive.", strings.TrimSpace(id), strings.Join(wheres, ", "))}
	}
	return nil
}

func validate(doc Doc) error {
	return validateDoc(doc, Doc{}, true)
}

// validateChange validates a records save, skipping entries unchanged from the
// stored document so legacy data is never blocked from being saved again.
// previous is the full stored document: closed-period checks for dated
// records compare against it, not only against the journal.
func validateChange(doc, previous Doc) error {
	return validateDoc(doc, previous, true)
}

// validateChangeRaw is validateChange plus the document's JSON, so SaveRecords
// does not marshal the same company a second time.
func validateChangeRaw(doc, previous Doc) ([]byte, error) {
	return validatedRaw(doc, previous, true)
}

// validateWithoutEntries checks the document shape for an import, which reports
// legacy bad journal entries instead of refusing the whole file.
func validateWithoutEntries(doc Doc) error {
	return validateDoc(doc, Doc{}, false)
}

// validateDoc is the one shape check every write path runs. It returns the
// marshalled document too, so a records save never marshals the company twice.
func validateDoc(doc, previous Doc, checkEntries bool) error {
	_, err := validatedRaw(doc, previous, checkEntries)
	return err
}

func validatedRaw(doc, previous Doc, checkEntries bool) ([]byte, error) {
	if strings.TrimSpace(doc.Company) == "" || len(doc.Company) > 200 {
		return nil, errors.New("company name is required")
	}
	if err := validatePeriodDates(doc.CompanyInfo); err != nil {
		return nil, err
	}
	if len(doc.Accounts) > 10000 || len(doc.Customers) > 100000 || len(doc.Vendors) > 100000 ||
		len(doc.Employees) > 100000 || len(doc.Items) > 100000 || len(doc.Entries) > 500000 ||
		len(doc.CreditMemos) > 100000 || len(doc.VendorCreditMemos) > 100000 {
		return nil, errors.New("company has too many records")
	}
	seenAccounts := make(map[string]bool, len(doc.Accounts))
	for _, a := range doc.Accounts {
		id := strings.TrimSpace(a.ID)
		if id == "" || len(a.ID) > 64 || len(a.Desc) > 200 {
			return nil, errors.New("account needs an id of at most 64 characters and a description of at most 200 characters")
		}
		key := strings.ToLower(id)
		if seenAccounts[key] {
			return nil, errors.New("account ids must be unique")
		}
		seenAccounts[key] = true
	}
	if err := validateStoredRecords(doc.Records); err != nil {
		return nil, err
	}
	if err := validateParties("customer", doc.Customers); err != nil {
		return nil, err
	}
	if err := validateParties("vendor", doc.Vendors); err != nil {
		return nil, err
	}
	if checkEntries {
		if err := validateEntriesAgainst(doc.Entries, previous.Entries, doc.Accounts); err != nil {
			return nil, err
		}
		if err := validateClosedPeriods(doc.Entries, previous.Entries, doc.CompanyInfo); err != nil {
			return nil, err
		}
		if err := validateClosedRecords(doc, previous); err != nil {
			return nil, err
		}
	}
	if len(doc.FixedAssets) > 100000 {
		return nil, errors.New("company has too many fixed assets")
	}
	for _, a := range doc.FixedAssets {
		if strings.TrimSpace(a.ID) == "" || strings.TrimSpace(a.Description) == "" || len(a.ID) > 64 || len(a.AssetKey) > 64 || len(a.Description) > 200 || a.Cost < 0 || a.Salvage < 0 || a.LifeMonths < 0 || a.Accumulated < 0 || len(a.HeldMonths) > 1200 {
			return nil, errors.New("fixed asset needs an id, description and non-negative values")
		}
	}
	if len(doc.PayrollTaxes) > 1000 {
		return nil, errors.New("company has too many payroll taxes")
	}
	for _, t := range doc.PayrollTaxes {
		if strings.TrimSpace(t.ID) == "" || strings.TrimSpace(t.Name) == "" || len(t.ID) > 64 || len(t.Name) > 200 {
			return nil, errors.New("payroll tax needs an id and name")
		}
		switch t.Kind {
		case "cpf", "sdl", "shg", "percent":
		default:
			return nil, errors.New("payroll tax kind must be cpf, sdl, shg or percent")
		}
		if t.Kind != "cpf" && t.Kind != "shg" && t.PaidBy != "Employee" && t.PaidBy != "Employer" && t.PaidBy != "Both" {
			return nil, errors.New("payroll tax paidBy must be Employee, Employer or Both")
		}
		if strings.TrimSpace(t.LiabilityAccount) == "" || t.Rate < 0 || t.WageLimit < 0 || t.MinAmount < 0 || t.MaxAmount < 0 {
			return nil, errors.New("payroll tax needs a liability account and non-negative values")
		}
	}
	if len(doc.PayChecks) > 200000 {
		return nil, errors.New("company has too many pay checks")
	}
	for _, c := range doc.PayChecks {
		if strings.TrimSpace(c.ID) == "" || strings.TrimSpace(c.Name) == "" || strings.TrimSpace(c.Date) == "" ||
			len(c.ID) > 64 || len(c.Name) > 200 || c.Gross < 0 || c.Net < 0 || c.Deductions < 0 || c.EmployerTaxes < 0 {
			return nil, errors.New("pay check needs an employee id, name, date and non-negative amounts")
		}
		for _, t := range c.Taxes {
			if strings.TrimSpace(t.ID) == "" || strings.TrimSpace(t.Liability) == "" || t.Employee < 0 || t.Employer < 0 {
				return nil, errors.New("pay check tax needs an id, liability account and non-negative amounts")
			}
		}
	}
	if len(doc.Memorized) > 100000 {
		return nil, errors.New("company has too many memorized transactions")
	}
	for _, m := range doc.Memorized {
		if strings.TrimSpace(m.ID) == "" || strings.TrimSpace(m.Name) == "" || len(m.ID) > 64 || len(m.Name) > 200 {
			return nil, errors.New("memorized transaction needs an id and name")
		}
		text := strings.TrimSpace(string(m.Body))
		if len(text) == 0 || text[0] != '{' || !json.Valid(m.Body) {
			return nil, errors.New("memorized transaction body must be a JSON object")
		}
	}
	if len(doc.Defaults) > 0 {
		text := strings.TrimSpace(string(doc.Defaults))
		if len(text) == 0 || text[0] != '{' || !json.Valid(doc.Defaults) {
			return nil, errors.New("defaults must be a JSON object")
		}
	}
	raw, err := json.Marshal(doc)
	if err != nil {
		return nil, errors.New("company data is not valid JSON")
	}
	if len(raw) > MaxDocument {
		return nil, errors.New("company data is too large")
	}
	return raw, nil
}

func (s *PG) Create(ctx context.Context, a Access, tenant string, doc Doc) (Summary, error) {
	if !a.CanWork(tenant) {
		return Summary{}, ErrBadTenant
	}
	if err := validate(doc); err != nil {
		return Summary{}, err
	}
	// A new company has no stored past, so nothing is grandfathered: every
	// stored reference must name an account the chart carries.
	if err := validateAccountRefs(doc, nil); err != nil {
		return Summary{}, err
	}
	id, err := newID()
	if err != nil {
		return Summary{}, err
	}
	// A new company starts at revision 1, so its first records save is checkable.
	doc.Rev = 1
	raw, _ := json.Marshal(doc)
	raw, err = normalizeStoredMoney(raw, nil)
	if err != nil {
		return Summary{}, err
	}
	var updated time.Time
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `INSERT INTO companies (id, owner_user_id, tenant_id, name, data) VALUES ($1,$2,$3,$4,$5) RETURNING updated_at`, id, a.UserID, tenant, doc.Company, raw).Scan(&updated); err != nil {
			return err
		}
		return writeChanges(ctx, tx, id, a.UserID, "create", diffDocs("create", Doc{}, doc))
	})
	if err != nil {
		return Summary{}, err
	}
	return Summary{ID: id, TenantID: tenant, Rev: doc.Rev, Name: doc.Company, UpdatedAt: updated, Accounts: len(doc.Accounts), Entries: len(doc.Entries)}, nil
}

const (
	maxCompanyName = 120
	maxCompanyInfo = 8 << 10
)

// validPeriodDate accepts empty or a real calendar day. A value the browser cannot
// parse would leave the company with no periods at all, so it is refused here.
func validPeriodDate(s string) bool {
	if s == "" {
		return true
	}
	t, err := time.Parse("2006-01-02", s)
	return err == nil && t.Format("2006-01-02") == s
}

// validatePeriodDates is the one fiscal-calendar check. Create, Update, import,
// restore and a records save all read it, so every path that stores CompanyInfo
// refuses a date the browser cannot build periods from.
func validatePeriodDates(info *CompanyInfo) error {
	if info == nil {
		return nil
	}
	if !validPeriodDate(info.FiscalYearStart) {
		return errors.New("fiscal year start must be a YYYY-MM-DD date or empty")
	}
	if !validPeriodDate(info.ClosedThrough) {
		return errors.New("closedThrough must be a YYYY-MM-DD date or empty")
	}
	return nil
}

// partyTerms are the only credit terms a party record may store. Same list as the
// browser's picker, so a saved party never holds free text.
var partyTerms = map[string]bool{
	"": true, "Use default terms": true, "Net 30": true, "Net 15": true, "Due on receipt": true,
	"C.O.D.": true, "Prepaid": true, "Due in number of days": true,
	"Due on day of next month": true, "Due by end of month": true,
}

const (
	maxPartyID          = 64
	maxPartyName        = 200
	maxPartyDetailKey   = 80
	maxPartyDetailValue = 500
	maxPartyDetails     = 200
	maxPartyFlags       = 100
)

// hasCardNumber reports whether v holds a run of 13-19 digits (spaces and
// dashes ignored) passing the Luhn check: a card number, not an ordinary
// long reference (which fails Luhn and stays allowed).
func hasCardNumber(v string) bool {
	digits := make([]int, 0, 19)
	flush := func() bool {
		defer func() { digits = digits[:0] }()
		if len(digits) < 13 || len(digits) > 19 {
			return false
		}
		sum := 0
		// ponytail: Luhn doubles from the right; parity of a 16-digit run differs from a 15-digit one.
		for i := len(digits) - 1; i >= 0; i-- {
			d := digits[i]
			if (len(digits)-1-i)%2 == 1 {
				d *= 2
				if d > 9 {
					d -= 9
				}
			}
			sum += d
		}
		return sum%10 == 0
	}
	found := false
	over := false
	for _, r := range v {
		switch {
		case r >= '0' && r <= '9':
			if over {
				break
			}
			digits = append(digits, int(r-'0'))
			if len(digits) > 19 {
				// A longer run is a reference, not a card: skip the whole run.
				digits = digits[:0]
				over = true
			}
		case r == ' ' || r == '-' || r == '\t':
			// Separators stay inside the run.
		default:
			if over {
				over = false
				break
			}
			if flush() {
				found = true
			}
		}
	}
	return flush() || found
}

// validateParties is the one party check for every write path: required id and
// name, unique ids, bounded detail values, stored terms from the allowed list and
// a credit limit that is a non-negative whole number of cents.
func validateParties(label string, parties []Party) error {
	seen := make(map[string]bool, len(parties))
	for _, p := range parties {
		id := strings.TrimSpace(p.ID)
		if id == "" || len(p.ID) > maxPartyID || len(p.Name) > maxPartyName {
			return fmt.Errorf("%s needs an id of at most %d characters and a name of at most %d characters", label, maxPartyID, maxPartyName)
		}
		key := strings.ToLower(id)
		if seen[key] {
			return fmt.Errorf("%s ids must be unique: %s is used twice", label, id)
		}
		seen[key] = true
		if len(p.Details) > maxPartyDetails || len(p.Flags) > maxPartyFlags {
			return fmt.Errorf("%s details are too long", label)
		}
		for k, v := range p.Details {
			if len(k) > maxPartyDetailKey || len(v) > maxPartyDetailValue {
				return fmt.Errorf("%s detail %q is too long", label, k)
			}
		}
		// A full card number must never be stored; only the last four digits may be.
		// Every detail value is scanned: a run of 13-19 digits (spaces and
		// dashes ignored) passing the Luhn check is refused with the same
		// plain sentence; ordinary long reference numbers fail Luhn and pass.
		for _, v := range p.Details {
			if hasCardNumber(v) {
				return fmt.Errorf("%s card numbers are not stored; keep only the last four digits", label)
			}
		}
		if !partyTerms[p.Details["terms"]] {
			return fmt.Errorf("%s terms must be one of the listed credit terms", label)
		}
		if p.CreditLimitCents != nil && *p.CreditLimitCents < 0 {
			return fmt.Errorf("%s credit limit must be a non-negative whole number of cents", label)
		}
	}
	return nil
}

// validateInfo reads the saved name and Company Information out of an update
// body. The document's own name is the stored one; the form's copy wins only
// when it is filled in, so the two can never end up disagreeing.
func validateInfo(doc Doc) (string, *CompanyInfo, error) {
	name := strings.TrimSpace(doc.Company)
	if info := doc.CompanyInfo; info != nil && strings.TrimSpace(info.Name) != "" {
		name = strings.TrimSpace(info.Name)
	}
	if name == "" {
		return "", nil, errors.New("company name is required")
	}
	if len([]rune(name)) > maxCompanyName {
		return "", nil, errors.New("company name is too long")
	}
	info := doc.CompanyInfo
	if info == nil {
		info = &CompanyInfo{}
	}
	if err := validatePeriodDates(info); err != nil {
		return "", nil, err
	}
	info.Name = name
	raw, err := json.Marshal(info)
	if err != nil {
		return "", nil, errors.New("company information is not valid JSON")
	}
	if len(raw) > maxCompanyInfo {
		return "", nil, errors.New("company information is too large")
	}
	return name, info, nil
}

// Update saves the company name and the Company Information fields. The editor
// owns only those fields, so the sections it never loaded are left as they are
// instead of being replaced by a possibly stale browser copy. Names stay
// non-unique: two companies of the same name are allowed.
func (s *PG) Update(ctx context.Context, a Access, id string, doc Doc) (Summary, error) {
	name, info, err := validateInfo(doc)
	if err != nil {
		return Summary{}, err
	}
	var sum Summary
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var raw []byte
		var tenant string
		if err := tx.QueryRow(ctx, `SELECT data, tenant_id FROM companies WHERE id = $1 AND tenant_id = ANY($2) AND deleted_at IS NULL FOR UPDATE`, id, a.TenantIDs()).Scan(&raw, &tenant); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return auth.ErrNotFound
			}
			return err
		}
		var stored Doc
		if err := json.Unmarshal(raw, &stored); err != nil {
			return err
		}
		if reopenedPeriods(stored.CompanyInfo, info) && !a.IsAdmin(tenant) {
			return ErrForbiddenRole
		}
		before := stored
		stored.Company, stored.CompanyInfo = name, info
		updated, err := json.Marshal(stored)
		if err != nil {
			return err
		}
		var at time.Time
		if err := tx.QueryRow(ctx, `UPDATE companies SET name = $2, data = $3, updated_at = now() WHERE id = $1 RETURNING updated_at`, id, name, updated).Scan(&at); err != nil {
			return err
		}
		if err := writeChanges(ctx, tx, id, a.UserID, "update", diffDocs("update", before, stored)); err != nil {
			return err
		}
		sum = Summary{ID: id, TenantID: tenant, Rev: stored.Rev, Name: name, UpdatedAt: at, Accounts: len(stored.Accounts), Entries: len(stored.Entries)}
		return nil
	})
	if err != nil {
		return Summary{}, err
	}
	return sum, nil
}

func (s *PG) List(ctx context.Context, a Access) ([]Summary, error) {
	// jsonb_typeof guards documents saved without an accounts or entries array,
	// where jsonb_array_length would raise instead of returning NULL.
	rows, err := s.pool.Query(ctx, `SELECT id, tenant_id, name, created_at, updated_at,
		COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(data->'accounts') = 'array' THEN data->'accounts' END), 0),
		COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(data->'entries') = 'array' THEN data->'entries' END), 0)
		FROM companies WHERE tenant_id = ANY($1) AND deleted_at IS NULL ORDER BY updated_at DESC`, a.TenantIDs())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Summary{}
	for rows.Next() {
		var v Summary
		var created time.Time
		if err := rows.Scan(&v.ID, &v.TenantID, &v.Name, &created, &v.UpdatedAt, &v.Accounts, &v.Entries); err != nil {
			return nil, err
		}
		v.CreatedAt = &created
		out = append(out, v)
	}
	return out, rows.Err()
}

// Delete marks the row deleted instead of removing it, so a workspace admin can
// restore it for 30 days; the eviction job hard-deletes older rows. A missing row,
// another tenant's row, or one already deleted is auth.ErrNotFound, so a late
// autosave cannot recreate it: SaveRecords and Update only ever UPDATE a live row.
// An active member who is not an admin gets ErrForbiddenRole instead.
func (s *PG) Delete(ctx context.Context, a Access, id string) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var tenant string
		err := tx.QueryRow(ctx, `SELECT tenant_id FROM companies WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, id).Scan(&tenant)
		if errors.Is(err, pgx.ErrNoRows) {
			return auth.ErrNotFound
		}
		if err != nil {
			return err
		}
		if !a.CanWork(tenant) {
			return auth.ErrNotFound
		}
		if !a.IsAdmin(tenant) {
			return ErrForbiddenRole
		}
		if _, err := tx.Exec(ctx, `UPDATE companies SET deleted_at = now(), updated_at = now() WHERE id = $1 AND deleted_at IS NULL`, id); err != nil {
			return err
		}
		return writeChanges(ctx, tx, id, a.UserID, "delete", []Change{{
			Action: "delete", Section: "company",
			Before: json.RawMessage(`{"deleted":false}`), After: json.RawMessage(`{"deleted":true}`),
		}})
	})
}

// ListDeleted returns the companies of the caller's admin workspaces deleted in the
// last 30 days, newest first.
func (s *PG) ListDeleted(ctx context.Context, a Access) ([]Summary, error) {
	rows, err := s.pool.Query(ctx, `SELECT id, tenant_id, name, updated_at, deleted_at,
		COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(data->'accounts') = 'array' THEN data->'accounts' END), 0),
		COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(data->'entries') = 'array' THEN data->'entries' END), 0)
		FROM companies WHERE tenant_id = ANY($1) AND deleted_at IS NOT NULL AND deleted_at > now() - interval '30 days'
		ORDER BY deleted_at DESC`, a.AdminTenantIDs())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Summary{}
	for rows.Next() {
		var v Summary
		if err := rows.Scan(&v.ID, &v.TenantID, &v.Name, &v.UpdatedAt, &v.DeletedAt, &v.Accounts, &v.Entries); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

// Restore brings back a company deleted in the last 30 days. Older or already
// live rows are auth.ErrNotFound; a non-admin member gets ErrForbiddenRole. The
// original id is kept so no copy is made.
func (s *PG) Restore(ctx context.Context, a Access, id string) (Summary, error) {
	var sum Summary
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var raw []byte
		var tenant string
		err := tx.QueryRow(ctx, `SELECT data, tenant_id FROM companies WHERE id = $1 AND deleted_at IS NOT NULL AND deleted_at > now() - interval '30 days' FOR UPDATE`, id).Scan(&raw, &tenant)
		if errors.Is(err, pgx.ErrNoRows) {
			return auth.ErrNotFound
		}
		if err != nil {
			return err
		}
		if !a.CanWork(tenant) {
			return auth.ErrNotFound
		}
		if !a.IsAdmin(tenant) {
			return ErrForbiddenRole
		}
		var doc Doc
		if err := json.Unmarshal(raw, &doc); err != nil {
			return err
		}
		if err := validatePeriodDates(doc.CompanyInfo); err != nil {
			return fmt.Errorf("%w: %v", ErrInvalidCompany, err)
		}
		// A tab that was open before the delete still holds the old revision. Raising
		// it here, in the same transaction as the data update, makes that tab's next
		// save stale instead of letting it overwrite the restored company.
		doc.Rev++
		updated, err := json.Marshal(doc)
		if err != nil {
			return err
		}
		var at time.Time
		if err := tx.QueryRow(ctx, `UPDATE companies SET deleted_at = NULL, data = $2, updated_at = now() WHERE id = $1 RETURNING updated_at`, id, updated).Scan(&at); err != nil {
			return err
		}
		if err := writeChanges(ctx, tx, id, a.UserID, "restore", []Change{{
			Action: "restore", Section: "company",
			Before: json.RawMessage(`{"deleted":true}`), After: json.RawMessage(`{"deleted":false}`),
		}}); err != nil {
			return err
		}
		sum = Summary{ID: id, TenantID: tenant, Rev: doc.Rev, Name: doc.Company, UpdatedAt: at, Accounts: len(doc.Accounts), Entries: len(doc.Entries)}
		return nil
	})
	return sum, err
}

func (s *PG) Get(ctx context.Context, a Access, id string) (Doc, error) {
	var raw []byte
	err := s.pool.QueryRow(ctx, `SELECT data FROM companies WHERE id = $1 AND tenant_id = ANY($2) AND deleted_at IS NULL`, id, a.TenantIDs()).Scan(&raw)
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

func (s *PG) Merge(ctx context.Context, a Access, id string, incoming Doc) (Doc, MergeStats, error) {
	if err := validateWithoutEntries(incoming); err != nil {
		return Doc{}, MergeStats{}, err
	}
	var merged Doc
	var stats MergeStats
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var raw []byte
		if err := tx.QueryRow(ctx, `SELECT data FROM companies WHERE id = $1 AND tenant_id = ANY($2) AND deleted_at IS NULL FOR UPDATE`, id, a.TenantIDs()).Scan(&raw); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return auth.ErrNotFound
			}
			return err
		}
		if err := json.Unmarshal(raw, &merged); err != nil {
			return err
		}
		before := merged
		// A new imported row must be a whole number of cents; a stored row carried
		// unchanged is grandfathered, so a repeat import is never refused.
		if err := validateImportAmounts(incoming.Entries, before.Entries); err != nil {
			return err
		}
		stats = merge(&merged, incoming)
		// An import only adds accounts, so a stored reference can only gain new
		// names; still check the final document with nothing grandfathered.
		if err := validateAccountRefs(merged, nil); err != nil {
			return err
		}
		// An import may only add rows, so validate the added ones against the
		// calendar the company already has. A stored row is grandfathered.
		if err := validateClosedPeriods(merged.Entries, before.Entries, merged.CompanyInfo); err != nil {
			return err
		}
		if err := validateClosedRecords(merged, before); err != nil {
			return err
		}
		// An import changes the document too, so a screen that loaded the old
		// revision must be refused rather than silently undoing it.
		merged.Rev++
		if err := validateWithoutEntries(merged); err != nil {
			return err
		}
		updated, _ := json.Marshal(merged)
		updated, err := normalizeStoredMoney(updated, &before)
		if err != nil {
			return err
		}
		if err := json.Unmarshal(updated, &merged); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE companies SET data = $2, updated_at = now() WHERE id = $1`, id, updated); err != nil {
			return err
		}
		return writeChanges(ctx, tx, id, a.UserID, "merge", diffDocs("merge", before, merged))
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
	// Defaults are company settings, not records: an import fills them only when
	// the company has never saved any, so a re-import cannot overwrite local edits.
	if len(existing.Defaults) == 0 && len(incoming.Defaults) > 0 {
		existing.Defaults = append(json.RawMessage(nil), incoming.Defaults...)
	}
	// Assets are matched only against what the company already holds. Two incoming
	// rows that share an ID are both kept (a legacy duplicate is never collapsed on
	// import), and a repeat import finds both IDs present and adds nothing.
	assetIDs := map[string]bool{}
	for _, a := range existing.FixedAssets {
		assetIDs[strings.ToUpper(strings.TrimSpace(a.ID))] = true
	}
	for _, a := range incoming.FixedAssets {
		key := strings.ToUpper(strings.TrimSpace(a.ID))
		if key == "" || assetIDs[key] {
			continue
		}
		existing.FixedAssets = append(existing.FixedAssets, a)
	}
	taxIDs := map[string]bool{}
	for _, t := range existing.PayrollTaxes {
		taxIDs[strings.ToUpper(strings.TrimSpace(t.ID))] = true
	}
	for _, t := range incoming.PayrollTaxes {
		key := strings.ToUpper(strings.TrimSpace(t.ID))
		if key == "" || taxIDs[key] {
			continue
		}
		taxIDs[key] = true
		existing.PayrollTaxes = append(existing.PayrollTaxes, t)
	}
	// Pay checks are identified by their number; a blank number falls back to
	// the date, employee and amounts so a re-import cannot duplicate a check.
	checkKey := func(c PayCheck) string {
		// 0505 and 505 are one number: leading zeros do not make a second check.
		if key := strings.TrimLeft(strings.ToUpper(strings.TrimSpace(c.CheckNo)), "0"); key != "" {
			return key
		}
		if strings.TrimSpace(c.CheckNo) != "" {
			return "0"
		}
		return c.Date + "|" + c.ID + "|" + strconv.FormatFloat(c.Gross, 'f', -1, 64) + "|" + strconv.FormatFloat(c.Net, 'f', -1, 64)
	}
	checkKeys := map[string]bool{}
	for _, c := range existing.PayChecks {
		checkKeys[checkKey(c)] = true
	}
	for _, c := range incoming.PayChecks {
		key := checkKey(c)
		if checkKeys[key] {
			continue
		}
		checkKeys[key] = true
		existing.PayChecks = append(existing.PayChecks, c)
	}
	memIDs := map[string]bool{}
	for _, m := range existing.Memorized {
		memIDs[strings.ToUpper(strings.TrimSpace(m.ID))] = true
	}
	for _, m := range incoming.Memorized {
		key := strings.ToUpper(strings.TrimSpace(m.ID))
		if key == "" || memIDs[key] {
			continue
		}
		memIDs[key] = true
		existing.Memorized = append(existing.Memorized, m)
	}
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
	taxAgencyIDs := map[string]bool{}
	for _, a := range existing.TaxAgencies {
		taxAgencyIDs[strings.ToUpper(strings.TrimSpace(a.ID))] = true
	}
	for _, a := range incoming.TaxAgencies {
		id := strings.ToUpper(strings.TrimSpace(a.ID))
		if id == "" || taxAgencyIDs[id] {
			continue
		}
		taxAgencyIDs[id] = true
		existing.TaxAgencies = append(existing.TaxAgencies, a)
		st.AddedTaxAgencies++
	}
	salesTaxIDs := map[string]bool{}
	for _, t := range existing.SalesTaxes {
		salesTaxIDs[strings.ToUpper(strings.TrimSpace(t.ID))] = true
	}
	for _, t := range incoming.SalesTaxes {
		id := strings.ToUpper(strings.TrimSpace(t.ID))
		if id == "" || salesTaxIDs[id] {
			continue
		}
		salesTaxIDs[id] = true
		existing.SalesTaxes = append(existing.SalesTaxes, t)
		st.AddedSalesTaxes++
	}
	creditIDs := map[string]bool{}
	for _, m := range existing.CreditMemos {
		creditIDs[strings.ToUpper(strings.TrimSpace(m.ID))] = true
	}
	for _, m := range incoming.CreditMemos {
		id := strings.ToUpper(strings.TrimSpace(m.ID))
		if id == "" || creditIDs[id] {
			continue
		}
		creditIDs[id] = true
		existing.CreditMemos = append(existing.CreditMemos, m)
		st.AddedCreditMemos++
	}
	vendorCreditIDs := map[string]bool{}
	for _, m := range existing.VendorCreditMemos {
		vendorCreditIDs[strings.ToUpper(strings.TrimSpace(m.ID))] = true
	}
	for _, m := range incoming.VendorCreditMemos {
		id := strings.ToUpper(strings.TrimSpace(m.ID))
		if id == "" || vendorCreditIDs[id] {
			continue
		}
		vendorCreditIDs[id] = true
		existing.VendorCreditMemos = append(existing.VendorCreditMemos, m)
		st.AddedVendorCreditMemos++
	}
	// An entry's backup key is its identity: two imported rows that look the same
	// are two records when each has its own key, and a key alone decides a repeat.
	// Only keyless rows are matched by content, and only against the rows the
	// company already holds: the company's two identical rows absorb two imported
	// copies, a third is a new record. Rows are never matched within one import,
	// because a backup may legitimately hold a legacy duplicate pair.
	// A keyless import is matched by content against every row the company holds,
	// keyed or not, so an identical keyed row counts as already present. A keyed
	// import still matches only the browser-made rows, which is what the possible
	// duplicate report is about.
	previousEntries := append([]Entry(nil), existing.Entries...)
	keys := map[string]bool{}
	keylessFps := map[string]int{}
	keyedFps := map[string]int{}
	for _, e := range existing.Entries {
		fp := fingerprint(e)
		if key := entryKey(e); key != "" {
			keys[key] = true
			keyedFps[fp]++
			continue
		}
		keylessFps[fp]++
	}
	for _, e := range incoming.Entries {
		key := entryKey(e)
		fp := fingerprint(e)
		if key != "" {
			if keys[key] {
				st.SkippedEntries++
				continue
			}
			keys[key] = true
			// A browser-made row has no key, so a keyed import cannot be proven to
			// be the same record. Add it, but tell the browser it may be a duplicate.
			if n := keylessFps[fp]; n > 0 {
				keylessFps[fp] = n - 1
				if len(st.PossibleDuplicates) < 50 {
					amount := 0.0
					for _, l := range e.Lines {
						amount += l.Debit
					}
					st.PossibleDuplicates = append(st.PossibleDuplicates, PossibleDuplicate{Date: e.Date, Ref: e.Ref, Memo: e.Memo, Amount: amount})
				}
			}
			existing.Entries = append(existing.Entries, e)
			st.AddedEntries++
			continue
		}
		if n := keylessFps[fp]; n > 0 {
			keylessFps[fp] = n - 1
			st.SkippedEntries++
			continue
		}
		if n := keyedFps[fp]; n > 0 {
			keyedFps[fp] = n - 1
			st.SkippedEntries++
			continue
		}
		existing.Entries = append(existing.Entries, e)
		st.AddedEntries++
	}
	// Existing.Accounts now includes the imported chart, so a legacy entry naming a
	// newly imported account is not reported. Repeat imports skip stored rows.
	st.LegacyBadEntries, st.LegacyBadEntryRefs = reportInvalidEntries(incoming.Entries, previousEntries, existing.Accounts, maxLegacyBadRefs)
	return st
}

func entryKey(e Entry) string {
	key := strings.TrimSpace(e.Key)
	if key == "" {
		return ""
	}
	return "k:" + key
}

// fingerprint is the content identity of a keyless (imported) row. It covers every
// field the stored row carries, because a change to any of them (posted, void, a
// line's description or amount) changes a dated balance and must stay visible to
// the closed-period check and to the import duplicate match.
func fingerprint(e Entry) string {
	lines := make([]string, 0, len(e.Lines))
	for _, l := range e.Lines {
		lines = append(lines, strings.ToUpper(strings.TrimSpace(l.Account))+"|"+l.Desc+"|"+
			strconv.FormatFloat(l.Debit, 'f', 2, 64)+"|"+
			strconv.FormatFloat(l.Credit, 'f', 2, 64))
	}
	sort.Strings(lines)
	return "f:" + e.Date + "|" + e.Ref + "|" + e.Memo + "|" +
		strconv.FormatBool(e.Posted) + "|" + strconv.FormatBool(e.Void) + "|" + strings.Join(lines, ";")
}
