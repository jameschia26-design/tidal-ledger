package auth

import (
	"errors"
	"net/http"
	"strings"
)

type loginReq struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

// handleLogin: password alone never yields a session. It only starts an emailed-code challenge bound
// to a separate browser secret.
func (s *Service) handleLogin(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	if !s.cfg.PasswordLogin {
		s.fail(w, &apiErr{status: 403, code: "password_login_disabled"})
		return
	}
	if err := s.guard(r); err != nil {
		s.fail(w, err)
		return
	}
	var req loginReq
	if err := decode(r, &req); err != nil {
		s.fail(w, err)
		return
	}
	email, ok := NormalizeEmail(req.Email)
	if !ok || req.Password == "" || len(req.Password) > 1024 {
		s.fail(w, errBadRequest)
		return
	}
	ip, err := s.clientIP(r)
	if err != nil {
		s.fail(w, err)
		return
	}
	// Unknown accounts count too: limits are keyed on the submitted address, not on existence.
	// The tight bucket is (account, IP) so junk from one address cannot lock the real user out; the
	// looser per-account cap bounds distributed guessing. Per-(account, IP) is checked first so one IP
	// cannot burn the global per-account budget beyond its own bucket.
	// ponytail: counts every attempt, not only failures (stricter); add success credit if lockouts hurt.
	for _, c := range []struct {
		n, k string
		l    Limit
	}{{"login-acct-ip", email + "\x00" + ip, s.cfg.LoginAcct}, {"login-ip", ip, s.cfg.LoginIP}, {"login-acct-all", email, s.cfg.LoginAcctAll}} {
		if err := s.limit(ctx, c.n, c.k, c.l); err != nil {
			s.fail(w, err)
			return
		}
	}

	u, err := s.d.Store.UserByEmail(ctx, email)
	known := err == nil
	if err != nil && !errors.Is(err, ErrNotFound) {
		s.fail(w, errUnavailable)
		return
	}
	hash := s.dummy
	if known && u.PasswordHash != "" {
		hash = u.PasswordHash
	}
	okPw, err := s.hasher.Verify(ctx, req.Password, hash)
	if err != nil {
		s.fail(w, errUnavailable)
		return
	}
	if !known || u.PasswordHash == "" || u.Disabled || !okPw {
		s.fail(w, errInvalidCred)
		return
	}

	// Dev-only staging bypass: one step, no emailed code, and only for an explicitly listed
	// account. LoadConfig refuses to start with this on a production origin, so this branch is
	// unreachable in the shipped production app.
	if s.cfg.DevPasswordOnly && s.cfg.DevAccounts[email] {
		// no mail is sent: the account is explicitly listed and this mode is refused in production
		sess, tok, err := s.startSession(w, u.ID)
		if err != nil || s.d.Store.CreateSession(ctx, sess) != nil {
			s.fail(w, errUnavailable)
			return
		}
		if err := s.revokePresented(r); err != nil {
			s.fail(w, errUnavailable)
			return
		}
		s.issueCookie(w, tok, SessionTTL)
		writeJSON(w, 200, map[string]string{"status": "signed_in"})
		return
	}

	if s.d.Mailer == nil {
		s.fail(w, &apiErr{status: 403, code: "password_login_disabled"})
		return
	}

	// Issuance limits apply only after a correct password, so they cannot be used as an oracle.
	for _, c := range []struct {
		n, k string
		l    Limit
	}{{"code-cool", u.ID, s.cfg.CodeCool}, {"code-acct", u.ID, s.cfg.CodeAcct}, {"code-ip", ip, s.cfg.CodeIP}, {"code-global", "*", s.cfg.CodeGlobal}} {
		if err := s.limit(ctx, c.n, c.k, c.l); err != nil {
			s.fail(w, err)
			return
		}
	}
	code, err := s.code()
	if err != nil {
		s.fail(w, errUnavailable)
		return
	}
	id, err1 := s.token()
	secret, err2 := s.token()
	if err1 != nil || err2 != nil {
		s.fail(w, errUnavailable)
		return
	}
	codeHash, err := s.hasher.Hash(ctx, code)
	if err != nil {
		s.fail(w, errUnavailable)
		return
	}
	ch := Challenge{ID: id, UserID: u.ID, Purpose: PurposeLogin, CodeHash: codeHash, BrowserHash: sha(secret), ExpiresAt: s.d.Now().Add(ChallengeTTL)}
	if err := s.d.Store.PutPasswordChallenge(ctx, ch, u.PasswordHash, u.AuthGeneration); err != nil {
		s.fail(w, errUnavailable)
		return
	}
	// Delivery failure: invalidate the challenge, no session, no cookie. The cooldown stays spent, so
	// a retry is possible after CodeCool.Window.
	if err := s.d.Mailer.SendLoginCode(ctx, u.Email, code); err != nil {
		_ = s.d.Store.DeleteChallenge(ctx, id)
		s.fail(w, errUnavailable)
		return
	}
	s.setCookie(w, cookieChallenge, id+"."+secret, ChallengeTTL)
	writeJSON(w, 202, map[string]string{"status": "code_sent"})
}

type verifyReq struct {
	Code string `json:"code"`
}

func (s *Service) handleLoginVerify(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	if !s.cfg.PasswordLogin {
		s.fail(w, &apiErr{status: 403, code: "password_login_disabled"})
		return
	}
	if err := s.guard(r); err != nil {
		s.fail(w, err)
		return
	}
	var req verifyReq
	if err := decode(r, &req); err != nil || len(req.Code) != 6 || strings.Trim(req.Code, "0123456789") != "" {
		s.fail(w, errBadRequest)
		return
	}
	c, err := r.Cookie(cookieChallenge)
	if err != nil {
		s.fail(w, errInvalidCred)
		return
	}
	id, secret, ok := strings.Cut(c.Value, ".")
	if !ok || id == "" || secret == "" {
		s.fail(w, errInvalidCred)
		return
	}
	ip, err := s.clientIP(r)
	if err != nil {
		s.fail(w, err)
		return
	}
	for _, c := range []struct {
		n, k string
		l    Limit
	}{{"verify-ip", ip, s.cfg.VerifyIP}, {"verify-acct", id, s.cfg.VerifyAcct}} {
		if err := s.limit(ctx, c.n, c.k, c.l); err != nil {
			s.fail(w, err)
			return
		}
	}
	// The attempt is persisted before any comparison, so crashes or races cannot grant extra tries.
	ch, err := s.d.Store.BeginChallengeAttempt(ctx, id, s.d.Now(), MaxAttempts)
	if errors.Is(err, ErrNotFound) {
		s.fail(w, errInvalidCred)
		return
	}
	if err != nil {
		s.fail(w, errUnavailable)
		return
	}
	okCode, err := s.hasher.Verify(ctx, req.Code, ch.CodeHash)
	if err != nil {
		s.fail(w, errUnavailable)
		return
	}
	// Evaluate all checks without short-circuit so timing is uniform.
	okBrowser := constEq(sha(secret), ch.BrowserHash)
	okPurpose := ch.Purpose == PurposeLogin
	if !(okCode && okBrowser && okPurpose) {
		s.fail(w, errInvalidCred)
		return
	}
	u, err := s.d.Store.UserByID(ctx, ch.UserID)
	if errors.Is(err, ErrNotFound) || (err == nil && u.Disabled) {
		s.fail(w, errInvalidCred)
		return
	}
	if err != nil {
		s.fail(w, errUnavailable)
		return
	}
	sess, tok, err := s.startSession(w, u.ID)
	if err != nil {
		s.fail(w, errUnavailable)
		return
	}
	won, err := s.d.Store.ConsumeChallenge(ctx, id, s.d.Now(), sess)
	if err != nil {
		s.fail(w, errUnavailable)
		return
	}
	if !won {
		s.fail(w, errInvalidCred)
		return
	}
	if err := s.revokePresented(r); err != nil {
		s.fail(w, errUnavailable)
		return
	}
	s.setCookie(w, cookieChallenge, "", 0)
	s.issueCookie(w, tok, SessionTTL)
	writeJSON(w, 200, map[string]string{"status": "signed_in"})
}

func constEq(a, b string) bool { return subtleEq([]byte(a), []byte(b)) }
