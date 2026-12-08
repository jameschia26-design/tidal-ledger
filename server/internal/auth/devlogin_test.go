package auth

import (
	"testing"
)

// The dev password-only switch must be impossible on a production origin, whatever the env says.
func TestDevPasswordOnlyRefusedOnProductionOrigin(t *testing.T) {
	base := map[string]string{
		"SAGE_ORIGIN":            "https://fig-tree.goodsoil.cc",
		"SAGE_CSRF_KEY":          "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
		"SAGE_PASSWORD_LOGIN":    "true",
		"SAGE_DEV_PASSWORD_ONLY": "true",
		"SAGE_DEV_ACCOUNTS":      "dev@example.test",
	}
	_, err := LoadConfig(func(k string) string { return base[k] })
	if err == nil {
		t.Fatal("dev password-only was accepted on the production origin")
	}
	if IsProductionOrigin("fig-tree.goodsoil.cc") != true || IsProductionOrigin("staging.example.test") {
		t.Fatal("production host detection is wrong")
	}
}

// A staging origin may use it, but only with an explicit account list.
func TestDevPasswordOnlyNeedsAccounts(t *testing.T) {
	env := map[string]string{
		"SAGE_ORIGIN":            "https://staging.example.test",
		"SAGE_CSRF_KEY":          "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
		"SAGE_PASSWORD_LOGIN":    "true",
		"SAGE_DEV_PASSWORD_ONLY": "true",
	}
	if _, err := LoadConfig(func(k string) string { return env[k] }); err == nil {
		t.Fatal("dev password-only started with no accounts listed")
	}
	env["SAGE_DEV_ACCOUNTS"] = "dev@example.test"
	c, err := LoadConfig(func(k string) string { return env[k] })
	if err != nil || !c.DevPasswordOnly || !c.DevAccounts["dev@example.test"] {
		t.Fatalf("%v %+v", err, c)
	}
}

// The listed account signs in with the password alone; an unlisted account still needs the code.
func TestDevPasswordOnlySignsInListedAccountOnly(t *testing.T) {
	e := newEnv(t, func(c *Config) {
		c.DevPasswordOnly = true
		c.DevAccounts = map[string]bool{"ann@example.test": true}
	})
	u := e.addUser("ann@example.test", true, pw)
	b := e.browser()
	w := b.login("ann@example.test", pw)
	if w.Code != 200 || !b.hasSession() || e.store.LiveSessions(u.ID) != 1 {
		t.Fatalf("%d %s", w.Code, body(w))
	}
	if e.mail.last() != "" {
		t.Fatal("dev sign-in still emailed a code")
	}

	e2 := newEnv(t, func(c *Config) {
		c.DevPasswordOnly = true
		c.DevAccounts = map[string]bool{"ann@example.test": true}
	})
	e2.addUser("bob@example.test", true, pw)
	b2 := e2.browser()
	if w := b2.login("bob@example.test", pw); w.Code != 202 || b2.hasSession() {
		t.Fatalf("unlisted account bypassed the code: %d %s", w.Code, body(w))
	}
}

// With the switch off, the listed account still needs the emailed code.
func TestDevAccountStillNeedsCodeWhenSwitchOff(t *testing.T) {
	e := newEnv(t, func(c *Config) {
		c.DevAccounts = map[string]bool{"ann@example.test": true}
	})
	u := e.addUser("ann@example.test", true, pw)
	b := e.browser()
	if w := b.login("ann@example.test", pw); w.Code != 202 || b.hasSession() || e.store.LiveSessions(u.ID) != 0 {
		t.Fatalf("%d %s", w.Code, body(w))
	}
}
