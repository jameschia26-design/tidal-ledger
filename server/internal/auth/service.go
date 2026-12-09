package auth

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/mail"
	"strconv"
	"strings"
	"time"
)

// Mailer delivers one login code. Implementations must not log the code.
type Mailer interface {
	SendLoginCode(ctx context.Context, to, code string) error
}

// Deps are everything the Service touches; tests inject fakes for all of it.
type Deps struct {
	Store    Store
	Now      func() time.Time
	Rand     io.Reader // production: crypto/rand.Reader
	Mailer   Mailer    // nil disables password sign-in
	OIDC     OIDCClient
	Verifier OIDCVerifier
	Log      *slog.Logger
}

type Service struct {
	cfg    Config
	d      Deps
	hasher *Hasher
	dummy  string // valid Argon2id hash used when the account does not exist
	// rateKey keys the HMAC over rate-limit subjects, so a leaked limiter table cannot be reversed
	// into emails or IPs by dictionary. Derived from CSRFKey (shared by all instances) with a label.
	rateKey []byte
}

const (
	cookieSession   = "__Host-sage_session"
	cookiePre       = "__Host-sage_pre"
	cookieChallenge = "__Host-sage_challenge"
	cookieOIDC      = "__Host-sage_oidc"
	headerCSRF      = "X-CSRF-Token"
)

func NewService(cfg Config, d Deps) (*Service, error) {
	if err := cfg.Validate(); err != nil {
		return nil, err
	}
	if d.Store == nil || d.Now == nil || d.Rand == nil {
		return nil, errors.New("store, clock and random source are required")
	}
	if d.Log == nil {
		d.Log = slog.New(slog.NewTextHandler(io.Discard, nil))
	}
	// Password sign-in normally needs delivery; without a mailer it stays disabled, never
	// simulated. Dev password-only mode sends no mail, so it may run without one.
	cfg.PasswordLogin = cfg.PasswordLogin && (d.Mailer != nil || cfg.DevPasswordOnly)
	s := &Service{cfg: cfg, d: d, hasher: NewHasher(cfg.Argon, cfg.MaxHashing, d.Rand)}
	rk := hmac.New(sha256.New, cfg.CSRFKey)
	rk.Write([]byte("sage rate key v1"))
	s.rateKey = rk.Sum(nil)
	junk, err := s.token()
	if err != nil {
		return nil, err
	}
	if s.dummy, err = s.hasher.Hash(context.Background(), junk); err != nil {
		return nil, err
	}
	return s, nil
}

func (s *Service) Hasher() *Hasher { return s.hasher }

// ---- primitives ----

func sha(v string) string { h := sha256.Sum256([]byte(v)); return hex.EncodeToString(h[:]) }

func (s *Service) token() (string, error) {
	b := make([]byte, 32) // 256 bits
	if _, err := io.ReadFull(s.d.Rand, b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

// code returns an unbiased six-digit string by rejection sampling.
func (s *Service) code() (string, error) {
	const limit = 4294 * 1000000 // largest multiple of 10^6 below 2^32
	var b [4]byte
	for i := 0; i < 64; i++ {
		if _, err := io.ReadFull(s.d.Rand, b[:]); err != nil {
			return "", err
		}
		n := uint32(b[0])<<24 | uint32(b[1])<<16 | uint32(b[2])<<8 | uint32(b[3])
		if n < limit {
			v := strconv.Itoa(int(n % 1000000))
			return strings.Repeat("0", 6-len(v)) + v, nil
		}
	}
	return "", errors.New("random source unusable")
}

// NormalizeEmail lowercases and validates; no provider-specific alias handling.
func NormalizeEmail(raw string) (string, bool) {
	e := strings.ToLower(strings.TrimSpace(raw))
	if e == "" || len(e) > 254 || strings.Count(e, "@") != 1 {
		return "", false
	}
	a, err := mail.ParseAddress(e)
	if err != nil || a.Address != e || a.Name != "" {
		return "", false
	}
	return e, true
}

// ---- http plumbing ----

type apiErr struct {
	status int
	code   string
	retry  time.Duration
}

func (e *apiErr) Error() string { return e.code }

var (
	errUnauth      = &apiErr{status: 401, code: "unauthenticated"}
	errForbidden   = &apiErr{status: 403, code: "forbidden"}
	errBadRequest  = &apiErr{status: 400, code: "bad_request"}
	errInvalidCred = &apiErr{status: 401, code: "invalid_credentials"}
	errUnavailable = &apiErr{status: 503, code: "unavailable"}
)

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func (s *Service) fail(w http.ResponseWriter, err error) {
	var ae *apiErr
	if !errors.As(err, &ae) {
		s.d.Log.Error("auth failure", "kind", "internal") // never log err: may embed request data
		ae = errUnavailable
	}
	if ae.status == 429 {
		secs := int(ae.retry.Round(time.Second) / time.Second)
		secs = max(1, min(secs, 3600))
		w.Header().Set("Retry-After", strconv.Itoa(secs))
	}
	writeJSON(w, ae.status, map[string]string{"error": ae.code})
}

func (s *Service) cookie(name, value string, ttl time.Duration) *http.Cookie {
	c := &http.Cookie{Name: name, Value: value, Path: "/", Secure: true, HttpOnly: true, SameSite: http.SameSiteLaxMode}
	if value == "" {
		c.MaxAge = -1
	} else {
		c.MaxAge = int(ttl / time.Second)
	}
	return c
}

func (s *Service) setCookie(w http.ResponseWriter, name, value string, ttl time.Duration) {
	http.SetCookie(w, s.cookie(name, value, ttl))
}

// Handler serves the auth API. Every response is no-store; no CORS headers are ever sent.
func (s *Service) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/v1/auth/csrf", s.handleCSRF)
	mux.HandleFunc("POST /api/v1/auth/login", s.handleLogin)
	mux.HandleFunc("POST /api/v1/auth/login/verify", s.handleLoginVerify)
	mux.HandleFunc("POST /api/v1/auth/google/start", s.handleGoogleStart)
	mux.HandleFunc("GET /api/v1/auth/google/callback", s.handleGoogleCallback)
	mux.HandleFunc("POST /api/v1/auth/logout", s.handleLogout)
	mux.HandleFunc("GET /api/v1/auth/me", s.handleMe)
	mux.HandleFunc("GET /api/v1/invitations", s.handleListInvitations)
	mux.HandleFunc("POST /api/v1/invitations/{id}/accept", s.handleAccept)
	mux.HandleFunc("POST /api/v1/tenants/{tid}/invitations", s.handleInvite)
	mux.HandleFunc("POST /api/v1/tenants/{tid}/invitations/{id}/revoke", s.handleRevoke)
	mux.HandleFunc("GET /api/v1/tenants/{tid}/members", s.handleListMembers)
	mux.HandleFunc("POST /api/v1/tenants/{tid}/members/{uid}/role", s.handleSetMemberRole)
	mux.HandleFunc("POST /api/v1/tenants/{tid}/members/{uid}/remove", s.handleRemoveMember)
	return noStore(mux)
}

func noStore(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Pragma", "no-cache")
		next.ServeHTTP(w, r)
	})
}

// clientIP trusts X-Forwarded-For only when the direct peer is a configured proxy, and then takes the
// right-most entry that is not itself a trusted proxy.
func (s *Service) clientIP(r *http.Request) (string, error) {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return "", errBadRequest
	}
	peer := net.ParseIP(host)
	if peer == nil {
		return "", errBadRequest
	}
	if !s.trusted(peer) {
		return rateIP(peer), nil
	}
	parts := strings.Split(strings.Join(r.Header.Values("X-Forwarded-For"), ","), ",")
	for i := len(parts) - 1; i >= 0; i-- {
		ip := net.ParseIP(strings.TrimSpace(parts[i]))
		if ip == nil {
			return "", errBadRequest
		}
		if !s.trusted(ip) {
			return rateIP(ip), nil
		}
	}
	return rateIP(peer), nil
}

// rateIP is the limiter identity of a client: IPv4-mapped IPv6 collapses to IPv4, and any other IPv6
// address collapses to its /64, because one subscriber routinely controls a whole /64.
func rateIP(ip net.IP) string {
	if v4 := ip.To4(); v4 != nil {
		return v4.String()
	}
	return ip.Mask(net.CIDRMask(64, 128)).String() + "/64"
}

func (s *Service) trusted(ip net.IP) bool {
	for _, n := range s.cfg.TrustedProxies {
		if n.Contains(ip) {
			return true
		}
	}
	return false
}

// limit counts one hit before expensive work. Store error => 503 (fail closed); over => 429.
func (s *Service) limit(ctx context.Context, name, subject string, l Limit) error {
	m := hmac.New(sha256.New, s.rateKey)
	m.Write([]byte(name + "\x00" + subject))
	n, end, err := s.d.Store.RateHit(ctx, name+"|"+hex.EncodeToString(m.Sum(nil)), l.Window, s.d.Now())
	if err != nil {
		return errUnavailable
	}
	if n > l.Max {
		return &apiErr{status: 429, code: "rate_limited", retry: end.Sub(s.d.Now())}
	}
	return nil
}

func (s *Service) limitGlobal(ctx context.Context, name string, l Limit) error {
	return s.limit(ctx, name, "*", l)
}

// ---- CSRF and Origin ----

// csrfBinding ties the token to the session cookie when present, else to the pre-auth cookie.
func (s *Service) csrfBinding(r *http.Request) string {
	if c, err := r.Cookie(cookieSession); err == nil && c.Value != "" {
		return "s|" + sha(c.Value)
	}
	if c, err := r.Cookie(cookiePre); err == nil {
		if tok, ok := s.verifyPre(c.Value); ok {
			return "p|" + tok
		}
	}
	return ""
}

// The pre-auth cookie is "token.HMAC(token)": an unsigned or foreign value never becomes a binding,
// so an attacker cannot fix a victim's CSRF binding by planting a cookie.
func (s *Service) signPre(tok string) string {
	m := hmac.New(sha256.New, s.cfg.CSRFKey)
	m.Write([]byte("pre|" + tok))
	return tok + "." + base64.RawURLEncoding.EncodeToString(m.Sum(nil))
}

func (s *Service) verifyPre(v string) (string, bool) {
	tok, _, ok := strings.Cut(v, ".")
	if !ok || len(tok) < 32 || !constEq(v, s.signPre(tok)) {
		return "", false
	}
	return tok, true
}

func (s *Service) csrfToken(binding string) string {
	m := hmac.New(sha256.New, s.cfg.CSRFKey)
	m.Write([]byte("csrf|" + binding))
	return base64.RawURLEncoding.EncodeToString(m.Sum(nil))
}

// Guard enforces exact Origin and a valid CSRF token on an unsafe request.
func (s *Service) Guard(r *http.Request) error { return s.guard(r) }

// guard enforces exact Origin and a valid CSRF token on an unsafe request.
func (s *Service) guard(r *http.Request) error {
	// Exactly one Origin header, byte-equal to the configured origin (no default-port or case folding).
	if ov := r.Header.Values("Origin"); len(ov) != 1 || ov[0] != s.cfg.Origin {
		return errForbidden
	}
	b := s.csrfBinding(r)
	got := r.Header.Get(headerCSRF)
	if b == "" || got == "" || subtle.ConstantTimeCompare([]byte(got), []byte(s.csrfToken(b))) != 1 {
		return errForbidden
	}
	return nil
}

func (s *Service) handleCSRF(w http.ResponseWriter, r *http.Request) {
	if s.csrfBinding(r) == "" {
		pre, err := s.token()
		if err != nil {
			s.fail(w, errUnavailable)
			return
		}
		signed := s.signPre(pre)
		s.setCookie(w, cookiePre, signed, 24*time.Hour)
		r.AddCookie(&http.Cookie{Name: cookiePre, Value: signed})
	}
	writeJSON(w, 200, map[string]string{"csrf": s.csrfToken(s.csrfBinding(r))})
}

func decode(r *http.Request, v any) error {
	d := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 4096))
	d.DisallowUnknownFields()
	if d.Decode(v) != nil || d.Decode(&struct{}{}) != io.EOF {
		return errBadRequest
	}
	return nil
}

// ---- sessions ----

func (s *Service) startSession(w http.ResponseWriter, userID string) (Session, string, error) {
	tok, err := s.token()
	if err != nil {
		return Session{}, "", err
	}
	now := s.d.Now()
	sess := Session{TokenHash: sha(tok), UserID: userID, CreatedAt: now, ExpiresAt: now.Add(SessionTTL)}
	return sess, tok, nil
}

func (s *Service) issueCookie(w http.ResponseWriter, tok string, ttl time.Duration) {
	s.setCookie(w, cookieSession, tok, ttl)
}

// revokePresented revokes the session the browser presented, if any. Called on every new login so a
// fresh sign-in (same or different user) never leaves the old cookie usable.
func (s *Service) revokePresented(r *http.Request) error {
	if c, err := r.Cookie(cookieSession); err == nil && c.Value != "" {
		return s.d.Store.RevokeSession(r.Context(), sha(c.Value))
	}
	return nil
}

// Principal is an authenticated, enabled user.
type Principal struct {
	User      User
	TokenHash string
	Session   Session
}

// Authenticate validates the session cookie server-side on every call.
func (s *Service) SessionBinding(p Principal) string { return s.sessionBinding(p.TokenHash) }

func (s *Service) Authenticate(r *http.Request) (Principal, error) {
	c, err := r.Cookie(cookieSession)
	if err != nil || c.Value == "" {
		return Principal{}, errUnauth
	}
	h := sha(c.Value)
	sess, err := s.d.Store.SessionByHash(r.Context(), h)
	if errors.Is(err, ErrNotFound) {
		return Principal{}, errUnauth
	}
	if err != nil {
		return Principal{}, errUnavailable
	}
	now := s.d.Now()
	if sess.Revoked || !now.Before(sess.ExpiresAt) || now.Sub(sess.CreatedAt) >= SessionTTL {
		return Principal{}, errUnauth
	}
	u, err := s.d.Store.UserByID(r.Context(), sess.UserID)
	if errors.Is(err, ErrNotFound) {
		return Principal{}, errUnauth
	}
	if err != nil {
		return Principal{}, errUnavailable
	}
	if u.Disabled {
		return Principal{}, errUnauth
	}
	return Principal{User: u, TokenHash: h, Session: sess}, nil
}

// RequireMember wraps a handler: valid session plus an active membership in {tid} (and role, if
// non-empty) checked against storage on every request. Identity alone grants nothing.
func (s *Service) RequireMember(role string, next func(http.ResponseWriter, *http.Request, Principal, Membership)) http.Handler {
	return noStore(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p, err := s.Authenticate(r)
		if err != nil {
			s.fail(w, err)
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			if err := s.guard(r); err != nil {
				s.fail(w, err)
				return
			}
		}
		m, err := s.authorize(r.Context(), p, r.PathValue("tid"), role)
		if err != nil {
			s.fail(w, err)
			return
		}
		next(w, r, p, m)
	}))
}

func (s *Service) authorize(ctx context.Context, p Principal, tenant, role string) (Membership, error) {
	m, err := s.d.Store.Membership(ctx, p.User.ID, tenant)
	if errors.Is(err, ErrNotFound) {
		return Membership{}, errForbidden
	}
	if err != nil {
		return Membership{}, errUnavailable
	}
	if !m.Active || !validRole(m.Role) || (role != "" && m.Role != role) {
		return Membership{}, errForbidden
	}
	return m, nil
}

// sessionBinding is separate from CSRF and never exposes the session token or its stored hash.
func (s *Service) sessionBinding(hash string) string {
	m := hmac.New(sha256.New, s.cfg.CSRFKey)
	m.Write([]byte("session-binding|" + hash))
	return base64.RawURLEncoding.EncodeToString(m.Sum(nil))
}

func (s *Service) validSessionBinding(r *http.Request, p Principal) bool {
	got := r.Header.Get("X-Session-Binding")
	return got != "" && subtle.ConstantTimeCompare([]byte(got), []byte(s.sessionBinding(p.TokenHash))) == 1
}

func (s *Service) handleLogout(w http.ResponseWriter, r *http.Request) {
	if err := s.guard(r); err != nil {
		s.fail(w, err)
		return
	}
	p, err := s.Authenticate(r)
	if err != nil {
		s.fail(w, err)
		return
	}
	if !s.validSessionBinding(r, p) {
		s.fail(w, errForbidden)
		return
	}
	// Revoke the rotation family even if rotation races this request. Never clear the cookie:
	// a delayed response could otherwise erase a newer session from another tab.
	if err := s.d.Store.RevokeSession(r.Context(), p.TokenHash); err != nil {
		s.fail(w, errUnavailable)
		return
	}
	writeJSON(w, 200, map[string]string{"status": "signed_out"})
}

func (s *Service) handleMe(w http.ResponseWriter, r *http.Request) {
	p, err := s.Authenticate(r)
	if err != nil {
		s.fail(w, err)
		return
	}
	ms, err := s.d.Store.Memberships(r.Context(), p.User.ID)
	if err != nil {
		s.fail(w, errUnavailable)
		return
	}
	type mo struct {
		Tenant string `json:"tenant"`
		Role   string `json:"role"`
	}
	out := []mo{}
	for _, m := range ms {
		if m.Active {
			out = append(out, mo{m.TenantID, m.Role})
		}
	}
	writeJSON(w, 200, map[string]any{"email": p.User.Email, "memberships": out, "session_binding": s.sessionBinding(p.TokenHash)})
}

// ---- operator-only methods (no HTTP route) ----

// EnrollPassword is the hook for a separately reviewed enrollment flow. It revokes existing sessions.
func (s *Service) EnrollPassword(ctx context.Context, userID, password string) error {
	if len(password) < 12 || len(password) > 1024 {
		return errors.New("password length out of range")
	}
	h, err := s.hasher.Hash(ctx, password)
	if err != nil {
		return err
	}
	return s.d.Store.ChangePassword(ctx, userID, h)
}

// DisableUser disables the account and revokes its sessions.
func (s *Service) DisableUser(ctx context.Context, userID string) error {
	return s.d.Store.SetDisabled(ctx, userID, true)
}

func subtleEq(a, b []byte) bool { return subtle.ConstantTimeCompare(a, b) == 1 }
