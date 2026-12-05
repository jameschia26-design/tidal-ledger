package auth

import (
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"net/http"
	"net/url"
)

var allowedNext = map[string]bool{"/": true, "/invitations": true}

func (s *Service) googleFail(w http.ResponseWriter, r *http.Request) {
	s.setCookie(w, cookieOIDC, "", 0)
	http.Redirect(w, r, s.cfg.Origin+"/login?error=google_failed", http.StatusFound)
}

func (s *Service) handleGoogleStart(w http.ResponseWriter, r *http.Request) {
	if s.d.OIDC == nil || s.d.Verifier == nil || s.cfg.GoogleClientID == "" {
		s.fail(w, &apiErr{status: 503, code: "google_unavailable"})
		return
	}
	ctx := r.Context()
	ip, err := s.clientIP(r)
	if err != nil {
		s.fail(w, err)
		return
	}
	if err := s.limit(ctx, "oidc-start", ip, s.cfg.OIDCStartIP); err != nil {
		s.fail(w, err)
		return
	}
	if err := s.guard(r); err != nil { // unsafe: stores state and sets a cookie
		s.fail(w, err)
		return
	}
	next := r.URL.Query().Get("next")
	if next == "" {
		next = "/"
	}
	if !allowedNext[next] { // fixed local destinations only
		s.fail(w, errBadRequest)
		return
	}
	state, e1 := s.token()
	nonce, e2 := s.token()
	verifier, e3 := s.token()
	binding, e4 := s.token()
	if err := errors.Join(e1, e2, e3, e4); err != nil {
		s.fail(w, errUnavailable)
		return
	}
	cs := sha256.Sum256([]byte(verifier))
	st := OIDCState{StateHash: sha(state), Nonce: nonce, Verifier: verifier, BindingHash: sha(binding), Next: next, ExpiresAt: s.d.Now().Add(StateTTL)}
	if err := s.d.Store.PutOIDCState(ctx, st); err != nil {
		s.fail(w, errUnavailable)
		return
	}
	s.setCookie(w, cookieOIDC, binding, StateTTL)
	// JSON, not 302: the client sends a CSRF header via fetch, then navigates to the URL itself.
	writeJSON(w, 200, map[string]string{"url": s.d.OIDC.AuthURL(state, nonce, base64.RawURLEncoding.EncodeToString(cs[:]))})
}

// handleGoogleCallback is the one cross-site GET exception. It only consumes single-use state and
// creates a session; it never changes membership or accepts invitations.
func (s *Service) handleGoogleCallback(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	q := r.URL.Query()
	state, code := q.Get("state"), q.Get("code")
	bc, cerr := r.Cookie(cookieOIDC)
	// Single clear on every outcome.
	s.setCookie(w, cookieOIDC, "", 0)
	if s.d.OIDC == nil || s.d.Verifier == nil || q.Get("error") != "" || state == "" || code == "" || cerr != nil || bc.Value == "" {
		s.googleFail(w, r)
		return
	}
	// Atomic single use, before anything else is checked.
	st, err := s.d.Store.ConsumeOIDCState(ctx, sha(state), s.d.Now())
	if err != nil || !constEq(sha(bc.Value), st.BindingHash) {
		s.googleFail(w, r)
		return
	}
	raw, err := s.d.OIDC.Exchange(ctx, code, st.Verifier)
	if err != nil || raw == "" {
		s.googleFail(w, r)
		return
	}
	cl, err := s.d.Verifier.Verify(ctx, raw)
	if err != nil {
		s.googleFail(w, r)
		return
	}
	email, okEmail := NormalizeEmail(cl.Email)
	if cl.Issuer != GoogleIssuer || cl.Subject == "" || !cl.EmailVerified || !okEmail || !constEq(cl.Nonce, st.Nonce) || st.Nonce == "" {
		s.googleFail(w, r)
		return
	}
	u, err := s.resolveGoogle(r, cl.Subject, email)
	if err != nil {
		s.googleFail(w, r)
		return
	}
	sess, tok, err := s.startSession(w, u.ID)
	if err != nil || s.d.Store.CreateSession(ctx, sess) != nil {
		s.googleFail(w, r)
		return
	}
	if s.revokePresented(r) != nil {
		s.googleFail(w, r)
		return
	}
	s.issueCookie(w, tok, SessionTTL)
	dest, _ := url.JoinPath(s.cfg.Origin, st.Next)
	http.Redirect(w, r, dest, http.StatusFound)
}

// resolveGoogle keys on (issuer, sub). A new subject is admitted only with a live invitation for the
// verified email, and never attaches to an existing account that has the same email.
func (s *Service) resolveGoogle(r *http.Request, sub, email string) (User, error) {
	ctx := r.Context()
	u, err := s.d.Store.UserByIdentity(ctx, GoogleIssuer, sub)
	if err == nil {
		if u.Disabled {
			return User{}, errForbidden
		}
		return u, nil
	}
	if !errors.Is(err, ErrNotFound) {
		return User{}, err
	}
	if _, err := s.d.Store.UserByEmail(ctx, email); err == nil {
		return User{}, errForbidden // no silent linking
	} else if !errors.Is(err, ErrNotFound) {
		return User{}, err
	}
	invs, err := s.d.Store.PendingInvitations(ctx, email, s.d.Now())
	if err != nil || len(invs) == 0 {
		return User{}, errForbidden
	}
	id, err := s.token()
	if err != nil {
		return User{}, err
	}
	nu := User{ID: id, Email: email, EmailVerified: true}
	if err := s.d.Store.CreateUserWithIdentity(ctx, nu, GoogleIssuer, sub); err != nil {
		if !errors.Is(err, ErrConflict) {
			return User{}, err
		}
		// Lost a race for the same subject: accept only if it is that subject's existing user.
		u, err := s.d.Store.UserByIdentity(ctx, GoogleIssuer, sub)
		if err != nil || u.Disabled {
			return User{}, errForbidden
		}
		return u, nil
	}
	return nu, nil
}
