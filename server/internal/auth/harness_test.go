package auth

import (
	"bytes"
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"github.com/go-jose/go-jose/v4"
)

const (
	origin   = "https://sage.test"
	clientID = "test-client"
	pw       = "correct horse battery"
)

type fakeClock struct {
	mu sync.Mutex
	t  time.Time
}

func (c *fakeClock) Now() time.Time      { c.mu.Lock(); defer c.mu.Unlock(); return c.t }
func (c *fakeClock) Add(d time.Duration) { c.mu.Lock(); c.t = c.t.Add(d); c.mu.Unlock() }

// seqRand is a deterministic, switchable-to-failing random source.
type seqRand struct {
	mu   sync.Mutex
	n    uint64
	fail bool
}

func (r *seqRand) Read(p []byte) (int, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.fail {
		return 0, errors.New("rand down")
	}
	for i := 0; i < len(p); {
		r.n++
		h := sha256.Sum256([]byte("seed" + string(rune(r.n)) + string(rune(r.n>>8)) + string(rune(r.n>>16))))
		i += copy(p[i:], h[:])
	}
	return len(p), nil
}

type fakeMail struct {
	mu    sync.Mutex
	codes []string
	to    []string
	err   error
}

func (m *fakeMail) SendLoginCode(_ context.Context, to, code string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.err != nil {
		return m.err
	}
	m.codes = append(m.codes, code)
	m.to = append(m.to, to)
	return nil
}
func (m *fakeMail) last() string {
	m.mu.Lock()
	defer m.mu.Unlock()
	if len(m.codes) == 0 {
		return ""
	}
	return m.codes[len(m.codes)-1]
}
func (m *fakeMail) count() int { m.mu.Lock(); defer m.mu.Unlock(); return len(m.codes) }

type fakeOIDC struct {
	mu         sync.Mutex
	tokens     map[string]string // code -> raw id token
	challenges map[string]bool
	err        error
	exchanged  int
}

func (o *fakeOIDC) AuthURL(state, nonce, challenge string) string {
	o.mu.Lock()
	o.challenges[challenge] = true
	o.mu.Unlock()
	v := url.Values{"state": {state}, "nonce": {nonce}, "code_challenge": {challenge}, "code_challenge_method": {"S256"}, "client_id": {clientID}}
	return "https://accounts.invalid/auth?" + v.Encode()
}

func (o *fakeOIDC) Exchange(_ context.Context, code, verifier string) (string, error) {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.exchanged++
	if o.err != nil {
		return "", o.err
	}
	h := sha256.Sum256([]byte(verifier))
	if !o.challenges[base64.RawURLEncoding.EncodeToString(h[:])] {
		return "", errors.New("pkce mismatch")
	}
	t, ok := o.tokens[code]
	if !ok {
		return "", errors.New("bad code")
	}
	return t, nil
}

type env struct {
	t     *testing.T
	store *MemStore
	clock *fakeClock
	rnd   *seqRand
	mail  *fakeMail
	oidc  *fakeOIDC
	svc   *Service
	h     http.Handler
	logs  *bytes.Buffer
	key   *rsa.PrivateKey
	cfg   Config
	deps  Deps
}

var testKey, otherKey *rsa.PrivateKey

func init() {
	testKey, _ = rsa.GenerateKey(rand.Reader, 2048)
	otherKey, _ = rsa.GenerateKey(rand.Reader, 2048)
}

func newEnv(t *testing.T, opts ...func(*Config)) *env {
	t.Helper()
	e := &env{t: t, store: NewMemStore(), clock: &fakeClock{t: time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)},
		rnd: &seqRand{}, mail: &fakeMail{}, oidc: &fakeOIDC{tokens: map[string]string{}, challenges: map[string]bool{}},
		logs: &bytes.Buffer{}, key: testKey}
	cfg := DefaultConfig(origin, bytes.Repeat([]byte{7}, 32))
	cfg.Argon = Argon2Params{Time: 1, MemoryKiB: 64, Threads: 1}
	cfg.PasswordLogin = true
	cfg.GoogleClientID, cfg.GoogleClientSecret = clientID, "secret"
	for _, o := range opts {
		o(&cfg)
	}
	e.cfg = cfg
	e.deps = Deps{Store: e.store, Now: e.clock.Now, Rand: e.rnd, Mailer: e.mail, OIDC: e.oidc,
		Verifier: NewIDTokenVerifier(&oidc.StaticKeySet{PublicKeys: []oidcPub{&testKey.PublicKey}}, clientID, e.clock.Now),
		Log:      slog.New(slog.NewTextHandler(e.logs, nil))}
	e.svc = e.build()
	return e
}

func (e *env) build() *Service {
	s, err := NewService(e.cfg, e.deps)
	if err != nil {
		e.t.Fatal(err)
	}
	e.h = s.Handler()
	return s
}

func (e *env) addUser(email string, verified bool, password string) User {
	e.t.Helper()
	id, _ := e.svc.token()
	u := User{ID: id, Email: email, EmailVerified: verified}
	if err := e.store.CreateUser(context.Background(), u); err != nil {
		e.t.Fatal(err)
	}
	if password != "" {
		if err := e.svc.EnrollPassword(context.Background(), id, password); err != nil {
			e.t.Fatal(err)
		}
	}
	return u
}

func (e *env) member(u User, tenant, role string) {
	e.t.Helper()
	if err := e.store.CreateMembership(context.Background(), Membership{UserID: u.ID, TenantID: tenant, Role: role, Active: true}); err != nil {
		e.t.Fatal(err)
	}
}

func (e *env) invite(id, tenant, email, role string) {
	e.t.Helper()
	err := e.store.CreateInvitation(context.Background(), Invitation{ID: id, TenantID: tenant, Email: email, Role: role, CreatedBy: "admin", ExpiresAt: e.clock.Now().Add(InviteTTL)})
	if err != nil {
		e.t.Fatal(err)
	}
}

// browser is a cookie jar plus request helpers. Not goroutine-safe; clone per goroutine.
type browser struct {
	e       *env
	cookies map[string]string
	last    map[string]*http.Cookie
	ip      string
	xff     string
}

func (e *env) browser() *browser {
	return &browser{e: e, cookies: map[string]string{}, last: map[string]*http.Cookie{}, ip: "192.0.2.10"}
}

func (b *browser) clone() *browser {
	c := b.e.browser()
	for k, v := range b.cookies {
		c.cookies[k] = v
	}
	c.ip, c.xff = b.ip, b.xff
	return c
}

func (b *browser) do(method, path string, body any, hdr map[string]string) *httptest.ResponseRecorder {
	var rd io.Reader
	if body != nil {
		j, _ := json.Marshal(body)
		rd = bytes.NewReader(j)
	}
	r := httptest.NewRequest(method, path, rd)
	r.RemoteAddr = b.ip + ":4000"
	if b.xff != "" {
		r.Header.Set("X-Forwarded-For", b.xff)
	}
	for k, v := range b.cookies {
		r.AddCookie(&http.Cookie{Name: k, Value: v})
	}
	for k, v := range hdr {
		r.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	b.e.h.ServeHTTP(w, r)
	for _, c := range w.Result().Cookies() {
		b.last[c.Name] = c
		if c.MaxAge < 0 {
			delete(b.cookies, c.Name)
		} else {
			b.cookies[c.Name] = c.Value
		}
	}
	return w
}

func (b *browser) get(path string) *httptest.ResponseRecorder { return b.do("GET", path, nil, nil) }

func (b *browser) csrf() string {
	w := b.get("/api/v1/auth/csrf")
	var o map[string]string
	_ = json.Unmarshal(w.Body.Bytes(), &o)
	return o["csrf"]
}

// post sends a correct same-origin request with a fresh CSRF token.
func (b *browser) post(path string, body any) *httptest.ResponseRecorder {
	hdr := map[string]string{"Origin": origin, headerCSRF: b.csrf()}
	if strings.HasPrefix(path, "/api/v1/invitations/") && strings.HasSuffix(path, "/accept") {
		var m map[string]any
		_ = json.Unmarshal(b.me().Body.Bytes(), &m)
		if binding, ok := m["session_binding"].(string); ok {
			hdr["X-Session-Binding"] = binding
		}
	}
	return b.do("POST", path, body, hdr)
}

func (b *browser) logout() *httptest.ResponseRecorder {
	var m map[string]any
	_ = json.Unmarshal(b.me().Body.Bytes(), &m)
	binding, _ := m["session_binding"].(string)
	return b.do("POST", "/api/v1/auth/logout", nil, map[string]string{"Origin": origin, headerCSRF: b.csrf(), "X-Session-Binding": binding})
}

func (b *browser) login(email, password string) *httptest.ResponseRecorder {
	return b.post("/api/v1/auth/login", map[string]string{"email": email, "password": password})
}
func (b *browser) verify(code string) *httptest.ResponseRecorder {
	return b.post("/api/v1/auth/login/verify", map[string]string{"code": code})
}

// signIn performs a full password plus code login for an enrolled user.
func (b *browser) signIn(email string) {
	b.e.t.Helper()
	if w := b.login(email, pw); w.Code != 202 {
		b.e.t.Fatalf("login %d %s", w.Code, w.Body)
	}
	if w := b.verify(b.e.mail.last()); w.Code != 200 {
		b.e.t.Fatalf("verify %d %s", w.Code, w.Body)
	}
}

func (b *browser) hasSession() bool { return b.cookies[cookieSession] != "" }

func (b *browser) me() *httptest.ResponseRecorder { return b.get("/api/v1/auth/me") }

// ---- Google fixtures ----

type oidcPub = crypto.PublicKey

func (e *env) mint(key *rsa.PrivateKey, alg jose.SignatureAlgorithm, claims map[string]any) string {
	e.t.Helper()
	s, err := jose.NewSigner(jose.SigningKey{Algorithm: alg, Key: key}, (&jose.SignerOptions{}).WithType("JWT"))
	if err != nil {
		e.t.Fatal(err)
	}
	p, _ := json.Marshal(claims)
	o, err := s.Sign(p)
	if err != nil {
		e.t.Fatal(err)
	}
	raw, _ := o.CompactSerialize()
	return raw
}

func (e *env) baseClaims(sub, email, nonce string) map[string]any {
	now := e.clock.Now()
	return map[string]any{"iss": GoogleIssuer, "aud": clientID, "sub": sub, "email": email, "email_verified": true,
		"nonce": nonce, "iat": now.Unix(), "exp": now.Add(time.Hour).Unix()}
}

type flow struct {
	state, nonce, challenge string
}

func (b *browser) startGoogle() (flow, *httptest.ResponseRecorder) {
	b.e.t.Helper()
	w := b.gstart("")
	if w.Code != 200 {
		return flow{}, w
	}
	u, _ := url.Parse(gurl(w))
	q := u.Query()
	if q.Get("code_challenge_method") != "S256" || q.Get("state") == "" || q.Get("nonce") == "" {
		b.e.t.Fatal("authorization URL missing state, nonce or S256 PKCE")
	}
	return flow{q.Get("state"), q.Get("nonce"), q.Get("code_challenge")}, w
}

// gstart is the CSRF-protected POST that begins Google sign-in.
func (b *browser) gstart(query string) *httptest.ResponseRecorder {
	return b.post("/api/v1/auth/google/start"+query, nil)
}

func gurl(w *httptest.ResponseRecorder) string {
	var o map[string]string
	_ = json.Unmarshal(w.Body.Bytes(), &o)
	return o["url"]
}

func (b *browser) callback(state, code string) *httptest.ResponseRecorder {
	return b.get("/api/v1/auth/google/callback?state=" + url.QueryEscape(state) + "&code=" + url.QueryEscape(code))
}

// googleLogin runs start + callback with an ID token built by mod (nil = valid).
func (b *browser) googleLogin(sub, email string, mod func(c map[string]any)) *httptest.ResponseRecorder {
	b.e.t.Helper()
	f, w := b.startGoogle()
	if f.state == "" {
		return w
	}
	c := b.e.baseClaims(sub, email, f.nonce)
	if mod != nil {
		mod(c)
	}
	b.e.oidc.tokens["code-"+f.state] = b.e.mint(b.e.key, jose.RS256, c)
	return b.callback(f.state, "code-"+f.state)
}

func isFailRedirect(w *httptest.ResponseRecorder) bool {
	return w.Code == 302 && strings.Contains(w.Header().Get("Location"), "/login?error=google_failed")
}

func body(w *httptest.ResponseRecorder) string { return w.Body.String() }
