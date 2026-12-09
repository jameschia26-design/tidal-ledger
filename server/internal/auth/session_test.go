package auth

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func sessEnv(t *testing.T) (*env, *browser, User) {
	e := newEnv(t, func(c *Config) { c.CodeCool.Max = 1000; c.CodeAcct.Max = 1000 })
	u := e.addUser("ann@example.test", true, pw)
	b := e.browser()
	b.signIn(u.Email)
	return e, b, u
}

func TestSessionStoredHashedAndRotated(t *testing.T) {
	e, b, u := sessEnv(t)
	tok := b.cookies[cookieSession]
	if strings.Contains(e.store.Dump(), tok) {
		t.Fatal("raw token stored")
	}
	if _, err := e.store.SessionByHash(context.Background(), sha(tok)); err != nil {
		t.Fatal(err)
	}
	// new authentication yields a different token
	b2 := e.browser()
	b2.signIn(u.Email)
	if b2.cookies[cookieSession] == tok {
		t.Fatal("token reused")
	}
	// tampered / unknown token
	b3 := e.browser()
	b3.cookies[cookieSession] = tok + "x"
	if b3.me().Code != 401 {
		t.Fatal("tampered token")
	}
}

func TestSessionExpiryAndLogout(t *testing.T) {
	e, b, u := sessEnv(t)
	e.clock.Add(SessionTTL - time.Second)
	if b.me().Code != 200 {
		t.Fatal("expired early")
	}
	e.clock.Add(time.Second)
	if b.me().Code != 401 {
		t.Fatal("not expired at 12h")
	}
	// logout revokes server side, even if the client keeps the cookie
	b2 := e.browser()
	b2.signIn(u.Email)
	saved := b2.cookies[cookieSession]
	if w := b2.logout(); w.Code != 200 {
		t.Fatal(w.Code)
	}
	if b2.cookies[cookieSession] != saved {
		t.Fatal("logout changed cookie")
	}
	b3 := e.browser()
	b3.cookies[cookieSession] = saved
	if b3.me().Code != 401 || e.store.LiveSessions(u.ID) != 1 {
		t.Fatal("revoked session still valid")
	}
}

func TestLogoutStorageFailureKeepsCookieAndReports(t *testing.T) {
	e, b, _ := sessEnv(t)
	e.store.FailOn = func(op string) error {
		if op == "RevokeSession" {
			return errors.New("db")
		}
		return nil
	}
	if w := b.logout(); w.Code != 503 || b.cookies[cookieSession] == "" {
		t.Fatal(w.Code)
	}
}

func TestDisabledAndCredentialChangeRevoke(t *testing.T) {
	e, b, u := sessEnv(t)
	if err := e.svc.EnrollPassword(context.Background(), u.ID, "a brand new password"); err != nil {
		t.Fatal(err)
	}
	if b.me().Code != 401 {
		t.Fatal("credential change did not revoke")
	}
	b2 := e.browser()
	b2.login(u.Email, "a brand new password")
	b2.verify(e.mail.last())
	if b2.me().Code != 200 {
		t.Fatal()
	}
	e.svc.DisableUser(context.Background(), u.ID)
	if b2.me().Code != 401 {
		t.Fatal("disabled")
	}
	// disabled without explicit revoke also rejected per request
	e3, b3, u3 := sessEnv(t)
	e3.store.SetDisabled(context.Background(), u3.ID, true)
	if b3.me().Code != 401 {
		t.Fatal("disabled session valid")
	}
}

func TestSessionStorageFailureClosed(t *testing.T) {
	for _, op := range []string{"SessionByHash", "UserByID"} {
		e, b, _ := sessEnv(t)
		e.store.FailOn = func(o string) error {
			if o == op {
				return errors.New("db")
			}
			return nil
		}
		if w := b.me(); w.Code != 503 || strings.Contains(body(w), "ann@") {
			t.Fatal(op, w.Code)
		}
	}
}

func TestNoStoreOnEveryResponse(t *testing.T) {
	e, b, _ := sessEnv(t)
	for _, w := range []interface{ Header() http.Header }{
		b.me(), b.get("/api/v1/auth/csrf"), b.get("/api/v1/nonexistent"), e.browser().me(),
		b.do("POST", "/api/v1/auth/logout", nil, nil), b.gstart(""),
		e.browser().get("/api/v1/auth/google/callback"),
	} {
		if w.Header().Get("Cache-Control") != "no-store" {
			t.Fatal("missing no-store")
		}
		if w.Header().Get("Access-Control-Allow-Origin") != "" {
			t.Fatal("CORS header sent")
		}
	}
}

type unsafeRoute struct {
	path string
	body any
	auth bool // needs session
}

func TestCSRFAndOriginOnEveryUnsafeRoute(t *testing.T) {
	e, b, _ := sessEnv(t)
	admin := e.addUser("admin@example.test", true, pw)
	e.member(admin, "t1", RoleAdmin)
	ab := e.browser()
	ab.signIn(admin.Email)
	e.invite("inv", "t1", "ann@example.test", RoleMember)
	routes := []struct {
		name string
		b    *browser
		path string
		body any
	}{
		{"login", e.browser(), "/api/v1/auth/login", map[string]string{"email": "ann@example.test", "password": pw}},
		{"verify", e.browser(), "/api/v1/auth/login/verify", map[string]string{"code": "123456"}},
		{"logout", b, "/api/v1/auth/logout", nil},
		{"accept", b, "/api/v1/invitations/inv/accept", nil},
		{"invite", ab, invitePath("t1"), map[string]string{"email": "x@example.test", "role": RoleMember}},
		{"revoke", ab, invitePath("t1") + "/inv/revoke", nil},
		{"member role", ab, memberRolePath("t1", admin.ID), map[string]string{"role": RoleMember}},
		{"member remove", ab, memberRemovePath("t1", admin.ID), nil},
	}
	for _, rt := range routes {
		rt.b.csrf() // ensure the browser has a binding
		good := rt.b.csrf()
		for name, h := range map[string]map[string]string{
			"missing origin": {headerCSRF: good},
			"null origin":    {"Origin": "null", headerCSRF: good},
			"wrong origin":   {"Origin": "https://evil.example", headerCSRF: good},
			"prefix origin":  {"Origin": origin + ".evil.example", headerCSRF: good},
			"http origin":    {"Origin": "http://sage.test", headerCSRF: good},
			"missing csrf":   {"Origin": origin},
			"wrong csrf":     {"Origin": origin, headerCSRF: good[:len(good)-2] + "AA"},
			"empty csrf":     {"Origin": origin, headerCSRF: ""},
		} {
			w := rt.b.do("POST", rt.path, rt.body, h)
			if w.Code != 403 {
				t.Fatalf("%s/%s: %d %s", rt.name, name, w.Code, body(w))
			}
		}
	}
	// Nothing happened as a result.
	if e.mail.count() != 2 { // only the two sign-ins
		t.Fatal(e.mail.count())
	}
	if inv, _ := e.store.InvitationByID(context.Background(), "inv"); inv.Revoked || inv.Accepted {
		t.Fatal("state changed")
	}
	if b.me().Code != 200 {
		t.Fatal("logout happened")
	}
}

func TestCSRFTokenBindingAndRotation(t *testing.T) {
	e, b, _ := sessEnv(t)
	pre := e.browser()
	preTok := pre.csrf()
	// pre-auth token is not valid for another browser, nor for an authenticated session
	other := e.browser()
	other.csrf()
	if w := other.do("POST", "/api/v1/auth/login", map[string]string{"email": "a@example.test", "password": "x"}, map[string]string{"Origin": origin, headerCSRF: preTok}); w.Code != 403 {
		t.Fatal("token crossed browsers", w.Code)
	}
	if w := b.do("POST", "/api/v1/auth/logout", nil, map[string]string{"Origin": origin, headerCSRF: preTok}); w.Code != 403 {
		t.Fatal("pre-auth token valid post-auth", w.Code)
	}
	// the token tracks the session: after login the new token differs
	if b.csrf() == preTok {
		t.Fatal("csrf not rebound")
	}
	// Same session gives a stable token; unauthenticated GET with no cookies sets a pre cookie.
	if b.csrf() != b.csrf() {
		t.Fatal("unstable")
	}
	c := pre.last[cookiePre]
	if c == nil || !c.Secure || !c.HttpOnly || c.Path != "/" || c.Domain != "" || c.SameSite != http.SameSiteLaxMode {
		t.Fatalf("%+v", c)
	}
	// A malicious cookie-less client has no binding => no valid token
	if w := e.browser().do("POST", "/api/v1/auth/logout", nil, map[string]string{"Origin": origin, headerCSRF: "anything"}); w.Code != 403 {
		t.Fatal(w.Code)
	}
}

func TestCSRFWorksWithDifferentKeyRejected(t *testing.T) {
	e, b, _ := sessEnv(t)
	tok := b.csrf()
	e.cfg.CSRFKey = []byte(strings.Repeat("k", 32))
	e.svc = e.build()
	if w := b.do("POST", "/api/v1/auth/logout", nil, map[string]string{"Origin": origin, headerCSRF: tok}); w.Code != 403 {
		t.Fatal(w.Code)
	}
}

func TestGetsNeverChangeState(t *testing.T) {
	e, b, _ := sessEnv(t)
	for _, p := range []string{"/api/v1/auth/logout", "/api/v1/auth/login", "/api/v1/auth/login/verify", "/api/v1/invitations/x/accept", invitePath("t1")} {
		if w := b.do("GET", p, nil, nil); w.Code != 405 && w.Code != 404 {
			t.Fatal(p, w.Code)
		}
	}
	if b.me().Code != 200 {
		t.Fatal()
	}
	_ = e
}

func TestConfigValidation(t *testing.T) {
	key := strings.Repeat("A", 44) // 33 bytes after base64 decode
	env := func(m map[string]string) func(string) string { return func(k string) string { return m[k] } }
	for name, m := range map[string]map[string]string{
		"no origin":      {"SAGE_CSRF_KEY": key},
		"http origin":    {"SAGE_ORIGIN": "http://sage.test", "SAGE_CSRF_KEY": key},
		"origin path":    {"SAGE_ORIGIN": origin + "/x", "SAGE_CSRF_KEY": key},
		"trailing slash": {"SAGE_ORIGIN": origin + "/", "SAGE_CSRF_KEY": key},
		"no key":         {"SAGE_ORIGIN": origin},
		"short key":      {"SAGE_ORIGIN": origin, "SAGE_CSRF_KEY": "AAAA"},
		"half google":    {"SAGE_ORIGIN": origin, "SAGE_CSRF_KEY": key, "SAGE_GOOGLE_CLIENT_ID": "x"},
		"bad flag":       {"SAGE_ORIGIN": origin, "SAGE_CSRF_KEY": key, "SAGE_PASSWORD_LOGIN": "yes"},
		"bad cidr":       {"SAGE_ORIGIN": origin, "SAGE_CSRF_KEY": key, "SAGE_TRUSTED_PROXIES": "nope"},
	} {
		if _, err := LoadConfig(env(m)); err == nil {
			t.Fatal(name, "accepted")
		}
	}
	c, err := LoadConfig(env(map[string]string{"SAGE_ORIGIN": origin, "SAGE_CSRF_KEY": key, "SAGE_TRUSTED_PROXIES": "10.0.0.0/8, 192.0.2.1/32", "SAGE_PASSWORD_LOGIN": "true"}))
	if err != nil || len(c.TrustedProxies) != 2 || !c.PasswordLogin {
		t.Fatal(err)
	}
	// service refuses missing clock/random/store
	if _, err := NewService(c, Deps{}); err == nil {
		t.Fatal("service built without deps")
	}
	// zeroed limit is rejected: nothing is unlimited
	c.CodeGlobal = Limit{}
	if c.Validate() == nil {
		t.Fatal("unlimited accepted")
	}
}

func TestLogoutSessionBinding(t *testing.T) {
	e, a, u := sessEnv(t)
	b := e.browser()
	b.signIn(u.Email)
	binding := func(b *browser) string {
		t.Helper()
		var result map[string]any
		if err := json.Unmarshal(b.me().Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		value, _ := result["session_binding"].(string)
		if value == "" || strings.Contains(value, b.cookies[cookieSession]) || value == sha(b.cookies[cookieSession]) {
			t.Fatal("unsafe binding")
		}
		return value
	}
	old, current := binding(a), binding(b)
	if old == current || current != binding(b) {
		t.Fatal("binding not unique and stable")
	}
	for _, tc := range []struct {
		name, expected string
		status         int
	}{{"missing", "", 403}, {"other session", old, 403}, {"correct", current, 200}} {
		t.Run(tc.name, func(t *testing.T) {
			w := b.do("POST", "/api/v1/auth/logout", nil, map[string]string{"Origin": origin, headerCSRF: b.csrf(), "X-Session-Binding": tc.expected})
			if w.Code != tc.status {
				t.Fatalf("status %d", w.Code)
			}
			if len(w.Result().Cookies()) != 0 {
				t.Fatal("logout set a cookie")
			}
			if tc.status != 200 && b.me().Code != 200 {
				t.Fatal("mismatch revoked session")
			}
		})
	}
	if b.me().Code != 401 || a.me().Code != 200 {
		t.Fatal("wrong session revoked")
	}
}

// Rotation before logout authentication must reject stale binding. The client must
// recheck the current session instead of revoking the newly changed session.
func TestLogoutBindingAndCSRFAfterRotation(t *testing.T) {
	e, b, u := sessEnv(t)
	var before map[string]any
	if err := json.Unmarshal(b.me().Body.Bytes(), &before); err != nil {
		t.Fatal(err)
	}
	oldBinding := before["session_binding"].(string)
	oldCSRF := b.csrf()
	oldHash := sha(b.cookies[cookieSession])
	newToken := strings.Repeat("r", 43)
	if err := e.store.RotateSession(context.Background(), oldHash, u.ID, sha(newToken), e.clock.Now()); err != nil {
		t.Fatal(err)
	}
	b.cookies[cookieSession] = newToken
	newCSRF := b.csrf()
	if oldCSRF == newCSRF {
		t.Fatal("CSRF did not rotate")
	}
	send := func(csrf, binding string) *httptest.ResponseRecorder {
		return b.do("POST", "/api/v1/auth/logout", nil, map[string]string{"Origin": origin, headerCSRF: csrf, "X-Session-Binding": binding})
	}
	if w := send(oldCSRF, oldBinding); w.Code != 403 {
		t.Fatal(w.Code)
	}
	if w := send(newCSRF, oldBinding); w.Code != 403 {
		t.Fatal(w.Code)
	}
	if b.me().Code != 200 {
		t.Fatal("stale request revoked rotated session")
	}
	var after map[string]any
	if err := json.Unmarshal(b.me().Body.Bytes(), &after); err != nil {
		t.Fatal(err)
	}
	if after["session_binding"] == oldBinding {
		t.Fatal("binding did not rotate")
	}
	if w := send(newCSRF, after["session_binding"].(string)); w.Code != 200 || len(w.Result().Cookies()) != 0 {
		t.Fatal("rotated logout failed")
	}
}

// pauseRevokeStore stops the HTTP handler after authentication and binding validation,
// at the entry to family revocation, without holding the underlying store lock.
type pauseRevokeStore struct {
	Store
	entered chan string
	resume  chan struct{}
}

func (s pauseRevokeStore) RevokeSession(ctx context.Context, hash string) error {
	s.entered <- hash
	select {
	case <-s.resume:
		return s.Store.RevokeSession(ctx, hash)
	case <-ctx.Done():
		return ctx.Err()
	}
}

func TestLogoutRotationAfterAuthenticationRevokesFamily(t *testing.T) {
	e, b, u := sessEnv(t)
	var identity map[string]any
	if err := json.Unmarshal(b.me().Body.Bytes(), &identity); err != nil {
		t.Fatal(err)
	}
	binding := identity["session_binding"].(string)
	csrf := b.csrf()
	oldHash := sha(b.cookies[cookieSession])
	hook := pauseRevokeStore{Store: e.store, entered: make(chan string, 1), resume: make(chan struct{})}
	e.deps.Store = hook
	e.svc = e.build()

	result := make(chan *httptest.ResponseRecorder, 1)
	client := b.clone()
	go func() {
		result <- client.do("POST", "/api/v1/auth/logout", nil, map[string]string{"Origin": origin, headerCSRF: csrf, "X-Session-Binding": binding})
	}()
	defer close(hook.resume)
	select {
	case hash := <-hook.entered:
		if hash != oldHash {
			t.Fatal("logout targeted wrong session")
		}
	case <-time.After(5 * time.Second):
		t.Fatal("logout did not reach family revocation")
	}

	newToken := strings.Repeat("r", 43)
	if err := e.store.RotateSession(context.Background(), oldHash, u.ID, sha(newToken), e.clock.Now()); err != nil {
		t.Fatal(err)
	}
	rotated := e.browser()
	rotated.cookies[cookieSession] = newToken
	if rotated.me().Code != 200 {
		t.Fatal("replacement session not live before logout resumes")
	}
	// Let logout revoke by the now-rotated original hash.
	hook.resume <- struct{}{}
	select {
	case w := <-result:
		if w.Code != 200 || len(w.Result().Cookies()) != 0 {
			t.Fatalf("logout status %d or unexpected cookie", w.Code)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("logout did not finish")
	}
	if rotated.me().Code != 401 {
		t.Fatal("replacement session survived family logout")
	}
}
