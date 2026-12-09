// Package storetest is the shared auth.Store contract suite. Run it against every implementation.
package storetest

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"sage/server/internal/auth"
)

// Factory returns a fresh, empty store for one subtest.
type Factory func(t *testing.T) auth.Store

var t0 = time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)

func ctx() context.Context { return context.Background() }

func user(id, email string) auth.User { return auth.User{ID: id, Email: email, EmailVerified: true} }

// Run executes every contract test as a subtest.
func Run(t *testing.T, f Factory) {
	for name, fn := range map[string]func(*testing.T, auth.Store){
		"UsersAndIdentities":          users,
		"PasswordChange":              passwordChange,
		"PasswordChallengeGeneration": passwordChallengeGeneration,
		"PasswordChangeRace":          passwordChangeRace,
		"PasswordRotation":            passwordRotation,
		"PasswordRotationRace":        passwordRotationRace,
		"LogoutRotation":              logoutRotation,
		"LogoutRotationRace":          logoutRotationRace,
		"AtomicAcceptRotation":        atomicAcceptRotation,
		"ChallengeLifecycle":          challengeLifecycle,
		"ChallengeAttemptRace":        challengeAttemptRace,
		"ChallengeConsumeRace":        challengeConsumeRace,
		"OIDCGeneration":              oidcGeneration,
		"OIDCSecurityEpoch":           oidcSecurityEpoch,
		"GoogleAdmission":             googleAdmission,
		"OIDCState":                   oidcState,
		"OIDCConsumeRace":             oidcConsumeRace,
		"Sessions":                    sessions,
		"SessionHashConflict":         sessionHashConflict,
		"RateHit":                     rateHit,
		"RateHitRace":                 rateHitRace,
		"Invitations":                 invitations,
		"AcceptInvitationRace":        acceptRace,
		"AcceptInvitationOneUser":     acceptSameUserRace,
		"Memberships":                 memberships,
		"MemberListing":               memberListing,
		"MemberRole":                  memberRole,
		"MemberDeactivate":            memberDeactivate,
		"TenantInvitations":           tenantInvitations,
		"LastAdminRace":               lastAdminRace,
		"Audit": func(t *testing.T, s auth.Store) {
			must(t, s.AppendAudit(ctx(), auth.AuditEvent{At: t0, Actor: "a", Action: "b", Target: "c"}))
		},
	} {
		t.Run(name, func(t *testing.T) { fn(t, f(t)) })
	}
}

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func is(t *testing.T, err, want error) {
	t.Helper()
	if !errors.Is(err, want) {
		t.Fatalf("got %v, want %v", err, want)
	}
}

// race runs n copies of fn at once behind a start barrier.
func race(n int, fn func(i int)) {
	var ready, done sync.WaitGroup
	start := make(chan struct{})
	for i := range n {
		ready.Add(1)
		done.Add(1)
		go func() {
			defer done.Done()
			ready.Done()
			<-start
			fn(i)
		}()
	}
	ready.Wait()
	close(start)
	done.Wait()
}

func sessionHashConflict(t *testing.T, s auth.Store) {
	must(t, s.CreateUser(ctx(), user("u", "u@x.test")))
	must(t, s.CreateUser(ctx(), user("v", "v@x.test")))
	original := auth.Session{TokenHash: "old", UserID: "u", CreatedAt: t0, ExpiresAt: t0.Add(time.Hour)}
	must(t, s.CreateSession(ctx(), original))
	must(t, s.RotateSession(ctx(), "old", "u", "new", t0))
	before, err := s.SessionByHash(ctx(), "old")
	must(t, err)
	collision := auth.Session{TokenHash: "old", UserID: "v", CreatedAt: t0.Add(time.Minute), ExpiresAt: t0.Add(2 * time.Hour)}
	is(t, s.CreateSession(ctx(), collision), auth.ErrConflict)
	after, err := s.SessionByHash(ctx(), "old")
	must(t, err)
	if after != before || !after.Revoked {
		t.Fatal("duplicate changed revoked session")
	}
	must(t, s.PutChallenge(ctx(), chal("c", "v", t0.Add(time.Hour))))
	won, err := s.ConsumeChallenge(ctx(), "c", t0, collision)
	is(t, err, auth.ErrConflict)
	if won {
		t.Fatal("collision consumed challenge")
	}
	after, err = s.SessionByHash(ctx(), "old")
	must(t, err)
	if after != before {
		t.Fatal("challenge collision changed session")
	}
	collision.TokenHash = "fresh"
	won, err = s.ConsumeChallenge(ctx(), "c", t0, collision)
	must(t, err)
	if !won {
		t.Fatal("collision deleted challenge")
	}
	must(t, s.RevokeSession(ctx(), "old"))
	next, err := s.SessionByHash(ctx(), "new")
	must(t, err)
	if !next.Revoked {
		t.Fatal("collision reset session family")
	}
	var successes atomic.Int32
	var unexpected atomic.Int32
	race(12, func(i int) {
		err := s.CreateSession(ctx(), auth.Session{TokenHash: "race", UserID: "u", CreatedAt: t0, ExpiresAt: t0.Add(time.Hour)})
		if err == nil {
			successes.Add(1)
		} else if !errors.Is(err, auth.ErrConflict) {
			unexpected.Add(1)
		}
	})
	if successes.Load() != 1 || unexpected.Load() != 0 {
		t.Fatalf("concurrent creates: %d successes, %d unexpected errors", successes.Load(), unexpected.Load())
	}
}

func logoutRotation(t *testing.T, s auth.Store) {
	must(t, s.CreateUser(ctx(), user("u", "u@x.test")))
	for _, order := range []string{"logout-first", "rotation-first"} {
		old, next := order+"-old", order+"-new"
		must(t, s.CreateSession(ctx(), auth.Session{TokenHash: old, UserID: "u", CreatedAt: t0, ExpiresAt: t0.Add(time.Hour)}))
		if order == "logout-first" {
			must(t, s.RevokeSession(ctx(), old))
			is(t, s.RotateSession(ctx(), old, "u", next, t0), auth.ErrNotFound)
		} else {
			must(t, s.RotateSession(ctx(), old, "u", next, t0))
			must(t, s.RotateSession(ctx(), next, "u", next+"2", t0))
			must(t, s.RevokeSession(ctx(), old))
			for _, hash := range []string{old, next, next + "2"} {
				sess, err := s.SessionByHash(ctx(), hash)
				must(t, err)
				if !sess.Revoked {
					t.Fatalf("family token %s remains live", hash)
				}
			}
		}
	}
}

func logoutRotationRace(t *testing.T, s auth.Store) {
	must(t, s.CreateUser(ctx(), user("u", "u@x.test")))
	for i := range 30 {
		old, next := fmt.Sprint("old", i), fmt.Sprint("next", i)
		must(t, s.CreateSession(ctx(), auth.Session{TokenHash: old, UserID: "u", CreatedAt: t0, ExpiresAt: t0.Add(time.Hour)}))
		var errs [2]error
		race(2, func(n int) {
			if n == 0 {
				errs[n] = s.RevokeSession(ctx(), old)
			} else {
				errs[n] = s.RotateSession(ctx(), old, "u", next, t0)
			}
		})
		must(t, errs[0])
		if errs[1] != nil && !errors.Is(errs[1], auth.ErrNotFound) {
			t.Fatal(errs[1])
		}
		x, err := s.SessionByHash(ctx(), next)
		if err == nil && !x.Revoked {
			t.Fatal("logout left replacement live")
		}
		if err != nil && !errors.Is(err, auth.ErrNotFound) {
			t.Fatal(err)
		}
	}
}

func atomicAcceptRotation(t *testing.T, s auth.Store) {
	must(t, s.CreateUser(ctx(), user("u", "u@x.test")))
	must(t, s.CreateSession(ctx(), auth.Session{TokenHash: "old", UserID: "u", CreatedAt: t0, ExpiresAt: t0.Add(time.Hour)}))
	must(t, s.CreateSession(ctx(), auth.Session{TokenHash: "collision", UserID: "u", CreatedAt: t0, ExpiresAt: t0.Add(time.Hour)}))
	must(t, s.CreateInvitation(ctx(), auth.Invitation{ID: "i", TenantID: "t", Email: "u@x.test", Role: "member", ExpiresAt: t0.Add(time.Hour)}))
	_, err := s.AcceptInvitationAndRotate(ctx(), "i", "u", "old", "collision", t0)
	is(t, err, auth.ErrConflict)
	_, err = s.Membership(ctx(), "u", "t")
	is(t, err, auth.ErrNotFound)
	inv, err := s.InvitationByID(ctx(), "i")
	must(t, err)
	if inv.Accepted {
		t.Fatal("invitation consumed")
	}
	old, err := s.SessionByHash(ctx(), "old")
	must(t, err)
	if old.Revoked {
		t.Fatal("old session revoked")
	}
	_, err = s.AcceptInvitationAndRotate(ctx(), "missing", "u", "old", "new", t0)
	is(t, err, auth.ErrNotFound)
	old, err = s.SessionByHash(ctx(), "old")
	must(t, err)
	if old.Revoked {
		t.Fatal("failed acceptance revoked session")
	}
	_, err = s.SessionByHash(ctx(), "new")
	is(t, err, auth.ErrNotFound)
	_, err = s.AcceptInvitationAndRotate(ctx(), "i", "u", "old", "new", t0)
	must(t, err)
	m, err := s.Membership(ctx(), "u", "t")
	must(t, err)
	if !m.Active {
		t.Fatal("membership inactive")
	}
	must(t, s.RevokeSession(ctx(), "old"))
	fresh, err := s.SessionByHash(ctx(), "new")
	must(t, err)
	if !fresh.Revoked {
		t.Fatal("logout failed to revoke accepted session")
	}
}

func passwordRotation(t *testing.T, s auth.Store) {
	must(t, s.CreateUser(ctx(), user("u", "u@x.test")))
	must(t, s.CreateUser(ctx(), user("v", "v@x.test")))
	mk := func(id string) {
		must(t, s.CreateSession(ctx(), auth.Session{TokenHash: id, UserID: "u", CreatedAt: t0, ExpiresAt: t0.Add(time.Hour)}))
	}
	mk("first")
	must(t, s.RotateSession(ctx(), "first", "u", "rotated", t0))
	old, err := s.SessionByHash(ctx(), "first")
	must(t, err)
	fresh, err := s.SessionByHash(ctx(), "rotated")
	must(t, err)
	if !old.Revoked || fresh.Revoked || !fresh.CreatedAt.Equal(old.CreatedAt) || !fresh.ExpiresAt.Equal(old.ExpiresAt) {
		t.Fatal("rotation invalid")
	}
	must(t, s.ChangePassword(ctx(), "u", "new"))
	fresh, err = s.SessionByHash(ctx(), "rotated")
	must(t, err)
	if !fresh.Revoked {
		t.Fatal("rotation before password change survived")
	}
	mk("second")
	must(t, s.ChangePassword(ctx(), "u", "newer"))
	is(t, s.RotateSession(ctx(), "second", "u", "not-created", t0), auth.ErrNotFound)
	_, err = s.SessionByHash(ctx(), "not-created")
	is(t, err, auth.ErrNotFound)
	mk("valid")
	is(t, s.RotateSession(ctx(), "valid", "v", "wrong", t0), auth.ErrNotFound)
	is(t, s.RotateSession(ctx(), "valid", "u", "expired", t0.Add(time.Hour)), auth.ErrNotFound)
	is(t, s.RotateSession(ctx(), "valid", "u", "rotated", t0), auth.ErrConflict)
	must(t, s.CreateSession(ctx(), auth.Session{TokenHash: "absolute", UserID: "u", CreatedAt: t0, ExpiresAt: t0.Add(2 * auth.SessionTTL)}))
	is(t, s.RotateSession(ctx(), "absolute", "u", "too-old", t0.Add(auth.SessionTTL)), auth.ErrNotFound)
	valid, err := s.SessionByHash(ctx(), "valid")
	must(t, err)
	if valid.Revoked {
		t.Fatal("failed rotation revoked old session")
	}
	must(t, s.SetDisabled(ctx(), "u", true))
	is(t, s.RotateSession(ctx(), "valid", "u", "disabled", t0), auth.ErrNotFound)
}

func passwordRotationRace(t *testing.T, s auth.Store) {
	must(t, s.CreateUser(ctx(), user("u", "u@x.test")))
	for i := range 30 {
		old, fresh := fmt.Sprint("old", i), fmt.Sprint("new", i)
		must(t, s.CreateSession(ctx(), auth.Session{TokenHash: old, UserID: "u", CreatedAt: t0, ExpiresAt: t0.Add(time.Hour)}))
		var errs [2]error
		race(2, func(n int) {
			if n == 0 {
				errs[n] = s.ChangePassword(ctx(), "u", "hash")
			} else {
				errs[n] = s.RotateSession(ctx(), old, "u", fresh, t0)
			}
		})
		must(t, errs[0])
		if errs[1] != nil && !errors.Is(errs[1], auth.ErrNotFound) {
			t.Fatal(errs[1])
		}
		sess, err := s.SessionByHash(ctx(), fresh)
		if err == nil && !sess.Revoked {
			t.Fatal("replacement survived password change")
		}
		if err != nil && !errors.Is(err, auth.ErrNotFound) {
			t.Fatal(err)
		}
	}
}

func passwordChange(t *testing.T, s auth.Store) {
	must(t, s.CreateUser(ctx(), user("u", "u@x.test")))
	must(t, s.CreateUser(ctx(), user("v", "v@x.test")))
	must(t, s.SetPasswordHash(ctx(), "u", "old"))
	must(t, s.CreateSession(ctx(), auth.Session{TokenHash: "u-session", UserID: "u", CreatedAt: t0, ExpiresAt: t0.Add(time.Hour)}))
	must(t, s.CreateSession(ctx(), auth.Session{TokenHash: "v-session", UserID: "v", CreatedAt: t0, ExpiresAt: t0.Add(time.Hour)}))
	u0, err := s.UserByID(ctx(), "u")
	must(t, err)
	must(t, s.PutPasswordChallenge(ctx(), chal("u-code", "u", t0.Add(time.Hour)), "old", u0.AuthGeneration))
	must(t, s.PutChallenge(ctx(), chal("v-code", "v", t0.Add(time.Hour))))
	is(t, s.ChangePassword(ctx(), "missing", "new"), auth.ErrNotFound)
	must(t, s.ChangePassword(ctx(), "u", "new"))
	u, err := s.UserByID(ctx(), "u")
	must(t, err)
	if u.PasswordHash != "new" {
		t.Fatal("password unchanged")
	}
	for _, x := range []struct {
		id      string
		revoked bool
	}{{"u-session", true}, {"v-session", false}} {
		sess, err := s.SessionByHash(ctx(), x.id)
		must(t, err)
		if sess.Revoked != x.revoked {
			t.Fatalf("session %s revoked=%v", x.id, sess.Revoked)
		}
	}
	_, err = s.BeginChallengeAttempt(ctx(), "u-code", t0, 5)
	is(t, err, auth.ErrNotFound)
	_, err = s.BeginChallengeAttempt(ctx(), "v-code", t0, 5)
	must(t, err)
	is(t, s.PutPasswordChallenge(ctx(), chal("stale", "u", t0.Add(time.Hour)), "old", u0.AuthGeneration), auth.ErrNotFound)
	must(t, s.PutPasswordChallenge(ctx(), chal("fresh", "u", t0.Add(time.Hour)), "new", u.AuthGeneration))
}

func passwordChangeRace(t *testing.T, s auth.Store) {
	must(t, s.CreateUser(ctx(), user("u", "u@x.test")))
	for i := range 30 {
		must(t, s.SetPasswordHash(ctx(), "u", "old"))
		u, err := s.UserByID(ctx(), "u")
		must(t, err)
		id := fmt.Sprint("c", i)
		token := fmt.Sprint("s", i)
		must(t, s.PutPasswordChallenge(ctx(), chal(id, "u", t0.Add(time.Hour)), "old", u.AuthGeneration))
		var errs [2]error
		race(2, func(n int) {
			if n == 0 {
				errs[n] = s.ChangePassword(ctx(), "u", "new")
			} else {
				_, errs[n] = s.ConsumeChallenge(ctx(), id, t0, auth.Session{TokenHash: token, UserID: "u", CreatedAt: t0, ExpiresAt: t0.Add(time.Hour)})
			}
		})
		must(t, errs[0])
		must(t, errs[1])
		sess, err := s.SessionByHash(ctx(), token)
		if err == nil && !sess.Revoked {
			t.Fatal("old challenge created live session")
		}
		if err != nil && !errors.Is(err, auth.ErrNotFound) {
			t.Fatal(err)
		}
	}
	for i := range 30 {
		must(t, s.SetPasswordHash(ctx(), "u", "old"))
		u, err := s.UserByID(ctx(), "u")
		must(t, err)
		id := fmt.Sprint("issue", i)
		var errs [2]error
		race(2, func(n int) {
			if n == 0 {
				errs[n] = s.ChangePassword(ctx(), "u", "new")
			} else {
				errs[n] = s.PutPasswordChallenge(ctx(), chal(id, "u", t0.Add(time.Hour)), "old", u.AuthGeneration)
			}
		})
		must(t, errs[0])
		if errs[1] != nil && !errors.Is(errs[1], auth.ErrNotFound) {
			t.Fatal(errs[1])
		}
		_, err = s.BeginChallengeAttempt(ctx(), id, t0, 5)
		is(t, err, auth.ErrNotFound)
	}
}

func users(t *testing.T, s auth.Store) {
	must(t, s.CreateUser(ctx(), user("u1", "a@x.test")))
	is(t, s.CreateUser(ctx(), user("u2", "a@x.test")), auth.ErrConflict)
	is(t, s.CreateUser(ctx(), user("u1", "b@x.test")), auth.ErrConflict)
	got, err := s.UserByEmail(ctx(), "a@x.test")
	must(t, err)
	if got != user("u1", "a@x.test") {
		t.Fatalf("got %+v", got)
	}
	_, err = s.UserByID(ctx(), "nope")
	is(t, err, auth.ErrNotFound)
	_, err = s.UserByEmail(ctx(), "nope@x.test")
	is(t, err, auth.ErrNotFound)

	must(t, s.CreateUserWithIdentity(ctx(), user("u3", "g@x.test"), auth.GoogleIssuer, "sub1"))
	is(t, s.CreateUserWithIdentity(ctx(), user("u4", "h@x.test"), auth.GoogleIssuer, "sub1"), auth.ErrConflict)
	is(t, s.CreateUserWithIdentity(ctx(), user("u5", "g@x.test"), auth.GoogleIssuer, "sub2"), auth.ErrConflict)
	// A failed identity create must not leave a half-made user behind.
	_, err = s.UserByID(ctx(), "u4")
	is(t, err, auth.ErrNotFound)
	g, err := s.UserByIdentity(ctx(), auth.GoogleIssuer, "sub1")
	must(t, err)
	if g.ID != "u3" {
		t.Fatalf("identity user %v", g)
	}
	_, err = s.UserByIdentity(ctx(), auth.GoogleIssuer, "other")
	is(t, err, auth.ErrNotFound)

	must(t, s.SetPasswordHash(ctx(), "u1", "H"))
	must(t, s.SetDisabled(ctx(), "u1", true))
	got, _ = s.UserByID(ctx(), "u1")
	if got.PasswordHash != "H" || !got.Disabled {
		t.Fatalf("got %+v", got)
	}
	is(t, s.SetPasswordHash(ctx(), "ghost", "H"), auth.ErrNotFound)
	is(t, s.SetDisabled(ctx(), "ghost", true), auth.ErrNotFound)
}

func chal(id, uid string, exp time.Time) auth.Challenge {
	return auth.Challenge{ID: id, UserID: uid, Purpose: auth.PurposeLogin, CodeHash: "c", BrowserHash: "b", ExpiresAt: exp}
}

func challengeLifecycle(t *testing.T, s auth.Store) {
	exp := t0.Add(time.Minute)
	must(t, s.PutChallenge(ctx(), chal("c1", "u", exp)))
	must(t, s.PutChallenge(ctx(), chal("c2", "u", exp))) // replaces c1
	_, err := s.BeginChallengeAttempt(ctx(), "c1", t0, 5)
	is(t, err, auth.ErrNotFound)
	c, err := s.BeginChallengeAttempt(ctx(), "c2", t0, 2)
	must(t, err)
	if c.Attempts != 1 || c.CodeHash != "c" || c.BrowserHash != "b" || !c.ExpiresAt.Equal(exp) {
		t.Fatalf("got %+v", c)
	}
	_, err = s.BeginChallengeAttempt(ctx(), "c2", t0, 2)
	must(t, err)
	_, err = s.BeginChallengeAttempt(ctx(), "c2", t0, 2) // budget spent
	is(t, err, auth.ErrNotFound)
	// Exhaustion does not delete: consume still works.
	ok, err := s.ConsumeChallenge(ctx(), "c2", t0, auth.Session{TokenHash: "t", UserID: "u", CreatedAt: t0, ExpiresAt: t0.Add(time.Hour)})
	must(t, err)
	if !ok {
		t.Fatal("consume after exhaustion must work")
	}
	ss, err := s.SessionByHash(ctx(), "t")
	must(t, err)
	if ss.UserID != "u" || !ss.ExpiresAt.Equal(t0.Add(time.Hour)) {
		t.Fatalf("session %+v", ss)
	}
	ok, _ = s.ConsumeChallenge(ctx(), "c2", t0, auth.Session{TokenHash: "t2", UserID: "u"})
	if ok {
		t.Fatal("second consume must fail")
	}
	if _, err := s.SessionByHash(ctx(), "t2"); !errors.Is(err, auth.ErrNotFound) {
		t.Fatal("failed consume created a session")
	}

	// Expiry boundary: expires_at == now is expired.
	must(t, s.PutChallenge(ctx(), chal("c3", "v", exp)))
	_, err = s.BeginChallengeAttempt(ctx(), "c3", exp, 5)
	is(t, err, auth.ErrNotFound)
	ok, _ = s.ConsumeChallenge(ctx(), "c3", exp, auth.Session{TokenHash: "t3", UserID: "v"})
	if ok {
		t.Fatal("expired consume must fail")
	}

	must(t, s.PutChallenge(ctx(), chal("c4", "w", exp)))
	must(t, s.DeleteChallenge(ctx(), "c4"))
	_, err = s.BeginChallengeAttempt(ctx(), "c4", t0, 5)
	is(t, err, auth.ErrNotFound)
	must(t, s.PutChallenge(ctx(), chal("c5", "w", exp)))
	must(t, s.DeleteUserChallenges(ctx(), "w"))
	_, err = s.BeginChallengeAttempt(ctx(), "c5", t0, 5)
	is(t, err, auth.ErrNotFound)
}

func challengeAttemptRace(t *testing.T, s auth.Store) {
	const max, workers = 5, 40
	must(t, s.PutChallenge(ctx(), chal("c", "u", t0.Add(time.Minute))))
	var granted atomic.Int32
	seen := make([]atomic.Bool, max+1)
	race(workers, func(int) {
		c, err := s.BeginChallengeAttempt(ctx(), "c", t0, max)
		if err == nil {
			granted.Add(1)
			seen[c.Attempts].Store(true)
		} else if !errors.Is(err, auth.ErrNotFound) {
			t.Error(err)
		}
	})
	if granted.Load() != max {
		t.Fatalf("granted %d attempts, want exactly %d", granted.Load(), max)
	}
	for i := 1; i <= max; i++ {
		if !seen[i].Load() {
			t.Fatalf("attempt number %d never issued: counts not unique", i)
		}
	}
}

func challengeConsumeRace(t *testing.T, s auth.Store) {
	must(t, s.PutChallenge(ctx(), chal("c", "u", t0.Add(time.Minute))))
	var won atomic.Int32
	race(30, func(i int) {
		ok, err := s.ConsumeChallenge(ctx(), "c", t0, auth.Session{TokenHash: fmt.Sprint("t", i), UserID: "u", CreatedAt: t0, ExpiresAt: t0.Add(time.Hour)})
		if err != nil {
			t.Error(err)
		}
		if ok {
			won.Add(1)
		}
	})
	if won.Load() != 1 {
		t.Fatalf("%d consumers won, want 1", won.Load())
	}
	n := 0
	for i := range 30 {
		if _, err := s.SessionByHash(ctx(), fmt.Sprint("t", i)); err == nil {
			n++
		}
	}
	if n != 1 {
		t.Fatalf("%d sessions created, want 1", n)
	}

	// Concurrent PutChallenge for one (user, purpose) leaves exactly one live challenge.
	race(20, func(i int) {
		if err := s.PutChallenge(ctx(), chal(fmt.Sprint("p", i), "v", t0.Add(time.Minute))); err != nil {
			t.Error(err)
		}
	})
	live := 0
	for i := range 20 {
		if _, err := s.BeginChallengeAttempt(ctx(), fmt.Sprint("p", i), t0, 5); err == nil {
			live++
		}
	}
	if live != 1 {
		t.Fatalf("%d live challenges for one user and purpose, want 1", live)
	}
}

func state(h string, exp time.Time) auth.OIDCState {
	return auth.OIDCState{StateHash: h, Nonce: "n", Verifier: "v", BindingHash: "b", Next: "/x", ExpiresAt: exp}
}

func oidcState(t *testing.T, s auth.Store) {
	must(t, s.PutOIDCState(ctx(), state("s1", t0.Add(time.Minute))))
	got, err := s.ConsumeOIDCState(ctx(), "s1", t0)
	must(t, err)
	if got.Nonce != "n" || got.Verifier != "v" || got.BindingHash != "b" || got.Next != "/x" || !got.ExpiresAt.Equal(t0.Add(time.Minute)) {
		t.Fatalf("got %+v", got)
	}
	_, err = s.ConsumeOIDCState(ctx(), "s1", t0)
	is(t, err, auth.ErrNotFound)
	must(t, s.PutOIDCState(ctx(), state("s2", t0.Add(time.Minute))))
	_, err = s.ConsumeOIDCState(ctx(), "s2", t0.Add(time.Minute)) // expired
	is(t, err, auth.ErrNotFound)
	_, err = s.ConsumeOIDCState(ctx(), "s2", t0) // and gone for good
	is(t, err, auth.ErrNotFound)
	_, err = s.ConsumeOIDCState(ctx(), "never", t0)
	is(t, err, auth.ErrNotFound)
}

func oidcConsumeRace(t *testing.T, s auth.Store) {
	must(t, s.PutOIDCState(ctx(), state("s", t0.Add(time.Minute))))
	var won atomic.Int32
	race(40, func(int) {
		_, err := s.ConsumeOIDCState(ctx(), "s", t0)
		if err == nil {
			won.Add(1)
		} else if !errors.Is(err, auth.ErrNotFound) {
			t.Error(err)
		}
	})
	if won.Load() != 1 {
		t.Fatalf("%d callbacks consumed one state, want 1", won.Load())
	}
}

func sessions(t *testing.T, s auth.Store) {
	for _, h := range []string{"a", "b"} {
		must(t, s.CreateSession(ctx(), auth.Session{TokenHash: h, UserID: "u", CreatedAt: t0, ExpiresAt: t0.Add(time.Hour)}))
	}
	must(t, s.CreateSession(ctx(), auth.Session{TokenHash: "o", UserID: "other", CreatedAt: t0, ExpiresAt: t0.Add(time.Hour)}))
	must(t, s.RevokeSession(ctx(), "a"))
	a, _ := s.SessionByHash(ctx(), "a")
	b, _ := s.SessionByHash(ctx(), "b")
	if !a.Revoked || b.Revoked {
		t.Fatalf("a=%+v b=%+v", a, b)
	}
	must(t, s.RevokeSession(ctx(), "missing")) // not an error
	must(t, s.RevokeUserSessions(ctx(), "u"))
	b, _ = s.SessionByHash(ctx(), "b")
	o, _ := s.SessionByHash(ctx(), "o")
	if !b.Revoked || o.Revoked {
		t.Fatalf("b=%+v o=%+v", b, o)
	}
	_, err := s.SessionByHash(ctx(), "zzz")
	is(t, err, auth.ErrNotFound)
}

func rateHit(t *testing.T, s auth.Store) {
	w := time.Minute
	for i := 1; i <= 3; i++ {
		n, end, err := s.RateHit(ctx(), "k", w, t0.Add(time.Duration(i)*time.Second))
		must(t, err)
		if n != i || !end.Equal(t0.Add(time.Second+w)) {
			t.Fatalf("hit %d: n=%d end=%v", i, n, end)
		}
	}
	n, _, _ := s.RateHit(ctx(), "other", w, t0)
	if n != 1 {
		t.Fatal("keys must be independent")
	}
	// At the window end a fresh window starts.
	n, end, err := s.RateHit(ctx(), "k", w, t0.Add(time.Second+w))
	must(t, err)
	if n != 1 || !end.Equal(t0.Add(time.Second+2*w)) {
		t.Fatalf("n=%d end=%v", n, end)
	}
}

func rateHitRace(t *testing.T, s auth.Store) {
	const workers = 50
	var mu sync.Mutex
	seen := map[int]bool{}
	race(workers, func(int) {
		n, _, err := s.RateHit(ctx(), "k", time.Hour, t0)
		if err != nil {
			t.Error(err)
			return
		}
		mu.Lock()
		if seen[n] {
			t.Errorf("count %d issued twice", n)
		}
		seen[n] = true
		mu.Unlock()
	})
	if len(seen) != workers {
		t.Fatalf("%d distinct counts, want %d", len(seen), workers)
	}
	n, _, _ := s.RateHit(ctx(), "k", time.Hour, t0)
	if n != workers+1 {
		t.Fatalf("final count %d, want %d", n, workers+1)
	}
}

func inv(id, email string, exp time.Time) auth.Invitation {
	return auth.Invitation{ID: id, TenantID: "t1", Email: email, Role: auth.RoleMember, CreatedBy: "admin", ExpiresAt: exp}
}

func invitations(t *testing.T, s auth.Store) {
	exp := t0.Add(time.Hour)
	must(t, s.CreateInvitation(ctx(), inv("i1", "a@x.test", exp)))
	is(t, s.CreateInvitation(ctx(), inv("i1", "b@x.test", exp)), auth.ErrConflict)
	must(t, s.CreateInvitation(ctx(), inv("i2", "a@x.test", exp)))
	must(t, s.CreateInvitation(ctx(), inv("i3", "a@x.test", t0)))  // expired
	must(t, s.CreateInvitation(ctx(), inv("i4", "a@x.test", exp))) // to revoke
	must(t, s.RevokeInvitation(ctx(), "i4"))
	is(t, s.RevokeInvitation(ctx(), "ghost"), auth.ErrNotFound)
	got, err := s.InvitationByID(ctx(), "i1")
	must(t, err)
	if got.Email != "a@x.test" || !got.ExpiresAt.Equal(exp) || got.CreatedBy != "admin" {
		t.Fatalf("got %+v", got)
	}
	_, err = s.InvitationByID(ctx(), "ghost")
	is(t, err, auth.ErrNotFound)
	p, err := s.PendingInvitations(ctx(), "a@x.test", t0)
	must(t, err)
	if len(p) != 2 || p[0].ID != "i1" || p[1].ID != "i2" {
		t.Fatalf("pending %+v", p)
	}
	p, _ = s.PendingInvitations(ctx(), "nobody@x.test", t0)
	if len(p) != 0 {
		t.Fatal("unexpected pending")
	}

	// Acceptance rules.
	must(t, s.CreateUser(ctx(), user("u", "a@x.test")))
	must(t, s.CreateUser(ctx(), auth.User{ID: "unv", Email: "unv@x.test"}))
	must(t, s.CreateUser(ctx(), auth.User{ID: "dis", Email: "dis@x.test", EmailVerified: true, Disabled: true}))
	must(t, s.CreateUser(ctx(), user("other", "other@x.test")))
	must(t, s.CreateInvitation(ctx(), inv("j1", "unv@x.test", exp)))
	must(t, s.CreateInvitation(ctx(), inv("j2", "dis@x.test", exp)))
	for _, c := range []struct{ inv, user string }{
		{"j1", "unv"}, {"j2", "dis"}, {"i1", "other"}, {"i3", "u"}, {"i4", "u"}, {"ghost", "u"}, {"i1", "ghost"},
	} {
		_, err := s.AcceptInvitation(ctx(), c.inv, c.user, t0)
		if !errors.Is(err, auth.ErrNotFound) {
			t.Fatalf("accept %v: got %v, want ErrNotFound", c, err)
		}
	}
	m, err := s.AcceptInvitation(ctx(), "i1", "u", t0)
	must(t, err)
	if m != (auth.Membership{UserID: "u", TenantID: "t1", Role: auth.RoleMember, Active: true}) {
		t.Fatalf("membership %+v", m)
	}
	_, err = s.AcceptInvitation(ctx(), "i1", "u", t0) // already accepted
	is(t, err, auth.ErrNotFound)
	// A second live invite for an already-active member neither errors into a grant nor changes the role.
	_, err = s.AcceptInvitation(ctx(), "i2", "u", t0)
	is(t, err, auth.ErrAlreadyMember)
	mb, _ := s.Membership(ctx(), "u", "t1")
	if mb.Role != auth.RoleMember || !mb.Active {
		t.Fatalf("membership changed: %+v", mb)
	}
	if p, _ := s.PendingInvitations(ctx(), "a@x.test", t0); len(p) != 1 || p[0].ID != "i2" {
		t.Fatalf("failed accept consumed the invitation: %+v", p)
	}
}

func memberships(t *testing.T, s auth.Store) {
	must(t, s.CreateMembership(ctx(), auth.Membership{UserID: "u", TenantID: "b", Role: auth.RoleAdmin, Active: true}))
	must(t, s.CreateMembership(ctx(), auth.Membership{UserID: "u", TenantID: "a", Role: auth.RoleMember, Active: true}))
	is(t, s.CreateMembership(ctx(), auth.Membership{UserID: "u", TenantID: "a", Role: auth.RoleAdmin, Active: true}), auth.ErrConflict)
	ms, err := s.Memberships(ctx(), "u")
	must(t, err)
	if len(ms) != 2 || ms[0].TenantID != "a" || ms[1].TenantID != "b" {
		t.Fatalf("got %+v", ms)
	}
	must(t, s.RemoveMembership(ctx(), "u", "a"))
	m, err := s.Membership(ctx(), "u", "a")
	must(t, err)
	if m.Active {
		t.Fatal("removed membership still active")
	}
	ms, _ = s.Memberships(ctx(), "u")
	if len(ms) != 1 {
		t.Fatalf("got %+v", ms)
	}
	_, err = s.Membership(ctx(), "u", "zzz")
	is(t, err, auth.ErrNotFound)

	// Reactivation through an invitation.
	must(t, s.CreateUser(ctx(), user("u", "a@x.test")))
	must(t, s.CreateInvitation(ctx(), auth.Invitation{ID: "re", TenantID: "a", Email: "a@x.test", Role: auth.RoleAdmin, ExpiresAt: t0.Add(time.Hour)}))
	m, err = s.AcceptInvitation(ctx(), "re", "u", t0)
	must(t, err)
	if !m.Active || m.Role != auth.RoleAdmin {
		t.Fatalf("got %+v", m)
	}
}

func memberListing(t *testing.T, s auth.Store) {
	must(t, s.CreateUser(ctx(), user("u1", "a@x.test")))
	must(t, s.CreateUser(ctx(), user("u2", "b@x.test")))
	must(t, s.CreateUser(ctx(), user("u3", "c@x.test")))
	must(t, s.CreateMembership(ctx(), auth.Membership{UserID: "u1", TenantID: "t1", Role: auth.RoleAdmin, Active: true}))
	must(t, s.CreateMembership(ctx(), auth.Membership{UserID: "u2", TenantID: "t1", Role: auth.RoleMember, Active: true}))
	must(t, s.CreateMembership(ctx(), auth.Membership{UserID: "u3", TenantID: "t2", Role: auth.RoleAdmin, Active: true}))
	rows, err := s.ListMembers(ctx(), "t1")
	must(t, err)
	if len(rows) != 2 || rows[0].UserID != "u1" || rows[0].Email != "a@x.test" || rows[0].Role != auth.RoleAdmin || !rows[0].Active ||
		rows[1].UserID != "u2" || rows[1].Email != "b@x.test" || rows[1].Role != auth.RoleMember || !rows[1].Active {
		t.Fatalf("got %+v", rows)
	}
	must(t, s.DeactivateMember(ctx(), "t1", "u2"))
	rows, err = s.ListMembers(ctx(), "t1")
	must(t, err)
	if len(rows) != 1 || rows[0].UserID != "u1" || !rows[0].Active {
		t.Fatalf("inactive membership listed: %+v", rows)
	}
}

func memberRole(t *testing.T, s auth.Store) {
	must(t, s.CreateUser(ctx(), user("a", "a@x.test")))
	must(t, s.CreateUser(ctx(), user("b", "b@x.test")))
	must(t, s.CreateUser(ctx(), user("m", "m@x.test")))
	must(t, s.CreateUser(ctx(), user("x", "x@x.test")))
	must(t, s.CreateMembership(ctx(), auth.Membership{UserID: "a", TenantID: "t1", Role: auth.RoleAdmin, Active: true}))
	must(t, s.CreateMembership(ctx(), auth.Membership{UserID: "b", TenantID: "t1", Role: auth.RoleAdmin, Active: true}))
	must(t, s.CreateMembership(ctx(), auth.Membership{UserID: "m", TenantID: "t1", Role: auth.RoleMember, Active: true}))
	must(t, s.SetMemberRole(ctx(), "t1", "m", auth.RoleAdmin))
	if m, _ := s.Membership(ctx(), "m", "t1"); m.Role != auth.RoleAdmin {
		t.Fatalf("role not changed: %+v", m)
	}
	is(t, s.SetMemberRole(ctx(), "t1", "x", auth.RoleAdmin), auth.ErrNotFound)
	is(t, s.SetMemberRole(ctx(), "t2", "m", auth.RoleMember), auth.ErrNotFound)
	must(t, s.SetMemberRole(ctx(), "t1", "a", auth.RoleMember))
	must(t, s.SetMemberRole(ctx(), "t1", "b", auth.RoleMember))
	// m is now the last admin.
	is(t, s.SetMemberRole(ctx(), "t1", "m", auth.RoleMember), auth.ErrLastAdmin)
	if m, _ := s.Membership(ctx(), "m", "t1"); m.Role != auth.RoleAdmin || !m.Active {
		t.Fatalf("last admin changed: %+v", m)
	}
}

func memberDeactivate(t *testing.T, s auth.Store) {
	must(t, s.CreateUser(ctx(), user("a", "a@x.test")))
	must(t, s.CreateUser(ctx(), user("b", "b@x.test")))
	must(t, s.CreateUser(ctx(), user("m", "m@x.test")))
	must(t, s.CreateMembership(ctx(), auth.Membership{UserID: "a", TenantID: "t1", Role: auth.RoleAdmin, Active: true}))
	must(t, s.CreateMembership(ctx(), auth.Membership{UserID: "b", TenantID: "t1", Role: auth.RoleAdmin, Active: true}))
	must(t, s.CreateMembership(ctx(), auth.Membership{UserID: "m", TenantID: "t1", Role: auth.RoleMember, Active: true}))
	must(t, s.DeactivateMember(ctx(), "t1", "m"))
	if m, _ := s.Membership(ctx(), "m", "t1"); m.Active {
		t.Fatalf("still active: %+v", m)
	}
	if ms, _ := s.Memberships(ctx(), "m"); len(ms) != 0 {
		t.Fatalf("removed membership listed: %+v", ms)
	}
	is(t, s.DeactivateMember(ctx(), "t1", "m"), auth.ErrNotFound)
	is(t, s.DeactivateMember(ctx(), "t2", "m"), auth.ErrNotFound)
	must(t, s.DeactivateMember(ctx(), "t1", "a"))
	is(t, s.DeactivateMember(ctx(), "t1", "b"), auth.ErrLastAdmin)
	if m, _ := s.Membership(ctx(), "b", "t1"); !m.Active || m.Role != auth.RoleAdmin {
		t.Fatalf("last admin removed: %+v", m)
	}
}

func tenantInvitations(t *testing.T, s auth.Store) {
	exp := t0.Add(time.Hour)
	must(t, s.CreateInvitation(ctx(), inv("i1", "a@x.test", exp)))
	must(t, s.CreateInvitation(ctx(), inv("i2", "b@x.test", exp)))
	must(t, s.CreateInvitation(ctx(), auth.Invitation{ID: "i3", TenantID: "t1", Email: "c@x.test", Role: auth.RoleMember, ExpiresAt: exp, Revoked: true}))
	must(t, s.CreateInvitation(ctx(), auth.Invitation{ID: "i4", TenantID: "t1", Email: "d@x.test", Role: auth.RoleMember, ExpiresAt: exp, Accepted: true}))
	must(t, s.CreateInvitation(ctx(), auth.Invitation{ID: "i5", TenantID: "t2", Email: "e@x.test", Role: auth.RoleMember, ExpiresAt: exp}))
	must(t, s.CreateInvitation(ctx(), auth.Invitation{ID: "i6", TenantID: "t1", Email: "f@x.test", Role: auth.RoleMember, ExpiresAt: t0}))
	got, err := s.PendingTenantInvitations(ctx(), "t1", t0)
	must(t, err)
	if len(got) != 2 || got[0].ID != "i1" || got[1].ID != "i2" {
		t.Fatalf("got %+v", got)
	}
}

// Two admins demote or remove each other at the same instant; exactly one may succeed.
func lastAdminRace(t *testing.T, s auth.Store) {
	try := func(tenant, op string) (ok, last int32) {
		u1, u2 := op+"1", op+"2"
		must(t, s.CreateUser(ctx(), user(u1, u1+"@x.test")))
		must(t, s.CreateUser(ctx(), user(u2, u2+"@x.test")))
		must(t, s.CreateMembership(ctx(), auth.Membership{UserID: u1, TenantID: tenant, Role: auth.RoleAdmin, Active: true}))
		must(t, s.CreateMembership(ctx(), auth.Membership{UserID: u2, TenantID: tenant, Role: auth.RoleAdmin, Active: true}))
		var won, denied atomic.Int32
		race(2, func(i int) {
			var err error
			if op == "role" {
				err = s.SetMemberRole(ctx(), tenant, []string{u1, u2}[i], auth.RoleMember)
			} else {
				err = s.DeactivateMember(ctx(), tenant, []string{u1, u2}[i])
			}
			switch {
			case err == nil:
				won.Add(1)
			case errors.Is(err, auth.ErrLastAdmin):
				denied.Add(1)
			default:
				t.Error(err)
			}
		})
		return won.Load(), denied.Load()
	}
	for i, op := range []string{"role", "remove"} {
		tenant := fmt.Sprintf("race%d", i)
		ok, last := try(tenant, op)
		if ok != 1 || last != 1 {
			t.Fatalf("%s: ok=%d last=%d", op, ok, last)
		}
		rows, err := s.ListMembers(ctx(), tenant)
		must(t, err)
		admins := 0
		for _, r := range rows {
			if r.Active && r.Role == auth.RoleAdmin {
				admins++
			}
		}
		if admins != 1 {
			t.Fatalf("%s left %d admins", op, admins)
		}
	}
}

func acceptRace(t *testing.T, s auth.Store) {
	const n = 20
	must(t, s.CreateInvitation(ctx(), inv("i", "a@x.test", t0.Add(time.Hour))))
	must(t, s.CreateUser(ctx(), user("u", "a@x.test")))
	var ok, notFound, already atomic.Int32
	race(n, func(int) {
		_, err := s.AcceptInvitation(ctx(), "i", "u", t0)
		switch {
		case err == nil:
			ok.Add(1)
		case errors.Is(err, auth.ErrNotFound):
			notFound.Add(1)
		case errors.Is(err, auth.ErrAlreadyMember):
			already.Add(1)
		default:
			t.Error(err)
		}
	})
	if ok.Load() != 1 || ok.Load()+notFound.Load()+already.Load() != n {
		t.Fatalf("ok=%d notFound=%d already=%d", ok.Load(), notFound.Load(), already.Load())
	}
	ms, _ := s.Memberships(ctx(), "u")
	if len(ms) != 1 {
		t.Fatalf("memberships %+v", ms)
	}
}

// Two live invitations to different roles for one tenant, accepted concurrently: one wins and the
// other cannot change the active membership.
func acceptSameUserRace(t *testing.T, s auth.Store) {
	exp := t0.Add(time.Hour)
	must(t, s.CreateUser(ctx(), user("u", "a@x.test")))
	a := inv("ia", "a@x.test", exp)
	a.Role = auth.RoleAdmin
	must(t, s.CreateInvitation(ctx(), a))
	must(t, s.CreateInvitation(ctx(), inv("im", "a@x.test", exp)))
	var ok atomic.Int32
	race(2, func(i int) {
		_, err := s.AcceptInvitation(ctx(), []string{"ia", "im"}[i], "u", t0)
		if err == nil {
			ok.Add(1)
		} else if !errors.Is(err, auth.ErrAlreadyMember) {
			t.Error(err)
		}
	})
	if ok.Load() != 1 {
		t.Fatalf("%d grants for one tenant, want 1", ok.Load())
	}
}

// Each sequence forces one side of the race to complete before the other starts.
func oidcGeneration(t *testing.T, s auth.Store) {
	must(t, s.CreateUserWithIdentity(ctx(), user("generation", "generation@example.test"), auth.GoogleIssuer, "subject"))
	get := func() auth.User {
		u, err := s.UserByIdentity(ctx(), auth.GoogleIssuer, "subject")
		must(t, err)
		return u
	}
	sess := func(hash string) auth.Session {
		return auth.Session{TokenHash: hash, UserID: "generation", CreatedAt: t0, ExpiresAt: t0.Add(time.Hour)}
	}
	old := get()
	must(t, s.ChangePassword(ctx(), old.ID, "new"))
	is(t, s.CreateSessionAtGeneration(ctx(), sess("stale-password"), old.AuthGeneration), auth.ErrNotFound)
	fresh := get()
	must(t, s.CreateSessionAtGeneration(ctx(), sess("before-password"), fresh.AuthGeneration))
	must(t, s.ChangePassword(ctx(), fresh.ID, "newer"))
	x, err := s.SessionByHash(ctx(), "before-password")
	must(t, err)
	if !x.Revoked {
		t.Fatal("password change left session live")
	}
	old = get()
	must(t, s.SetDisabled(ctx(), old.ID, true))
	is(t, s.CreateSessionAtGeneration(ctx(), sess("disabled"), old.AuthGeneration), auth.ErrNotFound)
	must(t, s.SetDisabled(ctx(), old.ID, false))
	is(t, s.CreateSessionAtGeneration(ctx(), sess("stale-reenabled"), old.AuthGeneration), auth.ErrNotFound)
	fresh = get()
	must(t, s.CreateSessionAtGeneration(ctx(), sess("before-disable"), fresh.AuthGeneration))
	must(t, s.SetDisabled(ctx(), fresh.ID, true))
	must(t, s.SetDisabled(ctx(), fresh.ID, false))
	x, err = s.SessionByHash(ctx(), "before-disable")
	must(t, err)
	if !x.Revoked {
		t.Fatal("disable left session live")
	}
	fresh = get()
	must(t, s.CreateSessionAtGeneration(ctx(), sess("normal"), fresh.AuthGeneration))
	x, err = s.SessionByHash(ctx(), "normal")
	must(t, err)
	if x.Revoked {
		t.Fatal("normal session revoked")
	}
	is(t, s.CreateSessionAtGeneration(ctx(), sess("normal"), fresh.AuthGeneration), auth.ErrConflict)
}

func passwordChallengeGeneration(t *testing.T, s auth.Store) {
	must(t, s.CreateUser(ctx(), user("u", "u@x.test")))
	must(t, s.SetPasswordHash(ctx(), "u", "old"))
	initial, err := s.UserByID(ctx(), "u")
	must(t, err)
	// Issuance before disable is deleted; re-enabling must not restore it.
	must(t, s.PutPasswordChallenge(ctx(), chal("before", "u", t0.Add(time.Hour)), initial.PasswordHash, initial.AuthGeneration))
	must(t, s.SetDisabled(ctx(), "u", true))
	must(t, s.SetDisabled(ctx(), "u", false))
	_, err = s.BeginChallengeAttempt(ctx(), "before", t0, 5)
	is(t, err, auth.ErrNotFound)
	// A stale insertion must not delete a fresh challenge either.
	fresh, err := s.UserByID(ctx(), "u")
	must(t, err)
	must(t, s.PutPasswordChallenge(ctx(), chal("fresh", "u", t0.Add(time.Hour)), fresh.PasswordHash, fresh.AuthGeneration))
	is(t, s.PutPasswordChallenge(ctx(), chal("stale", "u", t0.Add(time.Hour)), initial.PasswordHash, initial.AuthGeneration), auth.ErrNotFound)
	_, err = s.BeginChallengeAttempt(ctx(), "fresh", t0, 5)
	must(t, err)
	_, err = s.BeginChallengeAttempt(ctx(), "stale", t0, 5)
	is(t, err, auth.ErrNotFound)
}

func oidcSecurityEpoch(t *testing.T, s auth.Store) {
	c := ctx()
	must(t, s.CreateUserWithIdentity(c, user("u", "u@epoch.test"), auth.GoogleIssuer, "existing"))
	must(t, s.CreateUser(c, user("other", "other@epoch.test")))
	start := func(name string) auth.OIDCState {
		must(t, s.PutOIDCState(c, auth.OIDCState{StateHash: name, ExpiresAt: t0.Add(time.Hour)}))
		st, err := s.ConsumeOIDCState(c, name, t0)
		must(t, err)
		return st
	}
	login := func(id, token string, st auth.OIDCState) error {
		u, err := s.UserByID(c, id)
		must(t, err)
		return s.CreateGoogleSession(c, auth.Session{UserID: id, TokenHash: token, CreatedAt: t0, ExpiresAt: t0.Add(time.Hour)}, u.AuthGeneration, st.SecurityEpoch)
	}
	st := start("before")
	must(t, s.ChangePassword(c, "other", "new"))
	must(t, login("u", "unrelated", st))
	must(t, s.ChangePassword(c, "u", "new"))
	is(t, login("u", "stale", st), auth.ErrNotFound)
	st = start("after")
	must(t, login("u", "fresh", st))
	must(t, s.SetDisabled(c, "u", true))
	must(t, s.SetDisabled(c, "u", false))
	is(t, login("u", "reenabled", st), auth.ErrNotFound)
	session, err := s.SessionByHash(c, "fresh")
	must(t, err)
	if !session.Revoked {
		t.Fatal("earlier session not revoked")
	}
	st = start("new-identity")
	must(t, s.CreateUserWithIdentity(c, user("new", "new@epoch.test"), auth.GoogleIssuer, "new-sub"))
	must(t, login("new", "new-session", st))
	must(t, s.SetPasswordHash(c, "new", "hash"))
	is(t, login("new", "new-stale", st), auth.ErrNotFound)
	is(t, login("new", "legacy", auth.OIDCState{}), auth.ErrNotFound)
	st = start("rollback")
	is(t, s.ChangePassword(c, "missing", "hash"), auth.ErrNotFound)
	must(t, login("new", "after-failed-change", st))
}

func googleAdmission(t *testing.T, s auth.Store) {
	c := ctx()
	now := time.Now().UTC()
	must(t, s.CreateInvitation(c, auth.Invitation{ID: "i", Email: "new@x.test", TenantID: "t", Role: "member", ExpiresAt: now.Add(time.Hour)}))
	must(t, s.PutOIDCState(c, auth.OIDCState{StateHash: "st", ExpiresAt: now.Add(time.Hour)}))
	st, err := s.ConsumeOIDCState(c, "st", now)
	must(t, err)
	u := user("new", "new@x.test")
	sess := auth.Session{UserID: u.ID, TokenHash: "token", CreatedAt: now, ExpiresAt: now.Add(time.Hour)}
	is(t, s.AdmitGoogleUser(c, u, auth.GoogleIssuer, "sub", sess, 0, "", func() time.Time { return now }), auth.ErrNotFound)
	_, err = s.UserByEmail(c, u.Email)
	is(t, err, auth.ErrNotFound)
	// Failed admission preserves the old family, including rotated descendants.
	must(t, s.CreateUser(c, user("other", "other@x.test")))
	must(t, s.CreateSession(c, auth.Session{UserID: "other", TokenHash: "old", CreatedAt: now, ExpiresAt: now.Add(time.Hour)}))
	must(t, s.RotateSession(c, "old", "other", "rotated", now))
	// A session collision must roll back user, identity and family revocation.
	must(t, s.CreateSession(c, auth.Session{UserID: "other", TokenHash: "token", CreatedAt: now, ExpiresAt: now.Add(time.Hour)}))
	is(t, s.AdmitGoogleUser(c, u, auth.GoogleIssuer, "sub", sess, st.SecurityEpoch, "old", func() time.Time { return now }), auth.ErrConflict)
	old, err := s.SessionByHash(c, "rotated")
	must(t, err)
	if old.Revoked {
		t.Fatal("failed admission revoked family")
	}
	_, err = s.UserByEmail(c, u.Email)
	is(t, err, auth.ErrNotFound)
	_, err = s.UserByIdentity(c, auth.GoogleIssuer, "sub")
	is(t, err, auth.ErrNotFound)
	must(t, s.RevokeInvitation(c, "i"))
	sess.TokenHash = "fresh"
	is(t, s.AdmitGoogleUser(c, u, auth.GoogleIssuer, "sub", sess, st.SecurityEpoch, "", func() time.Time { return now }), auth.ErrNotFound)
	_, err = s.UserByIdentity(c, auth.GoogleIssuer, "sub")
	is(t, err, auth.ErrNotFound)
	must(t, s.CreateInvitation(c, auth.Invitation{ID: "i2", Email: u.Email, TenantID: "t", Role: "member", ExpiresAt: now.Add(time.Hour)}))
	// Two callbacks for same identity: exactly one admits; loser cannot leave partial user.
	errs := make([]error, 2)
	race(2, func(i int) {
		candidate := u
		candidate.ID = fmt.Sprintf("new%d", i)
		session := sess
		session.UserID = candidate.ID
		session.TokenHash = fmt.Sprintf("fresh%d", i)
		errs[i] = s.AdmitGoogleUser(c, candidate, auth.GoogleIssuer, "sub", session, st.SecurityEpoch, "", func() time.Time { return now })
	})
	if !((errs[0] == nil && errors.Is(errs[1], auth.ErrConflict)) || (errs[1] == nil && errors.Is(errs[0], auth.ErrConflict))) {
		t.Fatalf("admission race: %v", errs)
	}
	resolved, err := s.UserByIdentity(c, auth.GoogleIssuer, "sub")
	must(t, err)
	if resolved.Email != u.Email {
		t.Fatalf("wrong identity: %+v", resolved)
	}
	// Successful admission revokes all descendants of the presented family.
	must(t, s.CreateInvitation(c, auth.Invitation{ID: "i3", Email: "third@x.test", TenantID: "t", Role: "member", ExpiresAt: now.Add(time.Hour)}))
	third := user("third", "third@x.test")
	must(t, s.AdmitGoogleUser(c, third, auth.GoogleIssuer, "third", auth.Session{UserID: third.ID, TokenHash: "third-session", CreatedAt: now, ExpiresAt: now.Add(time.Hour)}, st.SecurityEpoch, "old", func() time.Time { return now }))
	old, err = s.SessionByHash(c, "rotated")
	must(t, err)
	if !old.Revoked {
		t.Fatal("successful admission did not revoke family")
	}
	for i := range 2 {
		if errs[i] != nil {
			_, err = s.UserByID(c, fmt.Sprintf("new%d", i))
			is(t, err, auth.ErrNotFound)
		}
	}
}
