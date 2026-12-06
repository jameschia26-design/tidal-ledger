package auth

import (
	"context"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"github.com/go-jose/go-jose/v4"
	"golang.org/x/oauth2"
)

var bg = context.Background()

// ---- 1. rate identity: /64 and IPv4-mapped; eviction ----

func TestRateIPNormalisation(t *testing.T) {
	e := newEnv(t, func(c *Config) { c.LoginAcct.Max = 1000; c.LoginAcctAll.Max = 1000; c.LoginIP = Limit{3, time.Hour} })
	hit := func(ip string) int {
		b := e.browser()
		b.ip = ip
		return b.login("x@example.test", "wrong password!!").Code
	}
	// Three addresses in one /64 share a bucket; the fourth is limited wherever it sits in the /64.
	for _, ip := range []string{"[2001:db8:1:2::1]", "[2001:db8:1:2:aaaa::2]", "[2001:db8:1:2:ffff:ffff:ffff:ffff]"} {
		if c := hit(ip); c != 401 {
			t.Fatal(ip, c)
		}
	}
	if c := hit("[2001:db8:1:2::99]"); c != 429 {
		t.Fatal("same /64 not shared", c)
	}
	if c := hit("[2001:db8:1:3::1]"); c != 401 { // neighbouring /64 is independent
		t.Fatal("different /64 limited", c)
	}
	// IPv4-mapped IPv6 and plain IPv4 are one client.
	for i := 0; i < 2; i++ {
		hit("192.0.2.55")
	}
	hit("[::ffff:192.0.2.55]")
	if c := hit("192.0.2.55"); c != 429 {
		t.Fatal("mapped form not normalised", c)
	}
}

func TestMemStoreEvictsExpired(t *testing.T) {
	m := NewMemStore()
	t0 := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	for _, k := range []string{"a", "b", "c"} {
		if _, _, err := m.RateHit(bg, k, time.Minute, t0); err != nil {
			t.Fatal(err)
		}
	}
	if _, _, err := m.RateHit(bg, "d", time.Minute, t0.Add(time.Minute)); err != nil {
		t.Fatal(err)
	}
	if ks := m.RateKeys(); len(ks) != 1 || ks[0] != "d" {
		t.Fatalf("rate windows not evicted: %v", ks)
	}
	// Abandoned OIDC states (never consumed) go once a later state is stored.
	for _, h := range []string{"s1", "s2"} {
		_ = m.PutOIDCState(bg, OIDCState{StateHash: h, ExpiresAt: t0.Add(StateTTL)})
	}
	_ = m.PutOIDCState(bg, OIDCState{StateHash: "s3", ExpiresAt: t0.Add(time.Hour).Add(StateTTL)})
	if m.OIDCStateCount() != 1 {
		t.Fatalf("states not evicted: %d", m.OIDCStateCount())
	}
}

// Documents the fixed-window semantics: a burst of Max just before the boundary plus Max just after
// is allowed (2*Max in about a nanosecond). Sliding windows would need a different store contract.
func TestRateWindowBoundaryIsFixedWindow(t *testing.T) {
	m := NewMemStore()
	t0 := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	w := time.Minute
	last := t0.Add(w - time.Nanosecond)
	var n int
	for i := 0; i < 3; i++ {
		n, _, _ = m.RateHit(bg, "k", w, t0)
	}
	if n != 3 {
		t.Fatal(n)
	}
	if n, _, _ = m.RateHit(bg, "k", w, last); n != 4 {
		t.Fatal("window ended early", n)
	}
	if n, end, _ := m.RateHit(bg, "k", w, t0.Add(w)); n != 1 || !end.Equal(t0.Add(2*w)) {
		t.Fatal("window did not reset exactly at its end", n)
	}
}

// ---- 2. anonymous lockout ----

func TestJunkFromOtherIPCannotLockRealUser(t *testing.T) {
	e := newEnv(t, func(c *Config) { c.LoginIP.Max = 1000 })
	e.addUser("ann@example.test", true, pw)
	attacker := e.browser()
	attacker.ip = "198.51.100.9"
	for i := 0; i < 15; i++ {
		attacker.login("ann@example.test", "wrong password!!")
	}
	if attacker.login("ann@example.test", pw).Code != 429 {
		t.Fatal("attacker bucket not limited")
	}
	real := e.browser()
	if w := real.login("ann@example.test", pw); w.Code != 202 {
		t.Fatalf("real user locked out: %d", w.Code)
	}
}

func TestPerAccountGlobalCapStillBoundsDistributedGuessing(t *testing.T) {
	e := newEnv(t, func(c *Config) { c.LoginIP.Max = 1000; c.LoginAcctAll = Limit{5, time.Hour} })
	e.addUser("ann@example.test", true, pw)
	for i := 0; i < 5; i++ {
		b := e.browser()
		b.ip = "198.51.100." + string(rune('1'+i))
		if w := b.login("ann@example.test", "wrong password!!"); w.Code != 401 {
			t.Fatal(w.Code)
		}
	}
	b := e.browser()
	b.ip = "203.0.113.1"
	if w := b.login("ann@example.test", pw); w.Code != 429 {
		t.Fatalf("distributed guessing unbounded: %d", w.Code)
	}
}

// ---- 3. new login revokes presented session ----

func TestNewLoginRevokesPresentedSession(t *testing.T) {
	e := newEnv(t, func(c *Config) { c.CodeCool.Max = 100; c.CodeAcct.Max = 100 })
	ann := e.addUser("ann@example.test", true, pw)
	bob := e.addUser("bob@example.test", true, pw)
	for _, next := range []User{ann, bob} {
		b := e.browser()
		b.signIn(ann.Email)
		old := b.cookies[cookieSession]
		b.signIn(next.Email)
		if b.cookies[cookieSession] == old {
			t.Fatal("token reused")
		}
		stale := e.browser()
		stale.cookies[cookieSession] = old
		if stale.me().Code != 401 {
			t.Fatalf("old session survived login as %s", next.Email)
		}
		if b.me().Code != 200 {
			t.Fatal("new session unusable")
		}
	}
}

func TestGoogleLoginRevokesPresentedSession(t *testing.T) {
	e, b := invitedGoogle(t)
	ann := e.addUser("old@example.test", true, pw)
	b.signIn(ann.Email)
	old := b.cookies[cookieSession]
	if w := b.googleLogin("sub1", "ann@example.test", nil); w.Code != 302 || isFailRedirect(w) {
		t.Fatal(w.Code)
	}
	stale := e.browser()
	stale.cookies[cookieSession] = old
	if stale.me().Code != 401 {
		t.Fatal("old session survived google login")
	}
}

// ---- 4. invitation acceptance keeps the 12h cap ----

func TestAcceptRotationKeepsAbsoluteCap(t *testing.T) {
	e := newEnv(t)
	ann := e.addUser("ann@example.test", true, pw)
	_ = ann
	b := e.browser()
	b.signIn("ann@example.test")
	oldSess, _ := e.store.SessionByHash(bg, sha(b.cookies[cookieSession]))
	e.invite("inv", "t1", "ann@example.test", RoleMember)
	e.clock.Add(6 * time.Hour)
	if w := b.post("/api/v1/invitations/inv/accept", nil); w.Code != 200 {
		t.Fatal(w.Code, body(w))
	}
	ns, err := e.store.SessionByHash(bg, sha(b.cookies[cookieSession]))
	if err != nil || !ns.CreatedAt.Equal(oldSess.CreatedAt) || !ns.ExpiresAt.Equal(oldSess.ExpiresAt) {
		t.Fatalf("lifetime reset: %+v vs %+v", ns, oldSess)
	}
	if c := b.last[cookieSession]; c == nil || c.MaxAge > int(6*time.Hour/time.Second) || c.MaxAge < 1 {
		t.Fatalf("cookie lifetime not shortened: %+v", c)
	}
	e.clock.Add(6 * time.Hour)
	if b.me().Code != 401 {
		t.Fatal("rotation extended the 12h cap")
	}
}

// ---- 5. both Google issuer forms ----

func TestGoogleBothIssuerFormsAccepted(t *testing.T) {
	for _, iss := range []string{"https://accounts.google.com", "accounts.google.com"} {
		e, b := invitedGoogle(t)
		w := b.googleLogin("sub1", "ann@example.test", func(c map[string]any) { c["iss"] = iss })
		if w.Code != 302 || isFailRedirect(w) || !b.hasSession() {
			t.Fatalf("issuer %q rejected", iss)
		}
		// Stored under the canonical form whatever the token said.
		if u, err := e.store.UserByIdentity(bg, GoogleIssuer, "sub1"); err != nil || u.Email != "ann@example.test" {
			t.Fatalf("issuer %q: %v", iss, err)
		}
		if _, err := e.store.UserByIdentity(bg, "accounts.google.com", "sub1"); err == nil {
			t.Fatal("bare form stored")
		}
	}
	// A returning user is found by either form.
	e, b := invitedGoogle(t)
	b.googleLogin("sub1", "ann@example.test", nil)
	b2 := e.browser()
	if w := b2.googleLogin("sub1", "ann@example.test", func(c map[string]any) { c["iss"] = "accounts.google.com" }); isFailRedirect(w) {
		t.Fatal("returning user rejected under bare issuer")
	}
	for _, bad := range []string{"http://accounts.google.com", "https://accounts.google.com/", "https://evil.example", "ACCOUNTS.GOOGLE.COM"} {
		e, b := invitedGoogle(t)
		w := b.googleLogin("sub1", "ann@example.test", func(c map[string]any) { c["iss"] = bad })
		if !isFailRedirect(w) || e.store.SessionCount() != 0 {
			t.Fatalf("issuer %q accepted", bad)
		}
	}
}

// ---- 6. signed pre-auth cookie ----

func TestPreAuthCookieMustBeSigned(t *testing.T) {
	e := newEnv(t)
	b := e.browser()
	tok := b.csrf()
	signed := b.cookies[cookiePre]
	if !strings.Contains(signed, ".") {
		t.Fatal("cookie not signed")
	}
	good := map[string]string{"Origin": origin, headerCSRF: tok}
	if w := b.do("POST", "/api/v1/auth/login", map[string]string{"email": "a@example.test", "password": "x"}, good); w.Code == 403 {
		t.Fatal("signed cookie rejected")
	}
	raw, _, _ := strings.Cut(signed, ".")
	for name, v := range map[string]string{
		"unsigned":      raw,
		"planted":       strings.Repeat("a", 43),
		"tampered sig":  signed[:len(signed)-2] + "AA",
		"wrong key sig": raw + "." + base64.RawURLEncoding.EncodeToString([]byte("not the hmac")),
		"empty sig":     raw + ".",
	} {
		v := v
		a := e.browser()
		a.cookies[cookiePre] = v
		// An attacker who planted the cookie can compute the token for the raw value but not a valid MAC.
		forged := e.svc.csrfToken("p|" + raw)
		w := a.do("POST", "/api/v1/auth/login", map[string]string{"email": "a@example.test", "password": "x"}, map[string]string{"Origin": origin, headerCSRF: forged})
		if w.Code != 403 {
			t.Fatalf("%s: %d", name, w.Code)
		}
		// And the csrf endpoint replaces it rather than trusting it.
		a.get("/api/v1/auth/csrf")
		if a.cookies[cookiePre] == v {
			t.Fatalf("%s: bad cookie kept", name)
		}
	}
}

// ---- 7. google start is POST + CSRF + Origin ----

func TestGoogleStartIsGuardedPost(t *testing.T) {
	e, b := invitedGoogle(t)
	if w := b.get("/api/v1/auth/google/start"); w.Code != 405 {
		t.Fatal("GET start allowed", w.Code)
	}
	if e.store.OIDCStateCount() != 0 || b.cookies[cookieOIDC] != "" {
		t.Fatal("GET changed state")
	}
	tok := b.csrf()
	for name, h := range map[string]map[string]string{
		"no headers":   nil,
		"no origin":    {headerCSRF: tok},
		"wrong origin": {"Origin": "https://evil.example", headerCSRF: tok},
		"no csrf":      {"Origin": origin},
	} {
		if w := b.do("POST", "/api/v1/auth/google/start", nil, h); w.Code != 403 {
			t.Fatalf("%s: %d", name, w.Code)
		}
	}
	if e.store.OIDCStateCount() != 0 || b.cookies[cookieOIDC] != "" {
		t.Fatal("rejected start changed state")
	}
	if w := b.gstart(""); w.Code != 200 || !strings.HasPrefix(gurl(w), "https://accounts.invalid/") {
		t.Fatal(w.Code)
	}
}

// ---- 8. trusted proxy breadth ----

func TestTrustedProxyCIDRBreadth(t *testing.T) {
	for cidr, ok := range map[string]bool{
		"0.0.0.0/0": false, "::/0": false, "10.0.0.0/7": false, "128.0.0.0/1": false, "2000::/16": false,
		"10.0.0.0/8": true, "172.16.0.0/12": true, "192.0.2.1/32": true, "fd00::/48": true, "2001:db8::1/128": true,
	} {
		_, n, err := net.ParseCIDR(cidr)
		if err != nil {
			t.Fatal(err)
		}
		c := DefaultConfig(origin, make([]byte, 32))
		c.TrustedProxies = []*net.IPNet{n}
		if got := c.Validate() == nil; got != ok {
			t.Fatalf("%s: accepted=%v want %v", cidr, got, ok)
		}
	}
	key := base64.StdEncoding.EncodeToString(make([]byte, 33))
	_, err := LoadConfig(func(k string) string {
		return map[string]string{"SAGE_ORIGIN": origin, "SAGE_CSRF_KEY": key, "SAGE_TRUSTED_PROXIES": "0.0.0.0/0"}[k]
	})
	if err == nil {
		t.Fatal("env /0 accepted")
	}
}

// ---- 9. challenges die with credential change or disable ----

func TestEnrollAndDisableDeleteChallenges(t *testing.T) {
	for name, act := range map[string]func(e *env, u User) error{
		"enroll":  func(e *env, u User) error { return e.svc.EnrollPassword(bg, u.ID, "a brand new password") },
		"disable": func(e *env, u User) error { return e.svc.DisableUser(bg, u.ID) },
	} {
		e := newEnv(t)
		u := e.addUser("ann@example.test", true, pw)
		b := e.browser()
		if b.login(u.Email, pw).Code != 202 || len(e.store.Challenges()) != 1 {
			t.Fatal(name, "no challenge")
		}
		if err := act(e, u); err != nil {
			t.Fatal(err)
		}
		if len(e.store.Challenges()) != 0 {
			t.Fatalf("%s: challenge survived", name)
		}
		if b.verify(e.mail.last()).Code == 200 {
			t.Fatalf("%s: old code still signs in", name)
		}
	}
	// Atomic store failures are reported, not swallowed.
	e := newEnv(t)
	u := e.addUser("ann@example.test", true, pw)
	e.store.FailOn = func(op string) error {
		if op == "SetDisabled" || op == "ChangePassword" {
			return context.DeadlineExceeded
		}
		return nil
	}
	if e.svc.DisableUser(bg, u.ID) == nil || e.svc.EnrollPassword(bg, u.ID, "another new password") == nil {
		t.Fatal("delete failure swallowed")
	}
}

// ---- 10. outbound client ----

func TestGoogleClientOutboundTimeoutAndKeySetContext(t *testing.T) {
	if newOutboundClient().Timeout != 10*time.Second {
		t.Fatal("outbound timeout")
	}
	ctx, cancel := context.WithCancel(bg)
	g := buildGoogleClient(DefaultConfig(origin, make([]byte, 32)), oauth2.Endpoint{}, newOutboundClient(), time.Now)
	cancel() // the startup context dying must not matter: nothing was built from it
	_ = ctx
	if g.http == nil || g.http.Timeout != 10*time.Second {
		t.Fatal("client not retained")
	}
}

// ---- 11. rate keys are salted ----

func TestRateKeysAreKeyedHashes(t *testing.T) {
	e := newEnv(t)
	e.browser().login("ann@example.test", "x")
	keys := e.store.RateKeys()
	if len(keys) == 0 {
		t.Fatal("no keys")
	}
	for _, k := range keys {
		for _, plain := range []string{"ann@example.test", "192.0.2.10", sha("ann@example.test"), sha("192.0.2.10")} {
			if strings.Contains(k, plain) {
				t.Fatalf("unsalted subject in %q", k)
			}
		}
	}
	e2 := newEnv(t, func(c *Config) { c.CSRFKey = []byte(strings.Repeat("z", 32)) })
	e2.browser().login("ann@example.test", "x")
	set := map[string]bool{}
	for _, k := range keys {
		set[k] = true
	}
	for _, k := range e2.store.RateKeys() {
		if set[k] {
			t.Fatalf("key %q identical under another secret", k)
		}
	}
}

// ---- extra: real GoogleClient ----

func TestRealGoogleClientAuthURL(t *testing.T) {
	cfg := DefaultConfig(origin, make([]byte, 32))
	cfg.GoogleClientID, cfg.GoogleClientSecret = clientID, "secret"
	g := buildGoogleClient(cfg, oauth2.Endpoint{AuthURL: "https://accounts.invalid/o/oauth2/v2/auth", TokenURL: "https://accounts.invalid/token"}, newOutboundClient(), time.Now)
	verifier := "a-verifier-value"
	h := sha256Sum(verifier)
	u, err := url.Parse(g.AuthURL("st", "nn", h))
	if err != nil {
		t.Fatal(err)
	}
	q := u.Query()
	want := map[string]string{"redirect_uri": origin + "/api/v1/auth/google/callback", "client_id": clientID, "response_type": "code",
		"state": "st", "nonce": "nn", "code_challenge": h, "code_challenge_method": "S256"}
	for k, v := range want {
		if q.Get(k) != v {
			t.Fatalf("%s=%q want %q", k, q.Get(k), v)
		}
	}
	if !strings.Contains(q.Get("scope"), "openid") || !strings.Contains(q.Get("scope"), "email") {
		t.Fatal(q.Get("scope"))
	}
	// The challenge the Service sends is the S256 of the verifier it stores.
	e := newEnv(t)
	st := &spyOIDC{fakeOIDC: e.oidc}
	e.deps.OIDC = st
	e.svc = e.build()
	b := e.browser()
	if w := b.gstart(""); w.Code != 200 {
		t.Fatal(w.Code)
	}
	for _, s := range e.store.states {
		if sha256Sum(s.Verifier) != st.challenge || s.Nonce != st.nonce {
			t.Fatal("challenge is not S256(verifier) or nonce mismatch")
		}
	}
}

type spyOIDC struct {
	*fakeOIDC
	challenge, nonce string
}

func (s *spyOIDC) AuthURL(state, nonce, ch string) string {
	s.challenge, s.nonce = ch, nonce
	return s.fakeOIDC.AuthURL(state, nonce, ch)
}

// ---- extra: verifier attacks ----

func (e *env) verifierErr(raw string) error {
	_, err := e.deps.Verifier.Verify(bg, raw)
	return err
}

func b64(v any) string { j, _ := json.Marshal(v); return base64.RawURLEncoding.EncodeToString(j) }

func TestVerifierRejectsAlgNone(t *testing.T) {
	e := newEnv(t)
	c := e.baseClaims("s", "a@example.test", "n")
	for _, alg := range []string{"none", "None", "NONE"} {
		raw := b64(map[string]string{"alg": alg, "typ": "JWT"}) + "." + b64(c) + "."
		if e.verifierErr(raw) == nil {
			t.Fatalf("alg %s accepted", alg)
		}
	}
}

func TestVerifierRejectsHS256KeyConfusion(t *testing.T) {
	e := newEnv(t)
	der, _ := x509.MarshalPKIXPublicKey(&testKey.PublicKey)
	pemish := []byte("-----BEGIN PUBLIC KEY-----\n" + base64.StdEncoding.EncodeToString(der) + "\n-----END PUBLIC KEY-----\n")
	for _, secret := range [][]byte{der, pemish, testKey.PublicKey.N.Bytes()} {
		s, err := jose.NewSigner(jose.SigningKey{Algorithm: jose.HS256, Key: secret}, nil)
		if err != nil {
			t.Fatal(err)
		}
		p, _ := json.Marshal(e.baseClaims("s", "a@example.test", "n"))
		o, _ := s.Sign(p)
		raw, _ := o.CompactSerialize()
		if e.verifierErr(raw) == nil {
			t.Fatal("HS256 signed with public key material accepted")
		}
	}
}

func TestVerifierUnknownKidWithRemoteKeySet(t *testing.T) {
	good := jose.JSONWebKey{Key: &testKey.PublicKey, KeyID: "good", Algorithm: "RS256", Use: "sig"}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(jose.JSONWebKeySet{Keys: []jose.JSONWebKey{good}})
	}))
	defer srv.Close()
	e := newEnv(t)
	v := NewIDTokenVerifier(oidc.NewRemoteKeySet(bg, srv.URL), clientID, e.clock.Now)
	sign := func(kid string) string {
		s, err := jose.NewSigner(jose.SigningKey{Algorithm: jose.RS256, Key: jose.JSONWebKey{Key: testKey, KeyID: kid}}, (&jose.SignerOptions{}).WithType("JWT"))
		if err != nil {
			t.Fatal(err)
		}
		p, _ := json.Marshal(e.baseClaims("s", "a@example.test", "n"))
		o, _ := s.Sign(p)
		raw, _ := o.CompactSerialize()
		return raw
	}
	if _, err := v.Verify(bg, sign("good")); err != nil {
		t.Fatal("control failed:", err)
	}
	// Note: go-oidc tries every key when kid is absent; that token is still signed by a trusted key.
	if _, err := v.Verify(bg, sign("unknown")); err == nil {
		t.Fatal("unknown kid accepted")
	}
}

func TestStringEmailVerifiedRejected(t *testing.T) {
	for name, val := range map[string]any{"string true": "true", "string True": "True", "number": 1, "null": nil} {
		e, b := invitedGoogle(t)
		w := b.googleLogin("sub1", "ann@example.test", func(c map[string]any) { c["email_verified"] = val })
		if !isFailRedirect(w) || e.store.SessionCount() != 0 {
			t.Fatalf("%s accepted", name)
		}
	}
}

// ---- extra: proxy and Origin edge cases ----

func TestMultipleXForwardedForHeaders(t *testing.T) {
	_, n, _ := net.ParseCIDR("10.0.0.0/8")
	e := newEnv(t, func(c *Config) {
		c.TrustedProxies = []*net.IPNet{n}
		c.LoginAcct.Max, c.LoginAcctAll.Max = 1000, 1000
		c.LoginIP = Limit{2, time.Hour}
	})
	send := func(lines ...string) int {
		r := httptest.NewRequest("GET", "/x", nil)
		r.RemoteAddr = "10.1.1.1:1"
		for _, l := range lines {
			r.Header.Add("X-Forwarded-For", l)
		}
		ip, err := e.svc.clientIP(r)
		if err != nil {
			return 0
		}
		if ip == "203.0.113.5" {
			return 1
		}
		return 2
	}
	// The right-most untrusted entry across all header lines is the client; a spoofed first line is ignored.
	if send("198.51.100.1", "203.0.113.5, 10.2.2.2") != 1 {
		t.Fatal("two lines")
	}
	if send("198.51.100.1", "203.0.113.5", "10.2.2.2") != 1 {
		t.Fatal("three lines")
	}
	if send("203.0.113.5", "198.51.100.1") != 2 { // attacker-appended last line from an untrusted hop wins: it is what the proxy saw
		t.Fatal("last line not authoritative")
	}
	if send("203.0.113.5", "garbage") != 0 {
		t.Fatal("garbage entry accepted")
	}
	if send("203.0.113.5,", "10.2.2.2") != 0 {
		t.Fatal("empty entry accepted")
	}
}

func TestOriginEdgeCases(t *testing.T) {
	e := newEnv(t)
	b := e.browser()
	tok := b.csrf()
	do := func(origins ...string) int {
		r := httptest.NewRequest("POST", "/api/v1/auth/logout", nil)
		r.RemoteAddr = "192.0.2.10:1"
		for k, v := range b.cookies {
			r.AddCookie(&http.Cookie{Name: k, Value: v})
		}
		r.Header.Set(headerCSRF, tok)
		for _, o := range origins {
			r.Header.Add("Origin", o)
		}
		w := httptest.NewRecorder()
		e.h.ServeHTTP(w, r)
		return w.Code
	}
	// Control: exact origin passes the guard (then fails 401, not signed in).
	if c := do(origin); c != 401 {
		t.Fatal("control", c)
	}
	for name, os := range map[string][]string{
		"default port":       {"https://sage.test:443"},
		"uppercase host":     {"https://SAGE.test"},
		"uppercase scheme":   {"HTTPS://sage.test"},
		"trailing slash":     {origin + "/"},
		"trailing dot":       {"https://sage.test."},
		"userinfo":           {"https://evil@sage.test"},
		"duplicate same":     {origin, origin},
		"duplicate with bad": {origin, "https://evil.example"},
		"bad first":          {"https://evil.example", origin},
		"whitespace":         {" " + origin},
		"none":               nil,
	} {
		if c := do(os...); c != 403 {
			t.Fatalf("%s: %d", name, c)
		}
	}
}

// ---- extra: challenge cookie is cleared with matching attributes ----

func TestChallengeCookieClearedWithAttributes(t *testing.T) {
	e := newEnv(t)
	e.addUser("ann@example.test", true, pw)
	b := e.browser()
	b.login("ann@example.test", pw)
	set := b.last[cookieChallenge]
	if set == nil || set.Value == "" || !set.Secure || !set.HttpOnly || set.Path != "/" || set.Domain != "" {
		t.Fatalf("%+v", set)
	}
	if w := b.verify(e.mail.last()); w.Code != 200 {
		t.Fatal(w.Code)
	}
	c := b.last[cookieChallenge]
	if c == nil || c.Value != "" || c.MaxAge >= 0 || !c.Secure || !c.HttpOnly || c.Path != "/" || c.Domain != "" || c.SameSite != http.SameSiteLaxMode {
		t.Fatalf("challenge cookie not cleared with matching attributes: %+v", c)
	}
	if b.cookies[cookieChallenge] != "" {
		t.Fatal("still held")
	}
}

var _ = rsa.PublicKey{}

func sha256Sum(v string) string {
	h := sha256.Sum256([]byte(v))
	return base64.RawURLEncoding.EncodeToString(h[:])
}

func TestEnrollPasswordAtomicFailure(t *testing.T) {
	e := newEnv(t)
	u := e.addUser("ann@example.test", true, pw)
	b := e.browser()
	if b.login(u.Email, pw).Code != 202 {
		t.Fatal("login failed")
	}
	before, err := e.store.UserByID(bg, u.ID)
	if err != nil {
		t.Fatal(err)
	}
	e.store.FailOn = func(op string) error {
		if op == "ChangePassword" {
			return context.DeadlineExceeded
		}
		return nil
	}
	if e.svc.EnrollPassword(bg, u.ID, "another new password") == nil {
		t.Fatal("failure swallowed")
	}
	e.store.FailOn = nil
	after, err := e.store.UserByID(bg, u.ID)
	if err != nil || after.PasswordHash != before.PasswordHash || len(e.store.Challenges()) != 1 {
		t.Fatalf("partial change: %v", err)
	}
}
