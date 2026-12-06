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
	if okEmail && len(s.cfg.AllowedEmails) > 0 && !s.cfg.AllowedEmails[email] {
		okEmail = false
	}
	if cl.Issuer != GoogleIssuer || cl.Subject == "" || !cl.EmailVerified || !okEmail || !constEq(cl.Nonce, st.Nonce) || st.Nonce == "" {
		s.googleFail(w, r)
		return
	}
	if st.SecurityEpoch <= 0 {
		s.googleFail(w, r)
		return
	}
	u, err := s.d.Store.UserByIdentity(ctx, GoogleIssuer, cl.Subject)
	if errors.Is(err, ErrNotFound) {
		// An operator-provisioned account keeps its password and memberships; link the Google
		// identity on first successful sign-in instead of colliding on the email address.
		if existing, e := s.d.Store.UserByEmail(ctx, email); e == nil {
			if existing.Disabled || !existing.EmailVerified {
				s.googleFail(w, r)
				return
			}
			sess, tok, sessionErr := s.startSession(w, existing.ID)
			if sessionErr != nil {
				s.googleFail(w, r)
				return
			}
			aerr := s.d.Store.AttachGoogleIdentity(ctx, existing.ID, GoogleIssuer, cl.Subject, sess, existing.AuthGeneration, st.SecurityEpoch)
			if aerr == nil {
				if s.revokePresented(r) != nil {
					s.googleFail(w, r)
					return
				}
				s.issueCookie(w, tok, SessionTTL)
				dest, _ := url.JoinPath(s.cfg.Origin, st.Next)
				http.Redirect(w, r, dest, http.StatusFound)
				return
			}
			if !errors.Is(aerr, ErrConflict) {
				s.googleFail(w, r)
				return
			}
			u, err = s.d.Store.UserByIdentity(ctx, GoogleIssuer, cl.Subject)
		}
	}
	if errors.Is(err, ErrNotFound) {
		id, tokenErr := s.token()
		if tokenErr != nil {
			s.googleFail(w, r)
			return
		}
		u = User{ID: id, Email: email, EmailVerified: true}
		sess, tok, sessionErr := s.startSession(w, id)
		if sessionErr != nil {
			s.googleFail(w, r)
			return
		}
		previous := ""
		if c, err := r.Cookie(cookieSession); err == nil && c.Value != "" {
			previous = sha(c.Value)
		}
		err = s.d.Store.AdmitGoogleUser(ctx, u, GoogleIssuer, cl.Subject, sess, st.SecurityEpoch, previous, s.d.Now)
		if err == nil {
			s.issueCookie(w, tok, SessionTTL)
			dest, _ := url.JoinPath(s.cfg.Origin, st.Next)
			http.Redirect(w, r, dest, http.StatusFound)
			return
		}
		if errors.Is(err, ErrConflict) {
			// Only an identity race may fall back; email collisions never link accounts.
			u, err = s.d.Store.UserByIdentity(ctx, GoogleIssuer, cl.Subject)
		}
	}
	if err != nil || u.Disabled {
		s.googleFail(w, r)
		return
	}
	sess, tok, err := s.startSession(w, u.ID)
	if err != nil || s.d.Store.CreateGoogleSession(ctx, sess, u.AuthGeneration, st.SecurityEpoch) != nil {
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
