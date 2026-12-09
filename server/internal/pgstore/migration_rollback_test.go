package pgstore

import (
	"context"
	"errors"
	"sage/server/internal/auth"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

func TestSessionFamilyMigrationRollbackAndRetry(t *testing.T) {
	p := emptyTestPool(t)
	ctx := context.Background()
	oldSQL, err := migrationFS.ReadFile("migrations/0001_init.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := p.Exec(ctx, string(oldSQL)); err != nil {
		t.Fatal(err)
	}
	// The conflicting index makes the last statement of 0002 fail after its DDL and backfill.
	if _, err := p.Exec(ctx, `CREATE TABLE schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
		INSERT INTO schema_migrations (name) VALUES ('0001_init.sql');
		INSERT INTO sessions (token_hash, user_id, created_at, expires_at, revoked)
		VALUES ('legacy', 'user', '2026-01-01 UTC', '2026-02-01 UTC', true);
		CREATE INDEX sessions_family_idx ON sessions (user_id)`); err != nil {
		t.Fatal(err)
	}
	err = Migrate(ctx, p)
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "42P07" || pgErr.Message != `relation "sessions_family_idx" already exists` {
		t.Fatalf("expected conflicting index failure, got %v", err)
	}
	var column, function, trigger, record, legacy, conflict bool
	err = p.QueryRow(ctx, `SELECT
		EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sessions' AND column_name = 'family_id'),
		to_regprocedure('public.sessions_default_family()') IS NOT NULL,
		EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.sessions'::regclass AND tgname = 'sessions_default_family' AND NOT tgisinternal),
		EXISTS (SELECT 1 FROM schema_migrations WHERE name = '0002_session_family.sql'),
		(SELECT count(*) = 1 AND bool_and(token_hash = 'legacy' AND user_id = 'user' AND created_at = '2026-01-01 UTC'::timestamptz AND expires_at = '2026-02-01 UTC'::timestamptz AND revoked) FROM sessions),
		to_regclass('public.sessions_family_idx') IS NOT NULL`).Scan(&column, &function, &trigger, &record, &legacy, &conflict)
	if err != nil || column || function || trigger || record || !legacy || !conflict {
		t.Fatalf("rollback: column=%v function=%v trigger=%v record=%v legacy=%v conflict=%v err=%v", column, function, trigger, record, legacy, conflict, err)
	}
	if _, err := p.Exec(ctx, `DROP INDEX sessions_family_idx`); err != nil {
		t.Fatal(err)
	}
	if err := Migrate(ctx, p); err != nil {
		t.Fatalf("retry: %v", err)
	}
	var ok bool
	err = p.QueryRow(ctx, `SELECT
		(SELECT count(*) = 1 AND bool_and(family_id = 'legacy' AND user_id = 'user' AND created_at = '2026-01-01 UTC'::timestamptz AND expires_at = '2026-02-01 UTC'::timestamptz AND revoked) FROM sessions)
		AND (SELECT count(*) = 2 FROM schema_migrations WHERE name IN ('0001_init.sql', '0002_session_family.sql'))
		AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sessions' AND column_name = 'family_id' AND is_nullable = 'NO')
		AND to_regprocedure('public.sessions_default_family()') IS NOT NULL
		AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.sessions'::regclass AND tgname = 'sessions_default_family' AND NOT tgisinternal)
		AND EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'sessions_family_idx' AND indexdef LIKE '%(family_id)%')`).Scan(&ok)
	if err != nil || !ok {
		t.Fatalf("retry verification: ok=%v err=%v", ok, err)
	}
	if _, err := p.Exec(ctx, `INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES ('new', 'user', now(), now())`); err != nil {
		t.Fatal(err)
	}
	var family string
	if err := p.QueryRow(ctx, `SELECT family_id FROM sessions WHERE token_hash = 'new'`).Scan(&family); err != nil || family != "new" {
		t.Fatalf("trigger: family=%q err=%v", family, err)
	}
}

func TestSecurityEpochUpgradeAndRollback(t *testing.T) {
	p := emptyTestPool(t)
	ctx := context.Background()
	for _, name := range []string{"0001_init.sql", "0002_session_family.sql", "0003_auth_generation.sql"} {
		b, err := migrationFS.ReadFile("migrations/" + name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = p.Exec(ctx, string(b)); err != nil {
			t.Fatal(err)
		}
	}
	_, err := p.Exec(ctx, `CREATE TABLE schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
 INSERT INTO schema_migrations(name) VALUES ('0001_init.sql'),('0002_session_family.sql'),('0003_auth_generation.sql');
 INSERT INTO users(id,email,email_verified,password_hash,disabled) VALUES ('u','u@x.test',true,'',false);
 INSERT INTO oidc_states(state_hash,nonce,verifier,binding_hash,next,expires_at) VALUES ('legacy','n','v','b','/',now()+interval '1 hour');
 ALTER TABLE oidc_states ADD COLUMN security_epoch bigint`)
	if err != nil {
		t.Fatal(err)
	}
	if err = Migrate(ctx, p); err == nil {
		t.Fatal("expected migration failure")
	}
	var exists bool
	if err = p.QueryRow(ctx, `SELECT to_regclass('public.auth_security_epoch') IS NOT NULL`).Scan(&exists); err != nil || exists {
		t.Fatalf("migration did not roll back: %v %v", exists, err)
	}
	if _, err = p.Exec(ctx, `ALTER TABLE oidc_states DROP COLUMN security_epoch`); err != nil {
		t.Fatal(err)
	}
	if err = Migrate(ctx, p); err != nil {
		t.Fatal(err)
	}
	s := New(p)
	st, err := s.ConsumeOIDCState(ctx, "legacy", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if st.SecurityEpoch != 0 {
		t.Fatalf("legacy epoch: %d", st.SecurityEpoch)
	}
	err = s.CreateGoogleSession(ctx, auth.Session{UserID: "u", TokenHash: "legacy", CreatedAt: time.Now(), ExpiresAt: time.Now().Add(time.Hour)}, 0, st.SecurityEpoch)
	if !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("legacy session: %v", err)
	}
}

func TestSecurityEpochTransactionRollback(t *testing.T) {
	p := testPool(t)
	ctx := context.Background()
	s := New(p)
	if err := s.CreateUser(ctx, auth.User{ID: "u", Email: "u@x.test"}); err != nil {
		t.Fatal(err)
	}
	_, err := p.Exec(ctx, `CREATE FUNCTION reject_revoke() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected'; END $$;
 CREATE TRIGGER reject_revoke BEFORE UPDATE ON sessions FOR EACH ROW EXECUTE FUNCTION reject_revoke();
 INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES ('s','u',now(),now()+interval '1 hour')`)
	if err != nil {
		t.Fatal(err)
	}
	var before, after int64
	if err = p.QueryRow(ctx, `SELECT epoch FROM auth_security_epoch`).Scan(&before); err != nil {
		t.Fatal(err)
	}
	if err = s.ChangePassword(ctx, "u", "new"); err == nil {
		t.Fatal("expected rollback")
	}
	if err = p.QueryRow(ctx, `SELECT epoch FROM auth_security_epoch`).Scan(&after); err != nil || before != after {
		t.Fatalf("epoch rollback: %d %d %v", before, after, err)
	}
	u, err := s.UserByID(ctx, "u")
	if err != nil || u.PasswordHash != "" || u.AuthGeneration != 0 {
		t.Fatalf("user rollback: %+v %v", u, err)
	}
}

// Companies move from one owner to a shared workspace. The backfill picks the
// owner's lowest active admin workspace, else their lowest active workspace, and
// gives an owner with no active membership a personal workspace. The conflicting
// index makes the last statement fail so the whole migration must roll back.
func TestCompaniesTenantMigrationBackfillAndRollback(t *testing.T) {
	p := emptyTestPool(t)
	ctx := context.Background()
	for _, name := range []string{
		"0001_init.sql", "0002_session_family.sql", "0003_auth_generation.sql",
		"0004_security_epoch.sql", "0005_companies.sql", "0006_companies_deleted_at.sql",
		"0007_company_changes.sql",
	} {
		b, err := migrationFS.ReadFile("migrations/" + name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := p.Exec(ctx, string(b)); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := p.Exec(ctx, `CREATE TABLE schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
		INSERT INTO schema_migrations(name) VALUES ('0001_init.sql'),('0002_session_family.sql'),('0003_auth_generation.sql'),
			('0004_security_epoch.sql'),('0005_companies.sql'),('0006_companies_deleted_at.sql'),('0007_company_changes.sql');
		INSERT INTO users(id,email) VALUES ('u-admin','admin@x.test'),('u-member','member@x.test'),('u-none','none@x.test');
		INSERT INTO memberships(user_id,tenant_id,role,active) VALUES
			('u-admin','t2','admin',true),('u-admin','t1','admin',true),('u-admin','t0','member',true),
			('u-member','tm','member',true),('u-member','t-off','member',false);
		INSERT INTO companies(id,owner_user_id,name,data) VALUES
			('c-admin','u-admin','Admin Co','{}'),('c-member','u-member','Member Co','{}'),('c-none','u-none','Lone Co','{}');
		CREATE INDEX companies_tenant_updated ON companies (name)`); err != nil {
		t.Fatal(err)
	}
	if err := Migrate(ctx, p); err == nil {
		t.Fatal("expected the conflicting index to fail the migration")
	}
	var column, applied, personal, companies int
	if err := p.QueryRow(ctx, `SELECT
		(SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'companies' AND column_name = 'tenant_id'),
		(SELECT count(*) FROM schema_migrations WHERE name = '0008_companies_tenant.sql'),
		(SELECT count(*) FROM memberships WHERE user_id = 'u-none'),
		(SELECT count(*) FROM companies)`).Scan(&column, &applied, &personal, &companies); err != nil {
		t.Fatal(err)
	}
	if column != 0 || applied != 0 || personal != 0 || companies != 3 {
		t.Fatalf("rollback: column=%d applied=%d personal=%d companies=%d", column, applied, personal, companies)
	}
	if _, err := p.Exec(ctx, `DROP INDEX companies_tenant_updated`); err != nil {
		t.Fatal(err)
	}
	if err := Migrate(ctx, p); err != nil {
		t.Fatalf("retry: %v", err)
	}
	var adminTenant, memberTenant, noneTenant, noneRole string
	var noneActive, notNull, index bool
	if err := p.QueryRow(ctx, `SELECT
		(SELECT tenant_id FROM companies WHERE id = 'c-admin'),
		(SELECT tenant_id FROM companies WHERE id = 'c-member'),
		(SELECT c.tenant_id FROM companies c WHERE c.id = 'c-none'),
		(SELECT m.role FROM memberships m WHERE m.user_id = 'u-none' AND m.tenant_id = 'personal-u-none'),
		(SELECT m.active FROM memberships m WHERE m.user_id = 'u-none' AND m.tenant_id = 'personal-u-none'),
		(SELECT is_nullable = 'NO' FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'companies' AND column_name = 'tenant_id'),
		EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'companies_tenant_updated' AND indexdef LIKE '%(tenant_id, updated_at DESC)%')`).
		Scan(&adminTenant, &memberTenant, &noneTenant, &noneRole, &noneActive, &notNull, &index); err != nil {
		t.Fatal(err)
	}
	if adminTenant != "t1" || memberTenant != "tm" || noneTenant != "personal-u-none" || noneRole != "admin" || !noneActive || !notNull || !index {
		t.Fatalf("backfill: admin=%q member=%q none=%q role=%q active=%v notNull=%v index=%v",
			adminTenant, memberTenant, noneTenant, noneRole, noneActive, notNull, index)
	}
}
