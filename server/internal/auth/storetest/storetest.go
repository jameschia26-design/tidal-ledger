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
		"UsersAndIdentities":      users,
		"ChallengeLifecycle":      challengeLifecycle,
		"ChallengeAttemptRace":    challengeAttemptRace,
		"ChallengeConsumeRace":    challengeConsumeRace,
		"OIDCState":               oidcState,
		"OIDCConsumeRace":         oidcConsumeRace,
		"Sessions":                sessions,
		"RateHit":                 rateHit,
		"RateHitRace":             rateHitRace,
		"Invitations":             invitations,
		"AcceptInvitationRace":    acceptRace,
		"AcceptInvitationOneUser": acceptSameUserRace,
		"Memberships":             memberships,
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
