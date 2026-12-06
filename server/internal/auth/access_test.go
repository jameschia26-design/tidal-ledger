package auth

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

// accessEnv: admin of t1 (password login), a plain member of t1, and an admin of t2.
func accessEnv(t *testing.T) (*env, *browser, User, User) {
	e := newEnv(t, func(c *Config) {
		c.InviteIP.Max = 1000
		c.CodeCool.Max = 1000
		c.CodeAcct.Max = 1000
		c.CodeIP.Max = 1000
	})
	admin := e.addUser("admin@example.test", true, pw)
	e.member(admin, "t1", RoleAdmin)
	b := e.browser()
	b.signIn(admin.Email)
	return e, b, admin, e.addUser("other@example.test", true, pw)
}

func invitePath(tid string) string { return "/api/v1/tenants/" + tid + "/invitations" }

func TestOnlyActiveAdminsInviteAndRevoke(t *testing.T) {
	e, ab, admin, other := accessEnv(t)
	w := ab.post(invitePath("t1"), map[string]string{"email": "New@Example.test", "role": RoleMember})
	if w.Code != 201 {
		t.Fatal(w.Code, body(w))
	}
	pend, _ := e.store.PendingInvitations(context.Background(), "new@example.test", e.clock.Now())
	if len(pend) != 1 || pend[0].Role != RoleMember || pend[0].TenantID != "t1" || pend[0].CreatedBy != admin.ID ||
		!pend[0].ExpiresAt.Equal(e.clock.Now().Add(7*24*time.Hour)) {
		t.Fatalf("%+v", pend)
	}
	id := pend[0].ID
	// invite grants nothing by delivery alone
	if ms, _ := e.store.Memberships(context.Background(), other.ID); len(ms) != 0 {
		t.Fatal()
	}
	// invalid role / email
	for _, bad := range []map[string]string{{"email": "x@example.test", "role": "owner"}, {"email": "bad", "role": RoleMember}, {"email": "x@example.test", "role": ""}} {
		if w := ab.post(invitePath("t1"), bad); w.Code != 400 {
			t.Fatalf("%v %d", bad, w.Code)
		}
	}
	// plain member cannot invite or revoke
	m := e.addUser("mem@example.test", true, pw)
	e.member(m, "t1", RoleMember)
	mb := e.browser()
	mb.signIn(m.Email)
	if w := mb.post(invitePath("t1"), map[string]string{"email": "z@example.test", "role": RoleAdmin}); w.Code != 403 {
		t.Fatal("member invited", w.Code)
	}
	if w := mb.post(invitePath("t1")+"/"+id+"/revoke", nil); w.Code != 403 {
		t.Fatal("member revoked", w.Code)
	}
	// user without membership, and anonymous
	ob := e.browser()
	ob.signIn(other.Email)
	if w := ob.post(invitePath("t1"), map[string]string{"email": "z@example.test", "role": RoleMember}); w.Code != 403 {
		t.Fatal(w.Code)
	}
	anon := e.browser()
	if w := anon.post(invitePath("t1"), map[string]string{"email": "z@example.test", "role": RoleMember}); w.Code != 401 {
		t.Fatal(w.Code)
	}
	// cross-tenant: admin of t2 cannot act on t1, nor revoke t1's invitation via t2
	a2 := e.addUser("admin2@example.test", true, pw)
	e.member(a2, "t2", RoleAdmin)
	b2 := e.browser()
	b2.signIn(a2.Email)
	if w := b2.post(invitePath("t1"), map[string]string{"email": "z@example.test", "role": RoleMember}); w.Code != 403 {
		t.Fatal(w.Code)
	}
	if w := b2.post(invitePath("t2")+"/"+id+"/revoke", nil); w.Code != 403 {
		t.Fatal("cross-tenant revoke", w.Code)
	}
	if inv, _ := e.store.InvitationByID(context.Background(), id); inv.Revoked {
		t.Fatal("revoked")
	}
	// the admin can revoke
	if w := ab.post(invitePath("t1")+"/"+id+"/revoke", nil); w.Code != 200 {
		t.Fatal(w.Code)
	}
	if inv, _ := e.store.InvitationByID(context.Background(), id); !inv.Revoked {
		t.Fatal("not revoked")
	}
	// audit carries no secrets
	got := e.store.Audit()
	if len(got) != 2 || got[0].Action != "invitation.create" || got[1].Action != "invitation.revoke" {
		t.Fatalf("%+v", got)
	}
}

func TestAdminRemovalAndDisableAreImmediate(t *testing.T) {
	e, ab, admin, _ := accessEnv(t)
	if w := ab.post(invitePath("t1"), map[string]string{"email": "a@example.test", "role": RoleMember}); w.Code != 201 {
		t.Fatal(w.Code)
	}
	e.store.RemoveMembership(context.Background(), admin.ID, "t1")
	if w := ab.post(invitePath("t1"), map[string]string{"email": "b@example.test", "role": RoleMember}); w.Code != 403 {
		t.Fatal("removed admin still works", w.Code)
	}
	e.member(admin, "t2", RoleAdmin)
	e.store.SetDisabled(context.Background(), admin.ID, true) // no session revoke: check is per request
	if w := ab.post(invitePath("t2"), map[string]string{"email": "b@example.test", "role": RoleMember}); w.Code != 401 {
		t.Fatal("disabled admin still works", w.Code)
	}
}

func inviteFor(t *testing.T, e *env, ab *browser, email, role string) string {
	t.Helper()
	if w := ab.post(invitePath("t1"), map[string]string{"email": email, "role": role}); w.Code != 201 {
		t.Fatal(w.Code)
	}
	p, _ := e.store.PendingInvitations(context.Background(), email, e.clock.Now())
	return p[len(p)-1].ID
}

func TestAcceptRequirements(t *testing.T) {
	e, ab, _, other := accessEnv(t)
	id := inviteFor(t, e, ab, other.Email, RoleMember)
	ob := e.browser()
	ob.signIn(other.Email)
	// Before acceptance: sees only own pending invitation, nothing else
	w := ob.get("/api/v1/invitations")
	if w.Code != 200 || !strings.Contains(body(w), id) {
		t.Fatal(body(w))
	}
	if !strings.Contains(body(w), `"id":`) || strings.Contains(body(w), `"ID":`) {
		t.Fatalf("invitation JSON field casing: %s", body(w))
	}
	if w := ob.me(); strings.Contains(body(w), "t1") {
		t.Fatal("membership before acceptance")
	}
	if ms, _ := e.store.Memberships(context.Background(), other.ID); len(ms) != 0 {
		t.Fatal("granted by invite delivery")
	}
	// GET never accepts
	if w := ob.get("/api/v1/invitations/" + id + "/accept"); w.Code == 200 || w.Code == 201 {
		t.Fatal(w.Code)
	}
	// Anonymous
	if w := e.browser().post("/api/v1/invitations/"+id+"/accept", nil); w.Code != 401 {
		t.Fatal(w.Code)
	}
	// wrong user (different email) cannot accept someone else's invite
	e.addUser("mallory@example.test", true, pw)
	mb := e.browser()
	mb.signIn("mallory@example.test")
	if w := mb.post("/api/v1/invitations/"+id+"/accept", nil); w.Code != 404 {
		t.Fatal(w.Code)
	}
	if w := mb.get("/api/v1/invitations"); strings.Contains(body(w), id) {
		t.Fatal("invitation id leaked to other user")
	}
	// explicit acceptance works and rotates the session
	old := ob.cookies[cookieSession]
	if w := ob.post("/api/v1/invitations/"+id+"/accept", nil); w.Code != 200 {
		t.Fatal(w.Code, body(w))
	}
	if ob.cookies[cookieSession] == old || ob.cookies[cookieSession] == "" {
		t.Fatal("session not rotated")
	}
	oldB := e.browser()
	oldB.cookies[cookieSession] = old
	if oldB.me().Code != 401 {
		t.Fatal("old session still valid")
	}
	if m, err := e.store.Membership(context.Background(), other.ID, "t1"); err != nil || m.Role != RoleMember || !m.Active {
		t.Fatal(m, err)
	}
	// reuse of consumed invitation
	if w := ob.post("/api/v1/invitations/"+id+"/accept", nil); w.Code != 404 {
		t.Fatal(w.Code)
	}
}

func TestAcceptFailures(t *testing.T) {
	type tc struct {
		name  string
		setup func(e *env, id string, u User)
	}
	for _, c := range []tc{
		{"revoked", func(e *env, id string, u User) { e.store.RevokeInvitation(context.Background(), id) }},
		{"expired", func(e *env, id string, u User) { e.clock.Add(InviteTTL) }},
		{"disabled user", func(e *env, id string, u User) { e.store.SetDisabled(context.Background(), u.ID, true) }},
		{"unverified email", func(e *env, id string, u User) {
			e.store.mu.Lock()
			u.EmailVerified = false
			e.store.users[u.ID] = u
			e.store.mu.Unlock()
		}},
	} {
		t.Run(c.name, func(t *testing.T) {
			e, ab, _, other := accessEnv(t)
			id := inviteFor(t, e, ab, other.Email, RoleMember)
			ob := e.browser()
			ob.signIn(other.Email)
			c.setup(e, id, other)
			w := ob.post("/api/v1/invitations/"+id+"/accept", nil)
			if w.Code == 200 {
				t.Fatal("accepted")
			}
			if ms, _ := e.store.Memberships(context.Background(), other.ID); len(ms) != 0 {
				t.Fatal("membership created")
			}
		})
	}
}

func TestAcceptRaceOneMembershipNoRoleOverwrite(t *testing.T) {
	e, ab, _, other := accessEnv(t)
	id1 := inviteFor(t, e, ab, other.Email, RoleMember)
	ob := e.browser()
	ob.signIn(other.Email)
	var wg sync.WaitGroup
	var mu sync.Mutex
	ok := 0
	for i := 0; i < 16; i++ {
		c := ob.clone()
		wg.Add(1)
		go func() {
			defer wg.Done()
			if c.post("/api/v1/invitations/"+id1+"/accept", nil).Code == 200 {
				mu.Lock()
				ok++
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	if ok != 1 {
		t.Fatalf("%d accepted", ok)
	}
	// A later admin invitation cannot change the existing role.
	id2 := inviteFor(t, e, ab, other.Email, RoleAdmin)
	ob2 := e.browser()
	ob2.signIn(other.Email)
	if w := ob2.post("/api/v1/invitations/"+id2+"/accept", nil); w.Code != 409 {
		t.Fatal(w.Code)
	}
	if m, _ := e.store.Membership(context.Background(), other.ID, "t1"); m.Role != RoleMember {
		t.Fatal("role overwritten")
	}
	// Then it cannot invite anyone.
	if w := ob2.post(invitePath("t1"), map[string]string{"email": "q@example.test", "role": RoleMember}); w.Code != 403 {
		t.Fatal(w.Code)
	}
}

func TestProtectedRoutesDefaultDeny(t *testing.T) {
	e, ab, _, other := accessEnv(t)
	var hit int
	prot := e.svc.RequireMember("", func(w http.ResponseWriter, r *http.Request, p Principal, m Membership) {
		hit++
		w.Write([]byte("data:" + m.TenantID))
	})
	mux := http.NewServeMux()
	mux.Handle("GET /t/{tid}/data", prot)
	call := func(b *browser, tid string) int {
		r := httptest.NewRequest("GET", "/t/"+tid+"/data", nil)
		for k, v := range b.cookies {
			r.AddCookie(&http.Cookie{Name: k, Value: v})
		}
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, r)
		return w.Code
	}
	ob := e.browser()
	ob.signIn(other.Email)
	if call(e.browser(), "t1") != 401 || call(ob, "t1") != 403 {
		t.Fatal("uninvited or anonymous reached data")
	}
	if call(ab, "t1") != 200 || call(ab, "t2") != 403 {
		t.Fatal("tenant isolation")
	}
	if hit != 1 {
		t.Fatal(hit)
	}
	// removal and revocation immediate
	admin, _ := e.store.UserByEmail(context.Background(), "admin@example.test")
	e.store.RemoveMembership(context.Background(), admin.ID, "t1")
	if call(ab, "t1") != 403 {
		t.Fatal("removed member still served")
	}
	// storage error fails closed
	e.store.FailOn = func(op string) error {
		if op == "Membership" {
			return errors.New("db")
		}
		return nil
	}
	if call(ab, "t1") != 503 {
		t.Fatal("not closed")
	}
	// The auth handler exposes no accounting, backup or sample data routes.
	for _, p := range []string{"/api/v1/companies", "/api/v1/backups", "/api/v1/trial-balance", "/api/v1/tenants/t1/journal", "/inspect"} {
		for _, m := range []string{"GET", "POST"} {
			r := httptest.NewRequest(m, p, nil)
			w := httptest.NewRecorder()
			e.h.ServeHTTP(w, r)
			if w.Code != 404 && w.Code != 405 {
				t.Fatalf("%s %s %d", m, p, w.Code)
			}
		}
	}
	var _ Store = e.store
}

func TestAuditHasNoSecrets(t *testing.T) {
	e, ab, _, other := accessEnv(t)
	id := inviteFor(t, e, ab, other.Email, RoleMember)
	ob := e.browser()
	ob.signIn(other.Email)
	ob.post("/api/v1/invitations/"+id+"/accept", nil)
	for _, ev := range e.store.Audit() {
		s := ev.Actor + ev.Action + ev.Target
		for _, secret := range []string{pw, ob.cookies[cookieSession], ab.cookies[cookieSession], e.mail.last()} {
			if secret != "" && strings.Contains(s, secret) {
				t.Fatal("secret in audit")
			}
		}
	}
	if n := len(e.store.Audit()); n != 2 {
		t.Fatal(n)
	}
	if strings.Contains(e.logs.String(), pw) {
		t.Fatal("password in logs")
	}
}

type rotationHookStore struct {
	Store
	before, after func()
}

func (s rotationHookStore) AcceptInvitationAndRotate(ctx context.Context, id, userID, oldHash, newHash string, now time.Time) (Membership, error) {
	if s.before != nil {
		s.before()
	}
	m, err := s.Store.AcceptInvitationAndRotate(ctx, id, userID, oldHash, newHash, now)
	if s.after != nil {
		s.after()
	}
	return m, err
}

func TestAcceptPasswordChangeDuringRotation(t *testing.T) {
	for _, order := range []string{"change first", "rotation first", "rotation failure"} {
		t.Run(order, func(t *testing.T) {
			e, ab, _, u := accessEnv(t)
			id := inviteFor(t, e, ab, u.Email, RoleMember)
			b := e.browser()
			b.signIn(u.Email)
			old := b.cookies[cookieSession]
			hook := rotationHookStore{Store: e.store}
			change := func() {
				if err := e.svc.EnrollPassword(bg, u.ID, "a different password"); err != nil {
					t.Fatal(err)
				}
			}
			switch order {
			case "change first":
				hook.before = change
			case "rotation first":
				hook.after = change
			case "rotation failure":
				e.store.FailOn = func(op string) error {
					if op == "AcceptInvitationAndRotate" {
						return context.DeadlineExceeded
					}
					return nil
				}
			}
			e.deps.Store = hook
			e.svc = e.build()
			w := b.post("/api/v1/invitations/"+id+"/accept", nil)
			want := map[string]int{"change first": 401, "rotation first": 200, "rotation failure": 503}[order]
			if w.Code != want {
				t.Fatalf("status %d, want %d", w.Code, want)
			}
			e.store.FailOn = nil
			m, err := e.store.Membership(bg, u.ID, "t1")
			if order == "rotation first" {
				if err != nil || !m.Active {
					t.Fatalf("membership missing: %+v %v", m, err)
				}
			} else if !errors.Is(err, ErrNotFound) {
				t.Fatalf("membership granted on failure: %+v %v", m, err)
			}
			if order == "rotation failure" {
				if b.cookies[cookieSession] != old || b.me().Code != 200 {
					t.Fatal("failure should preserve original session")
				}
			} else if b.me().Code != 401 {
				t.Fatal("session survived password change")
			}
		})
	}
}

// When acceptance rotates before logout authenticates, the old cookie is rejected;
// the client must recheck the replacement session before attempting logout again.
func TestAcceptConcurrentLogoutOrder(t *testing.T) {
	for _, order := range []string{"logout first", "accept first"} {
		t.Run(order, func(t *testing.T) {
			e, ab, _, u := accessEnv(t)
			id := inviteFor(t, e, ab, u.Email, RoleMember)
			b := e.browser()
			b.signIn(u.Email)
			logout := b.clone()
			hook := rotationHookStore{Store: e.store}
			act := func() {
				if w := logout.logout(); w.Code != map[string]int{"logout first": 200, "accept first": 401}[order] {
					t.Fatalf("logout: %d", w.Code)
				}
			}
			if order == "logout first" {
				hook.before = act
			} else {
				hook.after = act
			}
			e.deps.Store = hook
			e.svc = e.build()
			w := b.post("/api/v1/invitations/"+id+"/accept", nil)
			if order == "logout first" {
				if w.Code != 401 {
					t.Fatalf("accept: %d", w.Code)
				}
				if _, err := e.store.Membership(bg, u.ID, "t1"); !errors.Is(err, ErrNotFound) {
					t.Fatalf("membership: %v", err)
				}
			} else {
				if w.Code != 200 {
					t.Fatalf("accept: %d", w.Code)
				}
				if m, err := e.store.Membership(bg, u.ID, "t1"); err != nil || !m.Active {
					t.Fatalf("membership: %+v %v", m, err)
				}
			}
			want := map[string]int{"logout first": 401, "accept first": 200}[order]
			if b.me().Code != want {
				t.Fatal("unexpected session state")
			}
		})
	}
}
