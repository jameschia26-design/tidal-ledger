package pgstore

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"sage/server/internal/auth"
)

// Wait for a specific statement to actually block, not merely for its goroutine to start.
func waitBlocked(t *testing.T, ctx context.Context, s *Store, query string, blocker int32) int32 {
	t.Helper()
	for {
		var pid int32
		err := s.pool.QueryRow(ctx, `SELECT pid FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND position($1 in query) > 0 AND wait_event_type = 'Lock' AND $2 = ANY(pg_blocking_pids(pid)) LIMIT 1`, query, blocker).Scan(&pid)
		if err == nil {
			return pid
		}
		if ctx.Err() != nil {
			t.Fatalf("waiting for blocked %q: %v", query, ctx.Err())
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func TestGoogleGenerationPostgresLockOrder(t *testing.T) {
	for _, action := range []string{"password", "disable"} {
		for _, order := range []string{"creation-first", "revocation-first", "collision-first"} {
			t.Run(action+"/"+order, func(t *testing.T) {
				p := testPool(t) // separate database per interleaving
				s := New(p)
				ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
				defer cancel()
				must := func(err error) {
					t.Helper()
					if err != nil {
						t.Fatal(err)
					}
				}
				must(s.CreateUserWithIdentity(ctx, auth.User{ID: "u", Email: "u@example.test", EmailVerified: true}, auth.GoogleIssuer, "subject"))
				must(s.CreateUser(ctx, auth.User{ID: "other", Email: "other@example.test"}))
				u, err := s.UserByIdentity(ctx, auth.GoogleIssuer, "subject")
				must(err)
				now := time.Now().UTC().Truncate(time.Microsecond)
				sess := auth.Session{TokenHash: "candidate", UserID: u.ID, CreatedAt: now, ExpiresAt: now.Add(time.Hour)}
				if order == "collision-first" {
					must(s.CreateSession(ctx, auth.Session{TokenHash: sess.TokenHash, UserID: "other", CreatedAt: now, ExpiresAt: now.Add(time.Hour), Revoked: true}))
				}
				// Table lock pauses the first operation after it takes the user row lock. Each
				// Store call uses its own transaction and connection; the observer uses another.
				gate, err := p.Begin(ctx)
				must(err)
				defer gate.Rollback(context.Background())
				var gatePID int32
				must(gate.QueryRow(ctx, `SELECT pg_backend_pid()`).Scan(&gatePID))
				_, err = gate.Exec(ctx, `LOCK TABLE sessions IN ACCESS EXCLUSIVE MODE`)
				must(err)
				create := func() error { return s.CreateGoogleSession(ctx, sess, u.AuthGeneration, 1) }
				revoke := func() error {
					if action == "password" {
						return s.ChangePassword(ctx, u.ID, "new-hash")
					}
					return s.SetDisabled(ctx, u.ID, true)
				}
				run := func(f func() error) <-chan error { ch := make(chan error, 1); go func() { ch <- f() }(); return ch }
				var created, revoked <-chan error
				if order == "revocation-first" {
					revoked = run(revoke)
					revPID := waitBlocked(t, ctx, s, `UPDATE sessions SET revoked = true WHERE user_id`, gatePID)
					created = run(create)
					waitBlocked(t, ctx, s, `SELECT id FROM users WHERE id = $1 AND NOT disabled AND auth_generation`, revPID)
				} else {
					created = run(create)
					createPID := waitBlocked(t, ctx, s, `INSERT INTO sessions (token_hash`, gatePID)
					revoked = run(revoke)
					waitBlocked(t, ctx, s, `UPDATE users SET`, createPID)
				}
				must(gate.Commit(ctx))
				createErr, revokeErr := <-created, <-revoked
				must(revokeErr)
				switch order {
				case "revocation-first":
					if !errors.Is(createErr, auth.ErrNotFound) {
						t.Fatalf("stale creation: %v", createErr)
					}
				case "collision-first":
					if !errors.Is(createErr, auth.ErrConflict) {
						t.Fatalf("collision: %v", createErr)
					}
				default:
					must(createErr)
				}
				if action == "disable" {
					must(s.SetDisabled(ctx, u.ID, false))
				}
				current, err := s.UserByID(ctx, u.ID)
				must(err)
				if current.Disabled || current.AuthGeneration <= u.AuthGeneration {
					t.Fatalf("generation unchanged: %+v", current)
				}
				if action == "password" && current.PasswordHash != "new-hash" {
					t.Fatal("password update lost")
				}
				// Disable/re-enable must not make the old resolution valid again.
				stale := sess
				stale.TokenHash = "stale-after"
				if err := s.CreateSessionAtGeneration(ctx, stale, u.AuthGeneration); !errors.Is(err, auth.ErrNotFound) {
					t.Fatalf("stale after revocation: %v", err)
				}
				got, err := s.SessionByHash(ctx, sess.TokenHash)
				switch order {
				case "revocation-first":
					if !errors.Is(err, auth.ErrNotFound) {
						t.Fatalf("unexpected session: %+v %v", got, err)
					}
				case "collision-first":
					must(err)
					if got.UserID != "other" || !got.Revoked || !got.CreatedAt.Equal(now) || !got.ExpiresAt.Equal(now.Add(time.Hour)) {
						t.Fatalf("collision changed session: %+v", got)
					}
					var family string
					must(p.QueryRow(ctx, `SELECT family_id FROM sessions WHERE token_hash = $1`, sess.TokenHash).Scan(&family))
					if family != sess.TokenHash {
						t.Fatalf("collision changed family: %s", family)
					}
				default:
					must(err)
					if !got.Revoked || got.UserID != u.ID {
						t.Fatalf("session survived revocation: %+v", got)
					}
				}
				// Verify rollback released locks and fresh generation works after each sequence.
				fresh := sess
				fresh.TokenHash = fmt.Sprintf("fresh-%s-%s", action, strings.ReplaceAll(order, "-", ""))
				must(s.CreateSessionAtGeneration(ctx, fresh, current.AuthGeneration))
			})
		}
	}
}

func TestGoogleAdmissionInvitationInterleavings(t *testing.T) {
	for _, order := range []string{"admission-first", "withdrawal-first"} {
		t.Run(order, func(t *testing.T) {
			p := testPool(t)
			s := New(p)
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			must := func(err error) {
				t.Helper()
				if err != nil {
					t.Fatal(err)
				}
			}
			now := time.Now()
			must(s.CreateInvitation(ctx, auth.Invitation{ID: "i", Email: "u@x.test", TenantID: "t", Role: "member", ExpiresAt: now.Add(time.Hour)}))
			must(s.PutOIDCState(ctx, auth.OIDCState{StateHash: "st", ExpiresAt: now.Add(time.Hour)}))
			st, err := s.ConsumeOIDCState(ctx, "st", now)
			must(err)
			u := auth.User{ID: "u", Email: "u@x.test", EmailVerified: true}
			sess := auth.Session{UserID: "u", TokenHash: "tok", CreatedAt: now, ExpiresAt: now.Add(time.Hour)}
			gate, err := p.Begin(ctx)
			must(err)
			defer gate.Rollback(context.Background())
			var pid int32
			must(gate.QueryRow(ctx, `SELECT pg_backend_pid()`).Scan(&pid))
			run := func(f func() error) <-chan error { ch := make(chan error, 1); go func() { ch <- f() }(); return ch }
			admit := func() error {
				return s.AdmitGoogleUser(ctx, u, auth.GoogleIssuer, "sub", sess, st.SecurityEpoch, "", time.Now)
			}
			withdraw := func() error { return s.RevokeInvitation(ctx, "i") }
			var a, w <-chan error
			if order == "admission-first" {
				_, err = gate.Exec(ctx, `LOCK TABLE sessions IN ACCESS EXCLUSIVE MODE`)
				must(err)
				a = run(admit)
				aid := waitBlocked(t, ctx, s, `INSERT INTO sessions (token_hash`, pid)
				w = run(withdraw)
				waitBlocked(t, ctx, s, `UPDATE invitations SET revoked`, aid)
			} else {
				_, err = gate.Exec(ctx, `SELECT id FROM invitations WHERE id='i' FOR UPDATE`)
				must(err)
				w = run(withdraw)
				wid := waitBlocked(t, ctx, s, `UPDATE invitations SET revoked`, pid)
				a = run(admit)
				waitBlocked(t, ctx, s, `SELECT id FROM invitations WHERE email`, wid)
			}
			must(gate.Commit(ctx))
			ae, we := <-a, <-w
			must(we)
			if order == "admission-first" {
				must(ae)
				_, err = s.UserByIdentity(ctx, auth.GoogleIssuer, "sub")
				must(err)
			} else {
				if !errors.Is(ae, auth.ErrNotFound) {
					t.Fatalf("admit after withdrawal: %v", ae)
				}
				_, err = s.UserByEmail(ctx, u.Email)
				if !errors.Is(err, auth.ErrNotFound) {
					t.Fatalf("partial user: %v", err)
				}
			}
		})
	}
}

func TestOIDCEpochIssuanceOrdering(t *testing.T) {
	for _, order := range []string{"start-first", "change-first"} {
		t.Run(order, func(t *testing.T) {
			p := testPool(t)
			s := New(p)
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			must := func(err error) {
				t.Helper()
				if err != nil {
					t.Fatal(err)
				}
			}
			must(s.CreateUser(ctx, auth.User{ID: "u", Email: "u@x.test"}))
			now := time.Now()
			gate, err := p.Begin(ctx)
			must(err)
			defer gate.Rollback(context.Background())
			var pid int32
			must(gate.QueryRow(ctx, `SELECT pg_backend_pid()`).Scan(&pid))
			run := func(f func() error) <-chan error { ch := make(chan error, 1); go func() { ch <- f() }(); return ch }
			start := func() error {
				return s.PutOIDCState(ctx, auth.OIDCState{StateHash: "st", ExpiresAt: now.Add(time.Hour)})
			}
			change := func() error { return s.ChangePassword(ctx, "u", "new") }
			var a, b <-chan error
			if order == "start-first" {
				_, err = gate.Exec(ctx, `LOCK TABLE oidc_states IN ACCESS EXCLUSIVE MODE`)
				must(err)
				a = run(start)
				aid := waitBlocked(t, ctx, s, `INSERT INTO oidc_states`, pid)
				b = run(change)
				waitBlocked(t, ctx, s, `UPDATE auth_security_epoch`, aid)
			} else {
				_, err = gate.Exec(ctx, `LOCK TABLE sessions IN ACCESS EXCLUSIVE MODE`)
				must(err)
				b = run(change)
				bid := waitBlocked(t, ctx, s, `UPDATE sessions SET revoked`, pid)
				a = run(start)
				waitBlocked(t, ctx, s, `SELECT epoch FROM auth_security_epoch`, bid)
			}
			must(gate.Commit(ctx))
			must(<-a)
			must(<-b)
			st, err := s.ConsumeOIDCState(ctx, "st", now)
			must(err)
			u, err := s.UserByID(ctx, "u")
			must(err)
			err = s.CreateGoogleSession(ctx, auth.Session{UserID: "u", TokenHash: "session", CreatedAt: now, ExpiresAt: now.Add(time.Hour)}, u.AuthGeneration, st.SecurityEpoch)
			if order == "start-first" {
				if !errors.Is(err, auth.ErrNotFound) {
					t.Fatalf("stale epoch: %v", err)
				}
			} else {
				must(err)
			}
		})
	}
}

func TestGoogleAdmissionExpiresWhileBlocked(t *testing.T) {
	for _, lock := range []string{"invitation", "session-insert"} {
		t.Run(lock, func(t *testing.T) {
			p := testPool(t)
			s := New(p)
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			must := func(err error) {
				t.Helper()
				if err != nil {
					t.Fatal(err)
				}
			}
			now := time.Now()
			must(s.CreateUser(ctx, auth.User{ID: "old", Email: "old@x.test"}))
			must(s.CreateSession(ctx, auth.Session{UserID: "old", TokenHash: "old", CreatedAt: now, ExpiresAt: now.Add(time.Hour)}))
			must(s.CreateInvitation(ctx, auth.Invitation{ID: "i", Email: "new@x.test", TenantID: "t", Role: "member", ExpiresAt: now.Add(2 * time.Second)}))
			gate, err := p.Begin(ctx)
			must(err)
			defer gate.Rollback(context.Background())
			var pid int32
			must(gate.QueryRow(ctx, `SELECT pg_backend_pid()`).Scan(&pid))
			if lock == "invitation" {
				_, err = gate.Exec(ctx, `SELECT id FROM invitations WHERE id='i' FOR UPDATE`)
			} else {
				_, err = gate.Exec(ctx, `LOCK TABLE sessions IN SHARE MODE`)
			}
			must(err)
			done := make(chan error, 1)
			go func() {
				done <- s.AdmitGoogleUser(ctx, auth.User{ID: "new", Email: "new@x.test", EmailVerified: true}, auth.GoogleIssuer, "sub", auth.Session{UserID: "new", TokenHash: "new", CreatedAt: now, ExpiresAt: now.Add(time.Hour)}, 1, "old", time.Now)
			}()
			if lock == "invitation" {
				waitBlocked(t, ctx, s, `SELECT id FROM invitations WHERE email`, pid)
			} else {
				waitBlocked(t, ctx, s, `INSERT INTO sessions (token_hash`, pid)
			}
			// Ask Postgres itself when expiry passed; no dependency on app clock or fixed scheduler timing.
			for {
				var expired bool
				must(p.QueryRow(ctx, `SELECT expires_at <= clock_timestamp() FROM invitations WHERE id='i'`).Scan(&expired))
				if expired {
					break
				}
				if ctx.Err() != nil {
					t.Fatal(ctx.Err())
				}
				time.Sleep(10 * time.Millisecond)
			}
			must(gate.Commit(ctx))
			err = <-done
			if !errors.Is(err, auth.ErrNotFound) {
				t.Fatalf("expired admission: %v", err)
			}
			_, err = s.UserByIdentity(ctx, auth.GoogleIssuer, "sub")
			if !errors.Is(err, auth.ErrNotFound) {
				t.Fatalf("identity persisted: %v", err)
			}
			_, err = s.UserByEmail(ctx, "new@x.test")
			if !errors.Is(err, auth.ErrNotFound) {
				t.Fatalf("user persisted: %v", err)
			}
			_, err = s.SessionByHash(ctx, "new")
			if !errors.Is(err, auth.ErrNotFound) {
				t.Fatalf("session persisted: %v", err)
			}
			old, err := s.SessionByHash(ctx, "old")
			must(err)
			if old.Revoked {
				t.Fatal("old session revoked on failed admission")
			}
		})
	}
}
