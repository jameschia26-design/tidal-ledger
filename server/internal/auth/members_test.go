package auth

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func membersPath(tid string) string { return "/api/v1/tenants/" + tid + "/members" }
func memberRolePath(tid, uid string) string {
	return membersPath(tid) + "/" + uid + "/role"
}
func memberRemovePath(tid, uid string) string {
	return membersPath(tid) + "/" + uid + "/remove"
}

func (b *browser) binding() string {
	var me map[string]any
	_ = json.Unmarshal(b.me().Body.Bytes(), &me)
	binding, _ := me["session_binding"].(string)
	return binding
}

func (b *browser) memberGet(path string) *httptest.ResponseRecorder {
	return b.do("GET", path, nil, map[string]string{"X-Session-Binding": b.binding()})
}

func (b *browser) memberPost(path string, body any) *httptest.ResponseRecorder {
	return b.do("POST", path, body, map[string]string{"Origin": origin, headerCSRF: b.csrf(), "X-Session-Binding": b.binding()})
}

type memberListBody struct {
	Members []struct {
		UserID string `json:"userId"`
		Email  string `json:"email"`
		Role   string `json:"role"`
		Active bool   `json:"active"`
	} `json:"members"`
	Invitations []struct {
		ID        string `json:"id"`
		Email     string `json:"email"`
		Role      string `json:"role"`
		ExpiresAt string `json:"expiresAt"`
	} `json:"invitations"`
}

func TestAdminListsMembersAndPendingInvitations(t *testing.T) {
	e, ab, admin, _ := accessEnv(t)
	member := e.addUser("member@example.test", true, pw)
	e.member(member, "t1", RoleMember)
	gone := e.addUser("gone@example.test", true, pw)
	e.member(gone, "t1", RoleMember)
	if err := e.store.RemoveMembership(context.Background(), gone.ID, "t1"); err != nil {
		t.Fatal(err)
	}
	e.invite("inv", "t1", "pending@example.test", RoleMember)

	w := ab.memberGet(membersPath("t1"))
	if w.Code != 200 {
		t.Fatalf("list %d %s", w.Code, body(w))
	}
	var got memberListBody
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if len(got.Members) != 2 || got.Members[0].UserID != admin.ID || got.Members[1].UserID != member.ID {
		t.Fatalf("members %+v", got.Members)
	}
	if got.Members[1].Email != member.Email || got.Members[1].Role != RoleMember || !got.Members[1].Active {
		t.Fatalf("member fields %+v", got.Members[1])
	}
	for _, m := range got.Members {
		if m.UserID == gone.ID {
			t.Fatal("inactive member listed")
		}
	}
	if len(got.Invitations) != 1 || got.Invitations[0].ID != "inv" || got.Invitations[0].Email != "pending@example.test" ||
		got.Invitations[0].Role != RoleMember || got.Invitations[0].ExpiresAt == "" {
		t.Fatalf("invitations %+v", got.Invitations)
	}

	// A plain member and an admin of another tenant cannot list.
	mb := e.browser()
	mb.signIn(member.Email)
	if w := mb.memberGet(membersPath("t1")); w.Code != 403 {
		t.Fatal("plain member listed", w.Code)
	}
	otherAdmin := e.addUser("other-admin@example.test", true, pw)
	e.member(otherAdmin, "t2", RoleAdmin)
	ob := e.browser()
	ob.signIn(otherAdmin.Email)
	if w := ob.memberGet(membersPath("t1")); w.Code != 403 {
		t.Fatal("cross-tenant admin listed", w.Code)
	}
	if w := ob.memberGet(membersPath("t2")); w.Code != 200 || strings.Contains(body(w), admin.ID) {
		t.Fatal("tenant leaked across memberships", body(w))
	}
}

func TestMemberRoleChangeAndRemoval(t *testing.T) {
	e, ab, admin, _ := accessEnv(t)
	member := e.addUser("member@example.test", true, pw)
	e.member(member, "t1", RoleMember)
	mb := e.browser()
	mb.signIn(member.Email)

	if w := ab.memberPost(memberRolePath("t1", member.ID), map[string]string{"role": RoleAdmin}); w.Code != 200 {
		t.Fatalf("promote %d %s", w.Code, body(w))
	}
	if m, _ := e.store.Membership(context.Background(), member.ID, "t1"); m.Role != RoleAdmin {
		t.Fatalf("role %+v", m)
	}
	if w := ab.memberPost(memberRolePath("t1", member.ID), map[string]string{"role": RoleMember}); w.Code != 200 {
		t.Fatalf("demote %d %s", w.Code, body(w))
	}

	// An unknown target, an inactive target and a target in another tenant are all 404.
	for _, uid := range []string{"ghost", member.ID + "x"} {
		if w := ab.memberPost(memberRolePath("t1", uid), map[string]string{"role": RoleAdmin}); w.Code != 404 {
			t.Fatalf("unknown target %s: %d", uid, w.Code)
		}
	}
	outsider := e.addUser("outsider@example.test", true, pw)
	e.member(outsider, "t2", RoleMember)
	if w := ab.memberPost(memberRemovePath("t1", outsider.ID), nil); w.Code != 404 {
		t.Fatal("cross-tenant target", w.Code)
	}

	if w := ab.memberPost(memberRemovePath("t1", member.ID), nil); w.Code != 200 {
		t.Fatalf("remove %d %s", w.Code, body(w))
	}
	if m, _ := e.store.Membership(context.Background(), member.ID, "t1"); m.Active {
		t.Fatalf("still active %+v", m)
	}
	// The account survives; the tenant disappears from its memberships on the next request.
	if ms, _ := e.store.Memberships(context.Background(), member.ID); len(ms) != 0 {
		t.Fatalf("memberships %+v", ms)
	}
	if w := mb.me(); w.Code != 200 || strings.Contains(body(w), "t1") {
		t.Fatalf("removed member still sees tenant: %d %s", w.Code, body(w))
	}

	audit := e.store.Audit()
	var actions []string
	for _, ev := range audit {
		if ev.Actor != admin.ID {
			t.Fatalf("audit actor %+v", ev)
		}
		actions = append(actions, ev.Action)
	}
	if strings.Join(actions, ",") != "member.role,member.role,member.remove" {
		t.Fatalf("audit %v", actions)
	}
}

func TestLastAdminProtected(t *testing.T) {
	e, ab, admin, _ := accessEnv(t)
	if w := ab.memberPost(memberRemovePath("t1", admin.ID), nil); w.Code != 409 || !strings.Contains(body(w), "last_admin") {
		t.Fatalf("self remove %d %s", w.Code, body(w))
	}
	if w := ab.memberPost(memberRolePath("t1", admin.ID), map[string]string{"role": RoleMember}); w.Code != 409 || !strings.Contains(body(w), "last_admin") {
		t.Fatalf("self demote %d %s", w.Code, body(w))
	}
	if m, _ := e.store.Membership(context.Background(), admin.ID, "t1"); !m.Active || m.Role != RoleAdmin {
		t.Fatalf("last admin changed %+v", m)
	}

	// With a second admin the same actions are allowed.
	second := e.addUser("second@example.test", true, pw)
	e.member(second, "t1", RoleAdmin)
	if w := ab.memberPost(memberRolePath("t1", second.ID), map[string]string{"role": RoleMember}); w.Code != 200 {
		t.Fatalf("demote second %d %s", w.Code, body(w))
	}
	if w := ab.memberPost(memberRemovePath("t1", second.ID), nil); w.Code != 200 {
		t.Fatalf("remove second %d %s", w.Code, body(w))
	}
	// Now the acting admin is the last one again.
	if w := ab.memberPost(memberRemovePath("t1", admin.ID), nil); w.Code != 409 {
		t.Fatalf("last admin removed %d %s", w.Code, body(w))
	}
}

func TestMemberSelfRemovalAllowedWithAnotherAdmin(t *testing.T) {
	e, ab, admin, _ := accessEnv(t)
	second := e.addUser("second@example.test", true, pw)
	e.member(second, "t1", RoleAdmin)
	if w := ab.memberPost(memberRemovePath("t1", admin.ID), nil); w.Code != 200 {
		t.Fatalf("%d %s", w.Code, body(w))
	}
	if w := ab.memberGet(membersPath("t1")); w.Code != 403 {
		t.Fatal("removed admin still served", w.Code)
	}
	sb := e.browser()
	sb.signIn(second.Email)
	if w := sb.memberGet(membersPath("t1")); w.Code != 200 {
		t.Fatal("remaining admin lost access", w.Code)
	}
}

func TestMemberRoutesRequireSessionBinding(t *testing.T) {
	e, ab, _, _ := accessEnv(t)
	member := e.addUser("member@example.test", true, pw)
	e.member(member, "t1", RoleMember)
	binding := ab.binding()
	if binding == "" {
		t.Fatal("no binding")
	}
	if w := ab.do("GET", membersPath("t1"), nil, map[string]string{"X-Session-Binding": "wrong"}); w.Code != 403 {
		t.Fatal("wrong binding listed", w.Code)
	}
	if w := ab.get(membersPath("t1")); w.Code != 403 {
		t.Fatal("missing binding listed", w.Code)
	}
	if w := e.browser().memberGet(membersPath("t1")); w.Code != 401 {
		t.Fatal("anonymous listed", w.Code)
	}
	for _, p := range []string{memberRolePath("t1", member.ID), memberRemovePath("t1", member.ID)} {
		if w := ab.do("POST", p, map[string]string{"role": RoleAdmin}, map[string]string{"Origin": origin, headerCSRF: ab.csrf()}); w.Code != 403 {
			t.Fatalf("missing binding %s: %d", p, w.Code)
		}
		if w := ab.do("POST", p, map[string]string{"role": RoleAdmin}, map[string]string{"Origin": origin, headerCSRF: ab.csrf(), "X-Session-Binding": "wrong"}); w.Code != 403 {
			t.Fatalf("wrong binding %s: %d", p, w.Code)
		}
	}
	if w := ab.memberGet(membersPath("t1")); w.Code != 200 {
		t.Fatal("correct binding rejected", w.Code)
	}
	if w := ab.memberPost(memberRolePath("t1", member.ID), map[string]string{"role": RoleAdmin}); w.Code != 200 {
		t.Fatal("correct binding role", w.Code)
	}
	if w := ab.memberPost(memberRemovePath("t1", member.ID), nil); w.Code != 200 {
		t.Fatal("correct binding remove", w.Code)
	}
}

func TestMemberRoleValidationAndRateLimit(t *testing.T) {
	e, ab, _, _ := accessEnv(t)
	member := e.addUser("member@example.test", true, pw)
	e.member(member, "t1", RoleMember)
	if w := ab.memberPost(memberRolePath("t1", member.ID), map[string]string{"role": "owner"}); w.Code != 400 {
		t.Fatalf("invalid role %d %s", w.Code, body(w))
	}
	if w := ab.memberPost(memberRolePath("t1", member.ID), map[string]string{"role": ""}); w.Code != 400 {
		t.Fatalf("empty role %d %s", w.Code, body(w))
	}

	e.cfg.InviteIP = Limit{4, time.Hour}
	e.svc = e.build()
	if w := ab.memberPost(memberRolePath("t1", member.ID), map[string]string{"role": RoleAdmin}); w.Code != 200 {
		t.Fatalf("first %d %s", w.Code, body(w))
	}
	if w := ab.memberPost(memberRolePath("t1", member.ID), map[string]string{"role": RoleMember}); w.Code != 200 {
		t.Fatalf("second %d %s", w.Code, body(w))
	}
	if w := ab.memberPost(memberRolePath("t1", member.ID), map[string]string{"role": RoleAdmin}); w.Code != 429 {
		t.Fatalf("rate limit %d %s", w.Code, body(w))
	}
}
