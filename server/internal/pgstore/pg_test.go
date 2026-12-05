package pgstore

import (
	"context"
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
	if err := Migrate(ctx, p); err != nil {
		t.Fatal(err)
	}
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
	if err := p.QueryRow(ctx, `SELECT count(*) FROM schema_migrations`).Scan(&n); err != nil || n != 1 {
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
