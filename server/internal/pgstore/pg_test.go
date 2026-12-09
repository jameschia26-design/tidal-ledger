package pgstore

import (
	"context"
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
	"sage/server/internal/auth/storetest"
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
	pgName = fmt.Sprintf("sage-pgtest-%d", os.Getpid())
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

func testPool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	p := emptyTestPool(t)
	if err := Migrate(context.Background(), p); err != nil {
		t.Fatal(err)
	}
	return p
}

func emptyTestPool(t *testing.T) *pgxpool.Pool {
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
	// A fresh database per test keeps subtests independent.
	db := fmt.Sprintf("t_%d", time.Now().UnixNano())
	if _, err := admin.Exec(ctx, "CREATE DATABASE "+db); err != nil {
		t.Fatal(err)
	}
	cfg, _ := pgxpool.ParseConfig(strings.Replace(pgDSN, "/sage?", "/"+db+"?", 1))
	cfg.MaxConns = 64
	p, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(p.Close)
	return p
}

func TestPostgresStoreContract(t *testing.T) {
	storetest.Run(t, func(t *testing.T) auth.Store { return New(testPool(t)) })
}

func TestMigrateIdempotentAndConcurrent(t *testing.T) {
	p := testPool(t)
	ctx := context.Background()
	var wg sync.WaitGroup
	for range 5 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := Migrate(ctx, p); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	var n int
	if err := p.QueryRow(ctx, `SELECT count(*) FROM schema_migrations`).Scan(&n); err != nil || n != 7 {
		t.Fatalf("n=%d err=%v", n, err)
	}
}

func TestEvictRemovesOnlyDeadRows(t *testing.T) {
	p := testPool(t)
	s := New(p)
	ctx := context.Background()
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	count := func(table string) (n int) {
		if err := p.QueryRow(ctx, "SELECT count(*) FROM "+table).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return
	}
	// Rate: one elapsed window, one live.
	s.RateHit(ctx, "dead", time.Minute, now.Add(-2*time.Minute))
	s.RateHit(ctx, "live", time.Minute, now)
	// OIDC state: one expired, one live.
	s.PutOIDCState(ctx, auth.OIDCState{StateHash: "dead", ExpiresAt: now.Add(-time.Second)})
	s.PutOIDCState(ctx, auth.OIDCState{StateHash: "live", ExpiresAt: now.Add(time.Minute)})
	// Challenges.
	s.PutChallenge(ctx, auth.Challenge{ID: "dead", UserID: "a", Purpose: "login", ExpiresAt: now.Add(-time.Second)})
	s.PutChallenge(ctx, auth.Challenge{ID: "live", UserID: "b", Purpose: "login", ExpiresAt: now.Add(time.Minute)})
	// Sessions: long dead, recently expired (kept a day), live.
	s.CreateSession(ctx, auth.Session{TokenHash: "old", ExpiresAt: now.Add(-48 * time.Hour)})
	s.CreateSession(ctx, auth.Session{TokenHash: "recent", ExpiresAt: now.Add(-time.Hour)})
	s.CreateSession(ctx, auth.Session{TokenHash: "live", ExpiresAt: now.Add(time.Hour)})
	if err := s.Evict(ctx, now); err != nil {
		t.Fatal(err)
	}
	for _, tb := range []string{"rate_limits", "oidc_states", "challenges"} {
		if n := count(tb); n != 1 {
			t.Errorf("%s: %d rows left, want 1", tb, n)
		}
	}
	if n := count("sessions"); n != 2 {
		t.Errorf("sessions: %d rows left, want 2", n)
	}
	var key string
	p.QueryRow(ctx, `SELECT key FROM rate_limits`).Scan(&key)
	if key != "live" {
		t.Errorf("kept %q", key)
	}
}

func TestPasswordChangeRollback(t *testing.T) {
	for _, table := range []string{"challenges", "sessions"} {
		t.Run(table, func(t *testing.T) {
			p := testPool(t)
			s := New(p)
			ctx := context.Background()
			now := time.Now()
			if err := s.CreateUser(ctx, auth.User{ID: "u", Email: "u@example.test", PasswordHash: "old"}); err != nil {
				t.Fatal(err)
			}
			if err := s.CreateSession(ctx, auth.Session{TokenHash: "s", UserID: "u", CreatedAt: now, ExpiresAt: now.Add(time.Hour)}); err != nil {
				t.Fatal(err)
			}
			if err := s.PutPasswordChallenge(ctx, auth.Challenge{ID: "c", UserID: "u", Purpose: "login", ExpiresAt: now.Add(time.Hour)}, "old", 0); err != nil {
				t.Fatal(err)
			}
			if _, err := p.Exec(ctx, `CREATE FUNCTION fail_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected'; END $$`); err != nil {
				t.Fatal(err)
			}
			event := "DELETE"
			if table == "sessions" {
				event = "UPDATE"
			}
			if _, err := p.Exec(ctx, `CREATE TRIGGER fail_change BEFORE `+event+` ON `+table+` FOR EACH ROW EXECUTE FUNCTION fail_change()`); err != nil {
				t.Fatal(err)
			}
			if err := s.ChangePassword(ctx, "u", "new"); err == nil {
				t.Fatal("expected failure")
			}
			u, err := s.UserByID(ctx, "u")
			if err != nil || u.PasswordHash != "old" {
				t.Fatalf("user=%+v err=%v", u, err)
			}
			sess, err := s.SessionByHash(ctx, "s")
			if err != nil || sess.Revoked {
				t.Fatalf("session=%+v err=%v", sess, err)
			}
			if _, err := s.BeginChallengeAttempt(ctx, "c", now, 5); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func TestAcceptRotationRollback(t *testing.T) {
	for _, table := range []string{"memberships", "invitations"} {
		t.Run(table, func(t *testing.T) {
			p := testPool(t)
			s := New(p)
			ctx := context.Background()
			now := time.Now()
			if err := s.CreateUser(ctx, auth.User{ID: "u", Email: "u@example.test", EmailVerified: true}); err != nil {
				t.Fatal(err)
			}
			if err := s.CreateSession(ctx, auth.Session{TokenHash: "old", UserID: "u", CreatedAt: now, ExpiresAt: now.Add(time.Hour)}); err != nil {
				t.Fatal(err)
			}
			if err := s.CreateInvitation(ctx, auth.Invitation{ID: "i", TenantID: "t", Email: "u@example.test", Role: "member", ExpiresAt: now.Add(time.Hour)}); err != nil {
				t.Fatal(err)
			}
			if _, err := p.Exec(ctx, `CREATE FUNCTION fail_accept() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected'; END $$`); err != nil {
				t.Fatal(err)
			}
			event := "INSERT"
			if table == "invitations" {
				event = "UPDATE"
			}
			if _, err := p.Exec(ctx, `CREATE TRIGGER fail_accept BEFORE `+event+` ON `+table+` FOR EACH ROW EXECUTE FUNCTION fail_accept()`); err != nil {
				t.Fatal(err)
			}
			if _, err := s.AcceptInvitationAndRotate(ctx, "i", "u", "old", "new", now); err == nil {
				t.Fatal("expected failure")
			}
			old, err := s.SessionByHash(ctx, "old")
			if err != nil || old.Revoked {
				t.Fatalf("old session: %+v %v", old, err)
			}
			if _, err := s.SessionByHash(ctx, "new"); !errors.Is(err, auth.ErrNotFound) {
				t.Fatalf("replacement: %v", err)
			}
			if _, err := s.Membership(ctx, "u", "t"); !errors.Is(err, auth.ErrNotFound) {
				t.Fatalf("membership: %v", err)
			}
			inv, err := s.InvitationByID(ctx, "i")
			if err != nil || inv.Accepted {
				t.Fatalf("invitation: %+v %v", inv, err)
			}
		})
	}
}

func TestSessionFamilyMigrationWaitsForLegacyWriter(t *testing.T) {
	p := emptyTestPool(t)
	ctx := context.Background()
	oldSQL, err := migrationFS.ReadFile("migrations/0001_init.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := p.Exec(ctx, string(oldSQL)); err != nil {
		t.Fatal(err)
	}
	if _, err := p.Exec(ctx, `CREATE TABLE schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
		INSERT INTO schema_migrations (name) VALUES ('0001_init.sql')`); err != nil {
		t.Fatal(err)
	}
	tx, err := p.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES ('inflight', 'u', now(), now())`); err != nil {
		t.Fatal(err)
	}
	waitCtx, cancel := context.WithTimeout(ctx, 300*time.Millisecond)
	defer cancel()
	if err := Migrate(waitCtx, p); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("migration should wait for legacy writer: %v", err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if err := Migrate(ctx, p); err != nil {
		t.Fatal(err)
	}
	var family string
	if err := p.QueryRow(ctx, `SELECT family_id FROM sessions WHERE token_hash = 'inflight'`).Scan(&family); err != nil || family != "inflight" {
		t.Fatalf("in-flight session family=%q err=%v", family, err)
	}
}

func TestSessionFamilyUpgrade(t *testing.T) {
	p := emptyTestPool(t)
	ctx := context.Background()
	oldSQL, err := migrationFS.ReadFile("migrations/0001_init.sql")
	if err != nil {
		t.Fatal(err)
	}
	// Recreate the state left by the original migration runner, before 0002 exists.
	if _, err := p.Exec(ctx, string(oldSQL)); err != nil {
		t.Fatal(err)
	}
	if _, err := p.Exec(ctx, `CREATE TABLE schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
		INSERT INTO schema_migrations (name) VALUES ('0001_init.sql')`); err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	if _, err := p.Exec(ctx, `INSERT INTO users (id, email, email_verified, password_hash, disabled) VALUES
		('u1', 'one@example.test', true, 'hash1', false), ('u2', 'two@example.test', false, 'hash2', true)`); err != nil {
		t.Fatal(err)
	}
	if _, err := p.Exec(ctx, `INSERT INTO sessions (token_hash, user_id, created_at, expires_at, revoked) VALUES
		('live', 'u1', $1, $2, false), ('other', 'u1', $1, $2, false),
		('revoked', 'u2', $1, $2, true), ('expired', 'u2', $1, $1, false)`, now, now.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	if err := Migrate(ctx, p); err != nil {
		t.Fatal(err)
	}
	var migrations int
	if err := p.QueryRow(ctx, `SELECT count(*) FROM schema_migrations WHERE name IN ('0001_init.sql', '0002_session_family.sql')`).Scan(&migrations); err != nil || migrations != 2 {
		t.Fatalf("migration records: %d, %v", migrations, err)
	}
	var usersOK bool
	if err := p.QueryRow(ctx, `SELECT count(*) = 2 AND bool_and(
		(id = 'u1' AND email = 'one@example.test' AND email_verified AND password_hash = 'hash1' AND NOT disabled) OR
		(id = 'u2' AND email = 'two@example.test' AND NOT email_verified AND password_hash = 'hash2' AND disabled)) FROM users`).Scan(&usersOK); err != nil || !usersOK {
		t.Fatalf("users changed: ok=%v err=%v", usersOK, err)
	}
	checkSession := func(hash, user, family string, expires time.Time, revoked bool) {
		t.Helper()
		var gotUser, gotFamily string
		var created, gotExpires time.Time
		var gotRevoked bool
		err := p.QueryRow(ctx, `SELECT user_id, family_id, created_at, expires_at, revoked FROM sessions WHERE token_hash = $1`, hash).
			Scan(&gotUser, &gotFamily, &created, &gotExpires, &gotRevoked)
		if err != nil || gotUser != user || gotFamily != family || !created.Equal(now) || !gotExpires.Equal(expires) || gotRevoked != revoked {
			t.Fatalf("session %s: user=%s family=%s created=%v expires=%v revoked=%v err=%v", hash, gotUser, gotFamily, created, gotExpires, gotRevoked, err)
		}
	}
	checkSession("live", "u1", "live", now.Add(time.Hour), false)
	checkSession("other", "u1", "other", now.Add(time.Hour), false)
	checkSession("revoked", "u2", "revoked", now.Add(time.Hour), true)
	checkSession("expired", "u2", "expired", now, false)
	var count int
	if err := p.QueryRow(ctx, `SELECT count(*) FROM sessions`).Scan(&count); err != nil || count != 4 {
		t.Fatalf("session count=%d err=%v", count, err)
	}
	// Exact legacy upsert shape: omitted family starts a family; conflict keeps it.
	legacyInsert := `INSERT INTO sessions (token_hash, user_id, created_at, expires_at, revoked) VALUES ($1,$2,$3,$4,$5)
		ON CONFLICT (token_hash) DO UPDATE SET user_id = EXCLUDED.user_id, created_at = EXCLUDED.created_at,
		expires_at = EXCLUDED.expires_at, revoked = EXCLUDED.revoked`
	if _, err := p.Exec(ctx, legacyInsert, "legacy", "u1", now, now.Add(time.Hour), false); err != nil {
		t.Fatal(err)
	}
	checkSession("legacy", "u1", "legacy", now.Add(time.Hour), false)
	if _, err := p.Exec(ctx, `UPDATE sessions SET family_id = NULL WHERE token_hash = 'legacy'`); err == nil {
		t.Fatal("null family update accepted")
	}
	s := New(p)
	if err := s.RotateSession(ctx, "legacy", "u1", "legacy-rotated", now); err != nil {
		t.Fatal(err)
	}
	checkSession("legacy-rotated", "u1", "legacy", now.Add(time.Hour), false)
	if err := s.RevokeSession(ctx, "legacy"); err != nil {
		t.Fatal(err)
	}
	checkSession("legacy-rotated", "u1", "legacy", now.Add(time.Hour), true)
	checkSession("other", "u1", "other", now.Add(time.Hour), false)
	// Legacy conflict updates must not replace a rotated session's family.
	if _, err := p.Exec(ctx, legacyInsert, "legacy-rotated", "u1", now, now.Add(time.Hour), true); err != nil {
		t.Fatal(err)
	}
	checkSession("legacy-rotated", "u1", "legacy", now.Add(time.Hour), true)
	if err := s.RotateSession(ctx, "live", "u1", "rotated", now); err != nil {
		t.Fatal(err)
	}
	checkSession("live", "u1", "live", now.Add(time.Hour), true)
	checkSession("rotated", "u1", "live", now.Add(time.Hour), false)
	// A second migration must not reset rotated families or session state.
	if err := Migrate(ctx, p); err != nil {
		t.Fatal(err)
	}
	checkSession("rotated", "u1", "live", now.Add(time.Hour), false)
	checkSession("legacy-rotated", "u1", "legacy", now.Add(time.Hour), true)
	if _, err := p.Exec(ctx, legacyInsert, "after-rerun", "u1", now, now.Add(time.Hour), false); err != nil {
		t.Fatal(err)
	}
	checkSession("after-rerun", "u1", "after-rerun", now.Add(time.Hour), false)
	if _, err := p.Exec(ctx, `INSERT INTO sessions (token_hash, user_id, created_at, expires_at, family_id) VALUES ('explicit-null', 'u1', $1, $2, NULL)`, now, now.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	checkSession("explicit-null", "u1", "explicit-null", now.Add(time.Hour), false)
	if err := p.QueryRow(ctx, `SELECT count(*) FROM schema_migrations`).Scan(&migrations); err != nil || migrations != 7 {
		t.Fatalf("migration records after rerun: %d, %v", migrations, err)
	}
	if err := s.RevokeSession(ctx, "live"); err != nil {
		t.Fatal(err)
	}
	checkSession("rotated", "u1", "live", now.Add(time.Hour), true)
	checkSession("other", "u1", "other", now.Add(time.Hour), false)
	checkSession("revoked", "u2", "revoked", now.Add(time.Hour), true)
	checkSession("expired", "u2", "expired", now, false)
}

func TestAuthGenerationUpgrade(t *testing.T) {
	p := emptyTestPool(t)
	ctx := context.Background()
	for _, name := range []string{"0001_init.sql", "0002_session_family.sql"} {
		sql, err := migrationFS.ReadFile("migrations/" + name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := p.Exec(ctx, string(sql)); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := p.Exec(ctx, `CREATE TABLE schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()); INSERT INTO schema_migrations(name) VALUES ('0001_init.sql'), ('0002_session_family.sql'); INSERT INTO users(id,email,email_verified,password_hash,disabled) VALUES ('legacy','legacy@example.test',true,'old',false)`); err != nil {
		t.Fatal(err)
	}
	if err := Migrate(ctx, p); err != nil {
		t.Fatal(err)
	}
	s := New(p)
	u, err := s.UserByID(ctx, "legacy")
	if err != nil || u.AuthGeneration != 0 {
		t.Fatalf("legacy user: %+v %v", u, err)
	}
	if err := s.ChangePassword(ctx, u.ID, "new"); err != nil {
		t.Fatal(err)
	}
	if err := Migrate(ctx, p); err != nil {
		t.Fatal(err)
	}
	u, err = s.UserByID(ctx, "legacy")
	if err != nil || u.AuthGeneration != 1 || u.PasswordHash != "new" {
		t.Fatalf("rerun: %+v %v", u, err)
	}
}
