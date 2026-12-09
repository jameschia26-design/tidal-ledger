package auth

import (
	"encoding/json"
	"testing"
)

// The browser reads memberships as {tenant, role}. A struct without json tags
// serialised as {Tenant, Role}, so every workspace screen saw no memberships.
func TestMeMembershipsUseTheKeysTheBrowserReads(t *testing.T) {
	e := newEnv(t)
	u := e.addUser("shape@example.test", true, pw)
	e.member(u, "t1", RoleAdmin)
	b := e.browser()
	b.signIn(u.Email)
	w := b.me()
	if w.Code != 200 {
		t.Fatalf("me %d %s", w.Code, w.Body)
	}
	var got struct {
		Memberships []map[string]any `json:"memberships"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if len(got.Memberships) != 1 || got.Memberships[0]["tenant"] != "t1" || got.Memberships[0]["role"] != RoleAdmin {
		t.Fatalf("memberships %v", got.Memberships)
	}
	if _, bad := got.Memberships[0]["Tenant"]; bad {
		t.Fatal("capitalised key leaked")
	}
}
