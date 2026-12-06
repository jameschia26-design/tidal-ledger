package auth

import (
	"context"
	"encoding/json"
	"maps"
	"reflect"
	"slices"
	"testing"
)

func TestAcceptSessionBinding(t *testing.T) {
	for _, tc := range []struct {
		name    string
		binding string
		status  int
	}{
		{"matching", "matching", 200},
		{"missing", "missing", 403},
		{"mismatch", "mismatch", 403},
		{"cross-user cookie", "cross-user", 403},
	} {
		t.Run(tc.name, func(t *testing.T) {
			e, admin, _, invited := accessEnv(t)
			id := inviteFor(t, e, admin, invited.Email, RoleMember)
			b := e.browser()
			b.signIn(invited.Email)
			var me map[string]any
			if err := json.Unmarshal(b.me().Body.Bytes(), &me); err != nil {
				t.Fatal(err)
			}
			binding := me["session_binding"].(string)
			if tc.binding == "cross-user" {
				// Cookie now represents invited user; binding came from another user's tab.
				var other map[string]any
				if err := json.Unmarshal(admin.me().Body.Bytes(), &other); err != nil {
					t.Fatal(err)
				}
				binding = other["session_binding"].(string)
			} else if tc.binding == "missing" {
				binding = ""
			} else if tc.binding == "mismatch" {
				binding = "wrong-binding"
			}
			csrf := b.csrf()
			oldCookie := b.cookies[cookieSession]
			type state struct {
				sessions    map[string]Session
				families    map[string]string
				memberships map[string]Membership
				invitations map[string]Invitation
				audit       []AuditEvent
				rate        map[string]rateWin
			}
			snapshot := func() state {
				e.store.mu.Lock()
				defer e.store.mu.Unlock()
				return state{maps.Clone(e.store.sess), maps.Clone(e.store.family), maps.Clone(e.store.mem), maps.Clone(e.store.inv), slices.Clone(e.store.audit), maps.Clone(e.store.rate)}
			}
			before := snapshot()
			hdr := map[string]string{"Origin": origin, headerCSRF: csrf}
			if tc.binding != "missing" {
				hdr["X-Session-Binding"] = binding
			}
			w := b.do("POST", "/api/v1/invitations/"+id+"/accept", nil, hdr)
			if w.Code != tc.status {
				t.Fatalf("status %d: %s", w.Code, w.Body)
			}
			if tc.status != 200 {
				if !reflect.DeepEqual(before, snapshot()) {
					t.Fatal("rejected request mutated store")
				}
				if len(w.Result().Cookies()) != 0 || b.cookies[cookieSession] != oldCookie {
					t.Fatal("rejected request changed cookies")
				}
				if b.me().Code != 200 {
					t.Fatal("session invalidated")
				}
				return
			}
			if b.cookies[cookieSession] == oldCookie {
				t.Fatal("session not rotated")
			}
			m, err := e.store.Membership(context.Background(), invited.ID, "t1")
			if err != nil || !m.Active || m.Role != RoleMember {
				t.Fatalf("membership: %+v, %v", m, err)
			}
		})
	}
}
