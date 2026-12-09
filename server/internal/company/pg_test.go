package company

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"sage/server/internal/auth"
	"sage/server/internal/pgstore"
)

// One throwaway container per test run, bound to 127.0.0.1 on a random port, removed at exit.
// No docker (or no image, or container failure) => Postgres tests skip. The image is never pulled:
// set SAGE_TEST_PG_IMAGE to override the default.
var (
	pgOnce sync.Once
	pgDSN  string
	pgWhy  string
	pgName string
)

func TestMain(m *testing.M) {
	code := m.Run()
	if pgName != "" {
		_ = exec.Command("docker", "rm", "-f", "-v", pgName).Run()
	}
	os.Exit(code)
}

func startPG() {
	image := os.Getenv("SAGE_TEST_PG_IMAGE")
	if image == "" {
		image = "postgres:16"
	}
	if _, err := exec.LookPath("docker"); err != nil {
		pgWhy = "docker not installed"
		return
	}
	if out, err := exec.Command("docker", "image", "inspect", image).CombinedOutput(); err != nil {
		pgWhy = "docker unavailable or image missing: " + strings.TrimSpace(string(out))
		return
	}
	pgName = fmt.Sprintf("sage-company-pgtest-%d", os.Getpid())
	out, err := exec.Command("docker", "run", "-d", "--rm", "--pull=never", "--name", pgName, "-p", "127.0.0.1::5432",
		"-e", "POSTGRES_PASSWORD=test", "-e", "POSTGRES_DB=sage", image,
		"-c", "fsync=off", "-c", "max_connections=200").CombinedOutput()
	if err != nil {
		pgName = ""
		pgWhy = "cannot start container: " + strings.TrimSpace(string(out))
		return
	}
	pout, err := exec.Command("docker", "port", pgName, "5432/tcp").Output()
	if err != nil {
		pgWhy = "cannot find port"
		return
	}
	line := strings.TrimSpace(strings.SplitN(string(pout), "\n", 2)[0])
	i := strings.LastIndex(line, ":")
	if i < 0 {
		pgWhy = "bad port output"
		return
	}
	dsn := "postgres://postgres:test@127.0.0.1:" + line[i+1:] + "/sage?sslmode=disable"
	deadline := time.Now().Add(60 * time.Second)
	for time.Now().Before(deadline) {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		p, err := pgxpool.New(ctx, dsn)
		if err == nil {
			err = p.Ping(ctx)
			p.Close()
		}
		cancel()
		if err == nil {
			// The official image restarts once after init; require two good pings in a row.
			time.Sleep(1500 * time.Millisecond)
			ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
			p, err := pgxpool.New(ctx, dsn)
			if err == nil {
				err = p.Ping(ctx)
				p.Close()
			}
			cancel()
			if err == nil {
				pgDSN = dsn
				return
			}
		}
		time.Sleep(300 * time.Millisecond)
	}
	pgWhy = "postgres did not become ready"
}

// testPG returns a store on a fresh migrated database. The two owner rows satisfy the FK.
func testPG(t *testing.T) *PG {
	t.Helper()
	pgOnce.Do(startPG)
	if pgDSN == "" {
		t.Skip("postgres unavailable: " + pgWhy)
	}
	ctx := context.Background()
	admin, err := pgxpool.New(ctx, pgDSN)
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close()
	db := fmt.Sprintf("c_%d", time.Now().UnixNano())
	if _, err := admin.Exec(ctx, "CREATE DATABASE "+db); err != nil {
		t.Fatal(err)
	}
	cfg, _ := pgxpool.ParseConfig(strings.Replace(pgDSN, "/sage?", "/"+db+"?", 1))
	p, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(p.Close)
	if err := pgstore.Migrate(ctx, p); err != nil {
		t.Fatal(err)
	}
	if _, err := p.Exec(ctx, `INSERT INTO users (id, email) VALUES ('owner-a','a@example.test'), ('owner-b','b@example.test')`); err != nil {
		t.Fatal(err)
	}
	return New(p)
}

func TestPGCompanyLifecycle(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	doc := Doc{
		Company:  "Test Co",
		Accounts: []Account{{ID: "1000", Desc: "Cash"}, {ID: "3000", Desc: "Equity"}},
		Entries: []Entry{
			{Key: "guid-1", Date: "2026-01-01", Ref: "JE-1", Lines: []Line{
				{Account: "1000", Debit: 10}, {Account: "3000", Credit: 10},
			}},
			{Key: "guid-2", Date: "2026-01-02", Ref: "JE-2", Lines: []Line{
				{Account: "1000", Debit: 5}, {Account: "3000", Credit: 5},
			}},
		},
	}
	sum, err := s.Create(ctx, acc("owner-a"), "owner-a", doc)
	if err != nil {
		t.Fatal(err)
	}
	if len(sum.ID) != 32 || sum.Name != doc.Company || sum.Accounts != 2 || sum.Entries != 2 || sum.UpdatedAt.IsZero() {
		t.Fatalf("unexpected summary: id len=%d name=%q accounts=%d entries=%d", len(sum.ID), sum.Name, sum.Accounts, sum.Entries)
	}

	list, err := s.List(ctx, acc("owner-a"))
	if err != nil || len(list) != 1 || list[0].ID != sum.ID || list[0].Accounts != 2 || list[0].Entries != 2 {
		t.Fatalf("list: %d rows, err=%v", len(list), err)
	}
	if list[0].CreatedAt == nil || list[0].CreatedAt.IsZero() {
		t.Fatalf("list summary is missing createdAt: %+v", list[0])
	}
	if other, err := s.List(ctx, acc("owner-b")); err != nil || len(other) != 0 {
		t.Fatalf("other owner list: %d rows, err=%v", len(other), err)
	}

	got, err := s.Get(ctx, acc("owner-a"), sum.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Company != doc.Company || len(got.Accounts) != 2 || len(got.Entries) != 2 {
		t.Fatalf("get: company=%q accounts=%d entries=%d", got.Company, len(got.Accounts), len(got.Entries))
	}
	if _, err := s.Get(ctx, acc("owner-b"), sum.ID); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("other owner get: %v", err)
	}

	incoming := Doc{
		Company:  "Ignored Name",
		Accounts: []Account{{ID: " 1000 ", Desc: "duplicate"}, {ID: "4000", Desc: "Revenue"}},
		Entries: []Entry{
			{Key: "guid-2", Date: "2026-01-02", Ref: "JE-2", Lines: []Line{
				{Account: "1000", Debit: 5}, {Account: "3000", Credit: 5},
			}},
			{Key: "guid-3", Date: "2026-01-03", Ref: "JE-3", Lines: []Line{
				{Account: "1000", Debit: 7}, {Account: "4000", Credit: 7},
			}},
		},
	}
	merged, stats, err := s.Merge(ctx, acc("owner-a"), sum.ID, incoming)
	if err != nil {
		t.Fatal(err)
	}
	if stats.AddedAccounts != 1 || stats.AddedEntries != 1 || stats.SkippedEntries != 1 {
		t.Fatalf("first merge: %+v", stats)
	}
	if merged.Company != doc.Company || len(merged.Accounts) != 3 || len(merged.Entries) != 3 {
		t.Fatalf("first merge: company=%q accounts=%d entries=%d", merged.Company, len(merged.Accounts), len(merged.Entries))
	}

	again, stats, err := s.Merge(ctx, acc("owner-a"), sum.ID, incoming)
	if err != nil {
		t.Fatal(err)
	}
	if stats.AddedAccounts != 0 || stats.AddedEntries != 0 || stats.SkippedEntries != 2 {
		t.Fatalf("second merge: %+v", stats)
	}
	if len(again.Accounts) != 3 || len(again.Entries) != 3 {
		t.Fatalf("second merge grew the document: accounts=%d entries=%d", len(again.Accounts), len(again.Entries))
	}

	got, err = s.Get(ctx, acc("owner-a"), sum.ID)
	if err != nil || len(got.Accounts) != 3 || len(got.Entries) != 3 {
		t.Fatalf("get after merge: accounts=%d err=%v", len(got.Accounts), err)
	}
	missing := "00000000000000000000000000000000"
	if _, _, err := s.Merge(ctx, acc("owner-a"), missing, incoming); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("merge missing: %v", err)
	}
	if _, _, err := s.Merge(ctx, acc("owner-b"), sum.ID, incoming); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("merge other owner: %v", err)
	}
	if _, err := s.Create(ctx, acc("owner-a"), "owner-a", Doc{}); err == nil {
		t.Fatal("empty company name accepted")
	}
}

func TestPGCompanyUpdate(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	doc := Doc{
		Company:  "Synthetic Co-110126",
		Accounts: []Account{{ID: "1000", Desc: "Cash"}, {ID: "3000", Desc: "Equity"}},
		Entries: []Entry{{Key: "guid-1", Date: "2026-01-01", Ref: "JE-1", Lines: []Line{
			{Account: "1000", Debit: 10}, {Account: "3000", Credit: 10},
		}}},
	}
	created, err := s.Create(ctx, acc("owner-a"), "owner-a", doc)
	if err != nil {
		t.Fatal(err)
	}

	upd, err := s.Update(ctx, acc("owner-a"), created.ID, Doc{Company: "  Synthetic Co  ", CompanyInfo: &CompanyInfo{
		Name: "Synthetic Co", Address: "1 Synthetic Way", City: "Synthetic City", ST: "ST", Zip: "00000",
		Country: "United States", Phone: "(555) 000-0000", FormOfBusiness: "Corporation",
	}})
	if err != nil {
		t.Fatal(err)
	}
	if upd.ID != created.ID || upd.Name != "Synthetic Co" || upd.Accounts != 2 || upd.Entries != 1 {
		t.Fatalf("update summary: %+v", upd)
	}
	if upd.UpdatedAt.IsZero() || upd.UpdatedAt.Before(created.UpdatedAt) {
		t.Fatalf("updatedAt did not move: created=%v updated=%v", created.UpdatedAt, upd.UpdatedAt)
	}

	// The rename must show in the list the Open dialog reads, before any Get.
	list, err := s.List(ctx, acc("owner-a"))
	if err != nil || len(list) != 1 || list[0].Name != "Synthetic Co" {
		t.Fatalf("list after rename: %+v err=%v", list, err)
	}

	// Sections the editor never loaded are preserved, and the form fields are stored.
	got, err := s.Get(ctx, acc("owner-a"), created.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Company != "Synthetic Co" || len(got.Accounts) != 2 || len(got.Entries) != 1 {
		t.Fatalf("get after update: company=%q accounts=%d entries=%d", got.Company, len(got.Accounts), len(got.Entries))
	}
	if got.CompanyInfo == nil || got.CompanyInfo.City != "Synthetic City" || got.CompanyInfo.FormOfBusiness != "Corporation" || got.CompanyInfo.Name != "Synthetic Co" {
		t.Fatalf("company info: %+v", got.CompanyInfo)
	}

	if _, err := s.Update(ctx, acc("owner-b"), created.ID, Doc{Company: "Hijack"}); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("other owner update: %v", err)
	}
	if _, err := s.Update(ctx, acc("owner-a"), "00000000000000000000000000000000", Doc{Company: "Gone"}); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("missing update: %v", err)
	}
	for _, bad := range []Doc{{Company: ""}, {Company: "   "}, {Company: strings.Repeat("x", 121)}} {
		if _, err := s.Update(ctx, acc("owner-a"), created.ID, bad); err == nil {
			t.Fatalf("bad name accepted: %q", bad.Company)
		}
	}
	if again, err := s.Get(ctx, acc("owner-a"), created.ID); err != nil || again.Company != "Synthetic Co" {
		t.Fatalf("rejected update changed the name: %q err=%v", again.Company, err)
	}

	// Duplicate names are allowed: names are labels, not keys.
	second, err := s.Create(ctx, acc("owner-a"), "owner-a", Doc{Company: "Other", Accounts: []Account{}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Update(ctx, acc("owner-a"), second.ID, Doc{Company: "Synthetic Co"}); err != nil {
		t.Fatalf("duplicate name rejected: %v", err)
	}
	list, err = s.List(ctx, acc("owner-a"))
	if err != nil || len(list) != 2 {
		t.Fatalf("duplicate names: %d rows err=%v", len(list), err)
	}
}

func TestPGSaveRecordsRoundTrip(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	created, err := s.Create(ctx, acc("owner-a"), "owner-a", Doc{Company: "Synthetic Co", Accounts: []Account{{ID: "1000", Desc: "Cash"}}})
	if err != nil {
		t.Fatal(err)
	}
	in := RecordsDoc{
		Employees:         &[]Employee{{ID: "E9", Name: "Synthetic Rep", Kind: "Sales Rep", Commission: 7.5, Inactive: true}},
		SalesTaxes:        &[]SalesTax{{ID: "T1", Name: "Tax", Rate: 7.125, Agencies: []string{"A1"}, Inactive: true}},
		TaxAgencies:       &[]TaxAgency{{ID: "A1", Name: "Agency", Rate: 7.125, Account: "1000"}},
		CreditMemos:       &[]CreditMemo{{ID: "CM001", Customer: "C1", Date: "2026-12-05", CreditNo: "CM001", Lines: []DocLine{{Item: "I1", Qty: 1.5, Price: 0.01}}, AppliedTo: "INV1"}},
		VendorCreditMemos: &[]VendorCreditMemo{{ID: "VCM001", Vendor: "V1", Date: "2026-12-05", CreditNo: "VCM001", Lines: []DocLine{{Item: "I1", Qty: 2, Price: 30}}}},
		Entries:           &[]Entry{{Date: "2026-12-05", Ref: "CM001", Posted: true, Lines: []Line{{Account: "1000", Debit: 1}, {Account: "1000", Credit: 1}}}},
		Records:           map[string]json.RawMessage{"sales.invoices": json.RawMessage(`[{"id":"INV1","credits":[{"id":"CM001","amount":25}]}]`)},
	}
	if _, err := s.SaveRecords(ctx, acc("owner-b"), created.ID, in); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("other owner: %v", err)
	}
	sum, err := s.SaveRecords(ctx, acc("owner-a"), created.ID, in)
	if err != nil || sum.Entries != 1 || sum.Accounts != 1 {
		t.Fatalf("save: %+v %v", sum, err)
	}
	got, err := s.Get(ctx, acc("owner-a"), created.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Employees) != 1 || got.Employees[0].Commission != 7.5 || !got.Employees[0].Inactive ||
		len(got.SalesTaxes) != 1 || !got.SalesTaxes[0].Inactive || len(got.TaxAgencies) != 1 ||
		len(got.CreditMemos) != 1 || got.CreditMemos[0].Lines[0].Qty != 1.5 || got.CreditMemos[0].AppliedTo != "INV1" ||
		len(got.VendorCreditMemos) != 1 || len(got.Entries) != 1 || len(got.Accounts) != 1 {
		t.Fatalf("round trip: %+v", got)
	}
	var invoices []struct {
		Credits []struct{ Amount float64 } `json:"credits"`
	}
	if err := json.Unmarshal(got.Records["sales.invoices"], &invoices); err != nil || len(invoices) != 1 || invoices[0].Credits[0].Amount != 25 {
		t.Fatalf("applied amount did not survive: %s %v", got.Records["sales.invoices"], err)
	}
	if _, err := s.SaveRecords(ctx, acc("owner-a"), created.ID, RecordsDoc{Records: map[string]json.RawMessage{"nope": json.RawMessage(`[]`)}}); err == nil {
		t.Fatal("unknown record list accepted")
	}
}

// Card 250: a hard delete removes the row for its owner only, a repeat or another
// owner's delete is ErrNotFound, and a late save cannot recreate the deleted row.
func TestPGCompanyDelete(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	sum, err := s.Create(ctx, acc("owner-a"), "owner-a", Doc{Company: "Synthetic Del Co", Accounts: []Account{{ID: "1000"}}, Entries: []Entry{}})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Delete(ctx, acc("owner-b"), sum.ID); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("other owner delete: %v, want ErrNotFound", err)
	}
	if _, err := s.Get(ctx, acc("owner-a"), sum.ID); err != nil {
		t.Fatalf("company gone after other owner's delete: %v", err)
	}
	if err := s.Delete(ctx, acc("owner-a"), sum.ID); err != nil {
		t.Fatalf("delete: %v", err)
	}
	if _, err := s.Get(ctx, acc("owner-a"), sum.ID); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("get after delete: %v, want ErrNotFound", err)
	}
	if err := s.Delete(ctx, acc("owner-a"), sum.ID); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("repeat delete: %v, want ErrNotFound", err)
	}
	// A pending autosave that arrives after the delete must not resurrect the row.
	if _, err := s.SaveRecords(ctx, acc("owner-a"), sum.ID, RecordsDoc{Entries: &[]Entry{}}); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("late autosave after delete: %v, want ErrNotFound", err)
	}
	if _, err := s.Update(ctx, acc("owner-a"), sum.ID, Doc{Company: "Ghost"}); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("late rename after delete: %v, want ErrNotFound", err)
	}
	list, err := s.List(ctx, acc("owner-a"))
	if err != nil || len(list) != 0 {
		t.Fatalf("list after delete: %+v err=%v", list, err)
	}
}

// A company lives in a workspace: admin and member can work on it, only admin can
// delete or restore, and a user outside the workspace gets ErrNotFound everywhere.
func TestPGTenantSharing(t *testing.T) {
	s := testPG(t)
	ctx := context.Background()
	adminA := Access{UserID: "owner-a", Tenants: map[string]string{"ws-shared": auth.RoleAdmin}}
	memberB := Access{UserID: "owner-b", Tenants: map[string]string{"ws-shared": auth.RoleMember}}
	outsider := Access{UserID: "outsider-c", Tenants: map[string]string{"ws-other": auth.RoleAdmin}}

	created, err := s.Create(ctx, adminA, "ws-shared", Doc{Company: "Shared Co", Accounts: []Account{{ID: "1000"}}})
	if err != nil {
		t.Fatal(err)
	}
	if created.TenantID != "ws-shared" {
		t.Fatalf("summary tenant: %+v", created)
	}
	if _, err := s.Create(ctx, memberB, "ws-other", Doc{Company: "Wrong"}); !errors.Is(err, ErrBadTenant) {
		t.Fatalf("create into foreign workspace: %v", err)
	}

	if list, err := s.List(ctx, memberB); err != nil || len(list) != 1 || list[0].ID != created.ID {
		t.Fatalf("member list: %+v %v", list, err)
	}
	if _, err := s.Get(ctx, memberB, created.ID); err != nil {
		t.Fatalf("member get: %v", err)
	}
	rev := created.Rev
	if _, err := s.SaveRecords(ctx, memberB, created.ID, RecordsDoc{Rev: &rev, Customers: &[]Party{{ID: "C1", Name: "One"}}}); err != nil {
		t.Fatalf("member save: %v", err)
	}
	if _, err := s.Update(ctx, memberB, created.ID, Doc{Company: "Shared Co Renamed", CompanyInfo: &CompanyInfo{Name: "Shared Co Renamed"}}); err != nil {
		t.Fatalf("member update: %v", err)
	}
	if _, _, err := s.Merge(ctx, memberB, created.ID, Doc{Company: "Import", Accounts: []Account{{ID: "2000"}}}); err != nil {
		t.Fatalf("member import: %v", err)
	}
	if _, err := s.Get(ctx, memberB, created.ID); err != nil {
		t.Fatalf("member get after writes: %v", err)
	}

	// History names the member who edited, not the company's creator or tenant.
	rows, err := s.ListChanges(ctx, adminA, created.ID, 200, 0)
	if err != nil {
		t.Fatal(err)
	}
	editorSeen := false
	for _, c := range rows {
		if c.Action == "update" && c.Section == "company" && c.UserID == "owner-b" {
			editorSeen = true
		}
	}
	if !editorSeen {
		t.Fatalf("history did not record the member editor: %+v", rows)
	}

	// A user outside the workspace sees nothing on any path.
	if list, err := s.List(ctx, outsider); err != nil || len(list) != 0 {
		t.Fatalf("outsider list: %+v %v", list, err)
	}
	fresh := int64(0)
	if _, err := s.Get(ctx, outsider, created.ID); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("outsider get: %v", err)
	}
	if _, err := s.Update(ctx, outsider, created.ID, Doc{Company: "Hijack"}); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("outsider update: %v", err)
	}
	if _, err := s.SaveRecords(ctx, outsider, created.ID, RecordsDoc{Rev: &fresh}); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("outsider save: %v", err)
	}
	if _, _, err := s.Merge(ctx, outsider, created.ID, Doc{Company: "Hijack"}); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("outsider import: %v", err)
	}
	if _, err := s.ListChanges(ctx, outsider, created.ID, 50, 0); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("outsider history: %v", err)
	}
	if err := s.Delete(ctx, outsider, created.ID); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("outsider delete: %v", err)
	}
	if _, err := s.Restore(ctx, outsider, created.ID); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("outsider restore: %v", err)
	}

	// A plain member cannot delete or restore; an admin can.
	if err := s.Delete(ctx, memberB, created.ID); !errors.Is(err, ErrForbiddenRole) {
		t.Fatalf("member delete: %v", err)
	}
	if err := s.Delete(ctx, adminA, created.ID); err != nil {
		t.Fatalf("admin delete: %v", err)
	}
	if _, err := s.Restore(ctx, memberB, created.ID); !errors.Is(err, ErrForbiddenRole) {
		t.Fatalf("member restore: %v", err)
	}
	if list, err := s.ListDeleted(ctx, memberB); err != nil || len(list) != 0 {
		t.Fatalf("member deleted list: %+v %v", list, err)
	}
	if list, err := s.ListDeleted(ctx, adminA); err != nil || len(list) != 1 || list[0].ID != created.ID {
		t.Fatalf("admin deleted list: %+v %v", list, err)
	}
	if _, err := s.Restore(ctx, adminA, created.ID); err != nil {
		t.Fatalf("admin restore: %v", err)
	}

	// A removed membership loses access on the very next call.
	removed := Access{UserID: "owner-b", Tenants: map[string]string{}}
	if _, err := s.Get(ctx, removed, created.ID); !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("removed member get: %v", err)
	}
}
