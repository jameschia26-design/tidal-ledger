package auth

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/go-jose/go-jose/v4"
)

type callbackInterleaveStore struct {
	Store
	before func(Session)
	after  func(Session)
}

func (s callbackInterleaveStore) CreateGoogleSession(ctx context.Context, sess Session, generation, epoch int64) error {
	if s.before != nil {
		s.before(sess)
	}
	err := s.Store.CreateGoogleSession(ctx, sess, generation, epoch)
	if err == nil && s.after != nil {
		s.after(sess)
	}
	return err
}

func TestGoogleCallbackGenerationInterleavings(t *testing.T) {
	for _, name := range []string{"password", "disable-reenable", "normal"} {
		t.Run(name, func(t *testing.T) {
			e := newEnv(t)
			u := User{ID: "google", Email: "google@example.test", EmailVerified: true}
			if err := e.store.CreateUserWithIdentity(context.Background(), u, GoogleIssuer, "sub"); err != nil {
				t.Fatal(err)
			}
			e.deps.Store = callbackInterleaveStore{Store: e.store, before: func(sess Session) {
				var err error
				switch name {
				case "password":
					err = e.store.ChangePassword(context.Background(), u.ID, "changed")
				case "disable-reenable":
					err = e.store.SetDisabled(context.Background(), u.ID, true)
					if err == nil {
						err = e.store.SetDisabled(context.Background(), u.ID, false)
					}
				}
				if err != nil {
					t.Fatal(err)
				}
			}}
			e.svc = e.build()
			b := e.browser()
			w := b.googleLogin("sub", u.Email, nil)
			if name == "normal" {
				if isFailRedirect(w) || w.Code != 302 {
					t.Fatalf("normal callback: %d %s", w.Code, w.Header().Get("Location"))
				}
				if b.get("/api/v1/auth/me").Code != 200 {
					t.Fatal("normal callback did not create usable session")
				}
			} else {
				if !isFailRedirect(w) {
					t.Fatalf("stale callback succeeded: %d %s", w.Code, w.Header().Get("Location"))
				}
				if n := e.store.SessionCount(); n != 0 {
					t.Fatalf("stale callback created %d sessions", n)
				}
				if b.hasSession() {
					t.Fatal("stale callback issued session cookie")
				}
				for _, c := range w.Result().Cookies() {
					if c.Name == cookieSession && c.Value != "" && c.MaxAge >= 0 {
						t.Fatal("stale callback issued usable session cookie")
					}
				}
				if w := b.me(); w.Code != http.StatusUnauthorized {
					t.Fatalf("stale callback authenticated: %d", w.Code)
				}
			}
		})
	}
}

// Pause the callback after its session is committed, then revoke before it issues the cookie.
func TestGoogleCallbackRevokedBeforeCookie(t *testing.T) {
	for _, action := range []string{"password", "disable-reenable"} {
		t.Run(action, func(t *testing.T) {
			e := newEnv(t)
			u := User{ID: "google", Email: "google@example.test", EmailVerified: true}
			if err := e.store.CreateUserWithIdentity(context.Background(), u, GoogleIssuer, "sub"); err != nil {
				t.Fatal(err)
			}
			created := make(chan Session, 1)
			resume := make(chan struct{})
			defer close(resume)
			e.deps.Store = callbackInterleaveStore{Store: e.store, after: func(sess Session) { created <- sess; <-resume }}
			e.svc = e.build()
			b := e.browser()
			flow, w := b.startGoogle()
			if flow.state == "" {
				t.Fatalf("Google start failed: %d", w.Code)
			}
			code := "code-" + flow.state
			e.oidc.tokens[code] = e.mint(e.key, jose.RS256, e.baseClaims("sub", u.Email, flow.nonce))
			done := make(chan *httptest.ResponseRecorder, 1)
			go func() { done <- b.callback(flow.state, code) }()
			var sess Session
			select {
			case sess = <-created:
			case <-time.After(5 * time.Second):
				t.Fatal("callback did not create session")
			}
			stored, err := e.store.SessionByHash(context.Background(), sess.TokenHash)
			if err != nil || stored.Revoked {
				t.Fatalf("session not live before revocation: %+v %v", stored, err)
			}
			if action == "password" {
				err = e.store.ChangePassword(context.Background(), u.ID, "changed")
			} else {
				err = e.store.SetDisabled(context.Background(), u.ID, true)
				if err == nil {
					err = e.store.SetDisabled(context.Background(), u.ID, false)
				}
			}
			if err != nil {
				t.Fatal(err)
			}
			stored, err = e.store.SessionByHash(context.Background(), sess.TokenHash)
			if err != nil || !stored.Revoked {
				t.Fatalf("session not revoked: %+v %v", stored, err)
			}
			resume <- struct{}{}
			select {
			case w = <-done:
			case <-time.After(5 * time.Second):
				t.Fatal("callback did not finish")
			}
			if isFailRedirect(w) || w.Code != http.StatusFound {
				t.Fatalf("callback did not issue cookie: %d %s", w.Code, w.Header().Get("Location"))
			}
			if !b.hasSession() || sha(b.cookies[cookieSession]) != sess.TokenHash {
				t.Fatal("callback did not issue created session cookie")
			}
			if w := b.me(); w.Code != http.StatusUnauthorized {
				t.Fatalf("revoked cookie authenticated: %d", w.Code)
			}
		})
	}
}

type beforeIdentityStore struct {
	Store
	before func()
}

func (s beforeIdentityStore) UserByIdentity(ctx context.Context, issuer, sub string) (User, error) {
	s.before()
	return s.Store.UserByIdentity(ctx, issuer, sub)
}

func TestGoogleStartBeforeIdentityResolution(t *testing.T) {
	for _, action := range []string{"password", "disable-reenable", "unrelated"} {
		t.Run(action, func(t *testing.T) {
			e := newEnv(t)
			ctx := context.Background()
			u := User{ID: "u", Email: "u@x.test", EmailVerified: true}
			if err := e.store.CreateUserWithIdentity(ctx, u, GoogleIssuer, "sub"); err != nil {
				t.Fatal(err)
			}
			if err := e.store.CreateUser(ctx, User{ID: "other", Email: "other@x.test"}); err != nil {
				t.Fatal(err)
			}
			e.deps.Store = beforeIdentityStore{Store: e.store, before: func() {
				var err error
				switch action {
				case "password":
					err = e.store.ChangePassword(ctx, u.ID, "new")
				case "disable-reenable":
					err = e.store.SetDisabled(ctx, u.ID, true)
					if err == nil {
						err = e.store.SetDisabled(ctx, u.ID, false)
					}
				case "unrelated":
					err = e.store.ChangePassword(ctx, "other", "new")
				}
				if err != nil {
					t.Fatal(err)
				}
			}}
			e.svc = e.build()
			b := e.browser()
			w := b.googleLogin("sub", u.Email, nil)
			if action == "unrelated" {
				if isFailRedirect(w) || b.me().Code != http.StatusOK {
					t.Fatal("unrelated change blocked login")
				}
			} else if !isFailRedirect(w) || b.me().Code != http.StatusUnauthorized {
				t.Fatal("stale login authenticated")
			}
		})
	}
}

type legacyOIDCStore struct{ Store }

func (s legacyOIDCStore) ConsumeOIDCState(ctx context.Context, hash string, now time.Time) (OIDCState, error) {
	st, err := s.Store.ConsumeOIDCState(ctx, hash, now)
	st.SecurityEpoch = 0
	return st, err
}
func TestLegacyGoogleCallbackCannotAdmitAccount(t *testing.T) {
	e, b := invitedGoogle(t)
	e.deps.Store = legacyOIDCStore{Store: e.store}
	e.svc = e.build()
	if w := b.googleLogin("legacy-sub", "ann@example.test", nil); !isFailRedirect(w) {
		t.Fatal("legacy login succeeded")
	}
	if _, err := e.store.UserByIdentity(context.Background(), GoogleIssuer, "legacy-sub"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("identity persisted: %v", err)
	}
	if _, err := e.store.UserByEmail(context.Background(), "ann@example.test"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("account persisted: %v", err)
	}
	if err := e.store.RevokeInvitation(context.Background(), "inv1"); err != nil {
		t.Fatal(err)
	}
	e.deps.Store = e.store
	e.svc = e.build()
	if w := e.browser().googleLogin("legacy-sub", "ann@example.test", nil); !isFailRedirect(w) {
		t.Fatal("withdrawn invitation bypassed")
	}
}

type concurrentAdmissionStore struct {
	Store
	arrived chan struct{}
	release chan struct{}
}

func (s concurrentAdmissionStore) AdmitGoogleUser(ctx context.Context, u User, issuer, subject string, sess Session, epoch int64, previous string, now func() time.Time) error {
	s.arrived <- struct{}{}
	<-s.release
	return s.Store.AdmitGoogleUser(ctx, u, issuer, subject, sess, epoch, previous, now)
}
func TestConcurrentGoogleCallbacksNewIdentity(t *testing.T) {
	for _, same := range []bool{true, false} {
		t.Run(fmt.Sprintf("same-subject-%v", same), func(t *testing.T) {
			e, _ := invitedGoogle(t)
			gate := concurrentAdmissionStore{Store: e.store, arrived: make(chan struct{}, 2), release: make(chan struct{})}
			e.deps.Store = gate
			e.svc = e.build()
			browsers := []*browser{e.browser(), e.browser()}
			flows := make([]flow, 2)
			for i, b := range browsers {
				flows[i], _ = b.startGoogle()
				if flows[i].state == "" {
					t.Fatal("start failed")
				}
				sub := "sub"
				if !same && i == 1 {
					sub = "other-sub"
				}
				e.oidc.tokens["code-"+flows[i].state] = e.mint(e.key, jose.RS256, e.baseClaims(sub, "ann@example.test", flows[i].nonce))
			}
			done := make(chan *httptest.ResponseRecorder, 2)
			for i, b := range browsers {
				go func(i int, b *browser) { done <- b.callback(flows[i].state, "code-"+flows[i].state) }(i, b)
			}
			for range 2 {
				select {
				case <-gate.arrived:
				case <-time.After(5 * time.Second):
					close(gate.release)
					t.Fatal("callbacks did not reach admission")
				}
			}
			close(gate.release)
			success := 0
			for range 2 {
				w := <-done
				if !isFailRedirect(w) {
					success++
				}
			}
			want := 1
			if same {
				want = 2
			}
			if success != want {
				t.Fatalf("successful callbacks=%d want=%d", success, want)
			}
			u, err := e.store.UserByEmail(context.Background(), "ann@example.test")
			if err != nil {
				t.Fatal(err)
			}
			if same {
				v, err := e.store.UserByIdentity(context.Background(), GoogleIssuer, "sub")
				if err != nil || v.ID != u.ID {
					t.Fatalf("identity: %+v %v", v, err)
				}
			} else {
				a, ea := e.store.UserByIdentity(context.Background(), GoogleIssuer, "sub")
				b, eb := e.store.UserByIdentity(context.Background(), GoogleIssuer, "other-sub")
				if !((ea == nil && errors.Is(eb, ErrNotFound) && a.ID == u.ID) || (eb == nil && errors.Is(ea, ErrNotFound) && b.ID == u.ID)) {
					t.Fatalf("identity collision: %v %v", ea, eb)
				}
			}
		})
	}
}
