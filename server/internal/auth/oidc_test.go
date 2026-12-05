package auth

import (
	"errors"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/go-jose/go-jose/v4"
)

func invitedGoogle(t *testing.T) (*env, *browser) {
	e := newEnv(t)
	e.invite("inv1", "t1", "ann@example.test", RoleMember)
	return e, e.browser()
}

func TestOIDCHappyPath(t *testing.T) {
	e, b := invitedGoogle(t)
	f, w := b.startGoogle()
	if f.state == "" {
		t.Fatal(w.Code)
	}
	c := b.last[cookieOIDC]
	if !c.Secure || !c.HttpOnly || c.SameSite != http.SameSiteLaxMode || c.Domain != "" || c.Path != "/" || c.MaxAge > 600 {
		t.Fatalf("binding cookie attrs %+v", c)
	}
	e.oidc.tokens["c"] = e.mint(e.key, jose.RS256, e.baseClaims("sub1", "Ann@Example.test", f.nonce))
	w = b.callback(f.state, "c")
	if w.Code != 302 || w.Header().Get("Location") != origin+"/" {
		t.Fatalf("%d %s", w.Code, w.Header().Get("Location"))
	}
	if !b.hasSession() || b.cookies[cookieOIDC] != "" {
		t.Fatal("session missing or binding not cleared")
	}
	// Identity alone grants nothing: no membership until explicit acceptance.
	if w := b.me(); w.Code != 200 || strings.Contains(body(w), "t1") {
		t.Fatal(body(w))
	}
	if u, err := e.store.UserByIdentity(nil, GoogleIssuer, "sub1"); err != nil || u.Email != "ann@example.test" {
		t.Fatal(err, u)
	}
}

func TestOIDCStartSetsFreshValues(t *testing.T) {
	_, b := invitedGoogle(t)
	f1, _ := b.startGoogle()
	f2, _ := b.startGoogle()
	if f1.state == f2.state || f1.nonce == f2.nonce || f1.challenge == f2.challenge || f1.state == f1.nonce {
		t.Fatal("values not fresh")
	}
}

func TestOIDCRejections(t *testing.T) {
	cases := map[string]func(c map[string]any){
		"wrong nonce":      func(c map[string]any) { c["nonce"] = "other" },
		"missing nonce":    func(c map[string]any) { delete(c, "nonce") },
		"wrong issuer":     func(c map[string]any) { c["iss"] = "https://evil.example" },
		"wrong audience":   func(c map[string]any) { c["aud"] = "someone-else" },
		"wrong azp":        func(c map[string]any) { c["aud"] = []string{clientID, "x"}; c["azp"] = "x" },
		"multi aud no azp": func(c map[string]any) { c["aud"] = []string{clientID, "x"} },
		"expired":          func(c map[string]any) { c["exp"] = time.Date(2026, 1, 2, 3, 0, 0, 0, time.UTC).Unix() },
		"iat future":       func(c map[string]any) { c["iat"] = time.Date(2026, 1, 2, 5, 0, 0, 0, time.UTC).Unix() },
		"no subject":       func(c map[string]any) { c["sub"] = "" },
		"unverified email": func(c map[string]any) { c["email_verified"] = false },
		"missing verified": func(c map[string]any) { delete(c, "email_verified") },
		"bad email":        func(c map[string]any) { c["email"] = "not-an-email" },
		"uninvited email":  func(c map[string]any) { c["email"] = "stranger@example.test" },
	}
	for name, mod := range cases {
		t.Run(name, func(t *testing.T) {
			e, b := invitedGoogle(t)
			w := b.googleLogin("sub1", "ann@example.test", mod)
			if !isFailRedirect(w) || b.hasSession() || e.store.SessionCount() != 0 {
				t.Fatalf("accepted: %d %s", w.Code, w.Header().Get("Location"))
			}
		})
	}
}

func TestOIDCBadTokenSignatures(t *testing.T) {
	for name, mk := range map[string]func(e *env, c map[string]any) string{
		"wrong key": func(e *env, c map[string]any) string { return e.mint(otherKey, jose.RS256, c) },
		"wrong alg": func(e *env, c map[string]any) string { return e.mint(e.key, jose.PS256, c) },
		"garbage":   func(e *env, c map[string]any) string { return "a.b.c" },
		"tampered": func(e *env, c map[string]any) string {
			p := strings.Split(e.mint(e.key, jose.RS256, c), ".")
			p[1] = p[1][:len(p[1])-2] + "AA"
			return strings.Join(p, ".")
		},
	} {
		t.Run(name, func(t *testing.T) {
			e, b := invitedGoogle(t)
			f, _ := b.startGoogle()
			e.oidc.tokens["c"] = mk(e, e.baseClaims("sub1", "ann@example.test", f.nonce))
			if w := b.callback(f.state, "c"); !isFailRedirect(w) || e.store.SessionCount() != 0 {
				t.Fatal("accepted")
			}
		})
	}
}

func TestOIDCStateBindingAndReplay(t *testing.T) {
	t.Run("wrong state", func(t *testing.T) {
		e, b := invitedGoogle(t)
		f, _ := b.startGoogle()
		e.oidc.tokens["c"] = e.mint(e.key, jose.RS256, e.baseClaims("sub1", "ann@example.test", f.nonce))
		if w := b.callback("nope", "c"); !isFailRedirect(w) || e.store.SessionCount() != 0 {
			t.Fatal("accepted")
		}
	})
	t.Run("missing binding cookie", func(t *testing.T) {
		e, b := invitedGoogle(t)
		f, _ := b.startGoogle()
		e.oidc.tokens["c"] = e.mint(e.key, jose.RS256, e.baseClaims("sub1", "ann@example.test", f.nonce))
		attacker := e.browser() // different browser: no binding cookie
		if w := attacker.callback(f.state, "c"); !isFailRedirect(w) || e.store.SessionCount() != 0 {
			t.Fatal("accepted")
		}
		// A bindingless attacker cannot burn the victim's state; the bound browser still completes once.
		if w := b.callback(f.state, "c"); isFailRedirect(w) || e.store.SessionCount() != 1 {
			t.Fatal("victim blocked")
		}
	})
	t.Run("wrong binding cookie", func(t *testing.T) {
		e, b := invitedGoogle(t)
		f, _ := b.startGoogle()
		e.oidc.tokens["c"] = e.mint(e.key, jose.RS256, e.baseClaims("sub1", "ann@example.test", f.nonce))
		other := e.browser()
		other.startGoogle() // has its own, different binding cookie
		if w := other.callback(f.state, "c"); !isFailRedirect(w) || e.store.SessionCount() != 0 {
			t.Fatal("accepted")
		}
	})
	t.Run("replay", func(t *testing.T) {
		e, b := invitedGoogle(t)
		f, _ := b.startGoogle()
		e.oidc.tokens["c"] = e.mint(e.key, jose.RS256, e.baseClaims("sub1", "ann@example.test", f.nonce))
		bind := b.cookies[cookieOIDC]
		if w := b.callback(f.state, "c"); w.Code != 302 || isFailRedirect(w) {
			t.Fatal("first failed")
		}
		b.cookies[cookieOIDC] = bind // attacker replays with a copied binding
		if w := b.callback(f.state, "c"); !isFailRedirect(w) {
			t.Fatal("replay accepted")
		}
		if e.store.SessionCount() != 1 {
			t.Fatal("second session created")
		}
	})
	t.Run("expired state", func(t *testing.T) {
		e, b := invitedGoogle(t)
		f, _ := b.startGoogle()
		e.oidc.tokens["c"] = e.mint(e.key, jose.RS256, e.baseClaims("sub1", "ann@example.test", f.nonce))
		e.clock.Add(StateTTL)
		if w := b.callback(f.state, "c"); !isFailRedirect(w) || e.store.SessionCount() != 0 {
			t.Fatal("accepted")
		}
	})
	t.Run("wrong pkce verifier", func(t *testing.T) {
		e, b := invitedGoogle(t)
		f, _ := b.startGoogle()
		delete(e.oidc.challenges, f.challenge) // provider will not match the verifier
		e.oidc.tokens["c"] = e.mint(e.key, jose.RS256, e.baseClaims("sub1", "ann@example.test", f.nonce))
		if w := b.callback(f.state, "c"); !isFailRedirect(w) || e.store.SessionCount() != 0 {
			t.Fatal("accepted")
		}
	})
	t.Run("provider error param", func(t *testing.T) {
		e, b := invitedGoogle(t)
		f, _ := b.startGoogle()
		if w := b.get("/api/v1/auth/google/callback?error=access_denied&state=" + f.state); !isFailRedirect(w) || e.store.SessionCount() != 0 {
			t.Fatal("accepted")
		}
	})
	t.Run("exchange error", func(t *testing.T) {
		e, b := invitedGoogle(t)
		f, _ := b.startGoogle()
		e.oidc.err = errors.New("down")
		if w := b.callback(f.state, "c"); !isFailRedirect(w) || e.store.SessionCount() != 0 {
			t.Fatal("accepted")
		}
	})
}

func TestOIDCCallbackRace(t *testing.T) {
	e, b := invitedGoogle(t)
	f, _ := b.startGoogle()
	e.oidc.tokens["c"] = e.mint(e.key, jose.RS256, e.baseClaims("sub1", "ann@example.test", f.nonce))
	var wg sync.WaitGroup
	var mu sync.Mutex
	ok := 0
	for i := 0; i < 16; i++ {
		c := b.clone()
		wg.Add(1)
		go func() {
			defer wg.Done()
			w := c.callback(f.state, "c")
			if !isFailRedirect(w) {
				mu.Lock()
				ok++
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	if ok != 1 || e.store.SessionCount() != 1 {
		t.Fatalf("successes=%d sessions=%d", ok, e.store.SessionCount())
	}
}

func TestOIDCNoOpenRedirectAndUnavailable(t *testing.T) {
	e, b := invitedGoogle(t)
	for _, n := range []string{"https://evil.example", "//evil.example", "/\\evil", "/invitations/../x", "javascript:1"} {
		if w := b.get("/api/v1/auth/google/start?next=" + n); w.Code != 400 {
			t.Fatalf("next %q accepted: %d", n, w.Code)
		}
	}
	f, w := b.startGoogle()
	if w.Code != 302 || !strings.HasPrefix(w.Header().Get("Location"), "https://accounts.invalid/") {
		t.Fatal()
	}
	e.oidc.tokens["c"] = e.mint(e.key, jose.RS256, e.baseClaims("sub1", "ann@example.test", f.nonce))
	if w := b.callback(f.state, "c"); w.Header().Get("Location") != origin+"/" {
		t.Fatal(w.Header().Get("Location"))
	}
	// Without a client configured the route is closed.
	e2 := newEnv(t, func(c *Config) { c.GoogleClientID, c.GoogleClientSecret = "", "" })
	if w := e2.browser().get("/api/v1/auth/google/start"); w.Code != 503 {
		t.Fatal(w.Code)
	}
}

func TestOIDCNextInvitationsAllowed(t *testing.T) {
	e, b := invitedGoogle(t)
	if w := b.get("/api/v1/auth/google/start?next=/invitations"); w.Code != 302 {
		t.Fatal(w.Code)
	}
	_ = e
}

func TestOIDCNoSilentLinkingOrDisabled(t *testing.T) {
	t.Run("existing password account with same email", func(t *testing.T) {
		e, b := invitedGoogle(t)
		e.addUser("ann@example.test", true, pw)
		w := b.googleLogin("evil-sub", "ann@example.test", nil)
		if !isFailRedirect(w) || e.store.SessionCount() != 0 {
			t.Fatal("linked by email")
		}
		if _, err := e.store.UserByIdentity(nil, GoogleIssuer, "evil-sub"); err == nil {
			t.Fatal("binding created")
		}
	})
	t.Run("bound subject, changed email, still same user", func(t *testing.T) {
		e, b := invitedGoogle(t)
		if w := b.googleLogin("sub1", "ann@example.test", nil); isFailRedirect(w) {
			t.Fatal("first")
		}
		b2 := e.browser()
		w := b2.googleLogin("sub1", "renamed@example.test", nil)
		if isFailRedirect(w) {
			t.Fatal("keyed on sub should still work")
		}
		u, _ := e.store.UserByIdentity(nil, GoogleIssuer, "sub1")
		if u.Email != "ann@example.test" {
			t.Fatal("email rewritten from token")
		}
	})
	t.Run("different subject same email after binding", func(t *testing.T) {
		e, b := invitedGoogle(t)
		b.googleLogin("sub1", "ann@example.test", nil)
		if w := e.browser().googleLogin("sub2", "ann@example.test", nil); !isFailRedirect(w) {
			t.Fatal("second subject attached")
		}
	})
	t.Run("disabled user", func(t *testing.T) {
		e, b := invitedGoogle(t)
		b.googleLogin("sub1", "ann@example.test", nil)
		u, _ := e.store.UserByIdentity(nil, GoogleIssuer, "sub1")
		if err := e.svc.DisableUser(nil, u.ID); err != nil {
			t.Fatal(err)
		}
		if b.me().Code != 401 {
			t.Fatal("old session survived disable")
		}
		if w := e.browser().googleLogin("sub1", "ann@example.test", nil); !isFailRedirect(w) {
			t.Fatal("disabled user signed in")
		}
	})
	t.Run("expired and revoked invitation", func(t *testing.T) {
		e, b := invitedGoogle(t)
		_ = e.store.RevokeInvitation(nil, "inv1")
		if w := b.googleLogin("sub1", "ann@example.test", nil); !isFailRedirect(w) {
			t.Fatal("revoked invite")
		}
		e.invite("inv2", "t1", "bob@example.test", RoleMember)
		e.clock.Add(InviteTTL + time.Second)
		if w := e.browser().googleLogin("sub9", "bob@example.test", nil); !isFailRedirect(w) {
			t.Fatal("expired invite")
		}
	})
}

func TestOIDCStorageAndRandomFailClosed(t *testing.T) {
	for _, op := range []string{"PutOIDCState", "ConsumeOIDCState", "UserByIdentity", "CreateUserWithIdentity", "CreateSession", "PendingInvitations", "RateHit"} {
		t.Run(op, func(t *testing.T) {
			e, b := invitedGoogle(t)
			e.store.FailOn = func(o string) error {
				if o == op {
					return errors.New("boom")
				}
				return nil
			}
			w := b.googleLogin("sub1", "ann@example.test", nil)
			if (w.Code != 503 && !isFailRedirect(w)) || b.hasSession() || e.store.SessionCount() != 0 {
				t.Fatalf("not closed: %d", w.Code)
			}
		})
	}
	t.Run("random", func(t *testing.T) {
		e, b := invitedGoogle(t)
		e.rnd.fail = true
		if w := b.get("/api/v1/auth/google/start"); w.Code != 503 {
			t.Fatal(w.Code)
		}
	})
}
