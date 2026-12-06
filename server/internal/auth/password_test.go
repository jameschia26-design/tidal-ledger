package auth

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"
)

func pwEnv(t *testing.T) (*env, *browser, User) {
	e := newEnv(t)
	u := e.addUser("ann@example.test", true, pw)
	return e, e.browser(), u
}

func TestPasswordAloneNoSession(t *testing.T) {
	e, b, u := pwEnv(t)
	w := b.login("Ann@Example.test", pw)
	if w.Code != 202 || b.hasSession() || e.store.LiveSessions(u.ID) != 0 {
		t.Fatalf("%d %s", w.Code, body(w))
	}
	if strings.Contains(body(w), e.mail.last()) {
		t.Fatal("code in response")
	}
	c := b.last[cookieChallenge]
	if !c.Secure || !c.HttpOnly || c.Path != "/" || c.Domain != "" || c.MaxAge > 600 {
		t.Fatalf("%+v", c)
	}
	if b.me().Code != 401 {
		t.Fatal("me worked without session")
	}
}

func TestPasswordCodeSuccessAndCookie(t *testing.T) {
	e, b, u := pwEnv(t)
	b.login("ann@example.test", pw)
	code := e.mail.last()
	if len(code) != 6 || strings.Trim(code, "0123456789") != "" {
		t.Fatal(code)
	}
	if w := b.verify(code); w.Code != 200 {
		t.Fatal(body(w))
	}
	c := b.last[cookieSession]
	if c.Name != "__Host-sage_session" || !c.Secure || !c.HttpOnly || c.Path != "/" || c.Domain != "" || c.SameSite != http.SameSiteLaxMode || c.MaxAge != int(SessionTTL/time.Second) {
		t.Fatalf("%+v", c)
	}
	if len(c.Value) < 43 { // 256 bits base64url
		t.Fatal("token too short")
	}
	if e.store.LiveSessions(u.ID) != 1 || b.me().Code != 200 {
		t.Fatal("no session")
	}
	// token stored only as hash
	if strings.Contains(e.store.Dump(), c.Value) {
		t.Fatal("raw session token persisted")
	}
	// replay of the same code
	if w := b.verify(code); w.Code == 200 {
		t.Fatal("replay")
	}
	if len(e.store.Challenges()) != 0 {
		t.Fatal("challenge left")
	}
}

func TestPasswordRejections(t *testing.T) {
	e, b, u := pwEnv(t)
	bad := b.login("ann@example.test", "wrong password!!")
	unknown := e.browser().login("nobody@example.test", "wrong password!!")
	if bad.Code != 401 || unknown.Code != 401 || body(bad) != body(unknown) {
		t.Fatalf("not generic: %d %q vs %d %q", bad.Code, body(bad), unknown.Code, body(unknown))
	}
	if e.mail.count() != 0 {
		t.Fatal("mail sent")
	}
	// disabled user with correct password
	e.svc.DisableUser(context.Background(), u.ID)
	dis := e.browser().login("ann@example.test", pw)
	if dis.Code != 401 || body(dis) != body(bad) || e.mail.count() != 0 {
		t.Fatal("disabled user not generic or mailed")
	}
	// unenrolled user
	e.addUser("noenroll@example.test", true, "")
	if w := e.browser().login("noenroll@example.test", pw); w.Code != 401 || e.mail.count() != 0 {
		t.Fatal("unenrolled")
	}
	// malformed
	if w := b.login("not-an-email", pw); w.Code != 400 {
		t.Fatal(w.Code)
	}
}

func TestDummyWorkForUnknownAndUnenrolled(t *testing.T) {
	e, b, _ := pwEnv(t)
	e.addUser("noenroll@example.test", true, "")
	for _, em := range []string{"ann@example.test", "nobody@example.test", "noenroll@example.test"} {
		before := e.svc.Hasher().Ops.Load()
		b.login(em, "wrong password!!")
		if d := e.svc.Hasher().Ops.Load() - before; d != 1 {
			t.Fatalf("%s: %d hash ops, want 1", em, d)
		}
	}
	// A malformed stored hash also burns work.
	u, _ := e.store.UserByEmail(nil, "ann@example.test")
	e.store.SetPasswordHash(nil, u.ID, "garbage")
	before := e.svc.Hasher().Ops.Load()
	b.login("ann@example.test", pw)
	if e.svc.Hasher().Ops.Load()-before != 1 {
		t.Fatal("no burn for malformed hash")
	}
}

func TestBoundedHashingConcurrency(t *testing.T) {
	e := newEnv(t, func(c *Config) { c.MaxHashing = 2 })
	var wg sync.WaitGroup
	for i := 0; i < 24; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			e.svc.Hasher().Verify(context.Background(), "x", e.svc.dummy)
		}()
	}
	wg.Wait()
	if m := e.svc.Hasher().MaxInFlight.Load(); m > 2 || m < 1 {
		t.Fatal(m)
	}
}

func TestWrongBrowserCannotUseCode(t *testing.T) {
	e, b, _ := pwEnv(t)
	b.login("ann@example.test", pw)
	code := e.mail.last()
	attacker := e.browser()
	if w := attacker.verify(code); w.Code == 200 || attacker.hasSession() {
		t.Fatal("code alone logged in")
	}
	// attacker who knows challenge id but not the secret
	id, _, _ := strings.Cut(b.cookies[cookieChallenge], ".")
	attacker.cookies[cookieChallenge] = id + ".guess"
	if w := attacker.verify(code); w.Code == 200 {
		t.Fatal("wrong secret accepted")
	}
	// Failed attempts were persisted: they count, victim still has attempts left.
	if w := b.verify(code); w.Code != 200 {
		t.Fatalf("victim blocked early: %d", w.Code)
	}
}

func TestCodeExpiryAttemptsAndReplacement(t *testing.T) {
	t.Run("expired", func(t *testing.T) {
		e, b, _ := pwEnv(t)
		b.login("ann@example.test", pw)
		e.clock.Add(ChallengeTTL)
		if w := b.verify(e.mail.last()); w.Code != 401 {
			t.Fatal(w.Code)
		}
	})
	t.Run("just before expiry", func(t *testing.T) {
		e, b, _ := pwEnv(t)
		b.login("ann@example.test", pw)
		e.clock.Add(ChallengeTTL - time.Second)
		if w := b.verify(e.mail.last()); w.Code != 200 {
			t.Fatal(w.Code)
		}
	})
	t.Run("exhausted after five wrong", func(t *testing.T) {
		e, b, _ := pwEnv(t)
		b.login("ann@example.test", pw)
		good := e.mail.last()
		wrong := "000000"
		if good == wrong {
			wrong = "000001"
		}
		for i := 0; i < MaxAttempts; i++ {
			if w := b.verify(wrong); w.Code != 401 {
				t.Fatalf("attempt %d: %d", i, w.Code)
			}
		}
		if w := b.verify(good); w.Code == 200 {
			t.Fatal("correct code accepted after exhaustion")
		}
	})
	t.Run("fifth attempt may be correct", func(t *testing.T) {
		e, b, _ := pwEnv(t)
		b.login("ann@example.test", pw)
		good := e.mail.last()
		wrong := "000000"
		if good == wrong {
			wrong = "000001"
		}
		for i := 0; i < MaxAttempts-1; i++ {
			b.verify(wrong)
		}
		if w := b.verify(good); w.Code != 200 {
			t.Fatal(w.Code)
		}
	})
	t.Run("reissue replaces older", func(t *testing.T) {
		e, b, u := pwEnv(t)
		b.login("ann@example.test", pw)
		old := e.mail.last()
		oldCookie := b.cookies[cookieChallenge]
		e.clock.Add(61 * time.Second)
		b.login("ann@example.test", pw)
		if n := len(e.store.Challenges()); n != 1 {
			t.Fatalf("%d active challenges", n)
		}
		b2 := e.browser()
		b2.cookies[cookieChallenge] = oldCookie
		if w := b2.verify(old); w.Code == 200 {
			t.Fatal("replaced challenge accepted")
		}
		if e.store.LiveSessions(u.ID) != 0 {
			t.Fatal("session")
		}
		if w := b.verify(e.mail.last()); w.Code != 200 {
			t.Fatal(w.Code)
		}
	})
	t.Run("success invalidates other pending", func(t *testing.T) {
		e, b, _ := pwEnv(t)
		b.login("ann@example.test", pw)
		b.verify(e.mail.last())
		if len(e.store.Challenges()) != 0 {
			t.Fatal("pending challenge survived")
		}
	})
	t.Run("wrong purpose", func(t *testing.T) {
		e, b, _ := pwEnv(t)
		b.login("ann@example.test", pw)
		ch := e.store.Challenges()[0]
		e.store.mu.Lock()
		ch.Purpose = "password-reset"
		e.store.chal[ch.ID] = ch
		e.store.mu.Unlock()
		if w := b.verify(e.mail.last()); w.Code == 200 {
			t.Fatal("wrong purpose accepted")
		}
	})
	t.Run("malformed code", func(t *testing.T) {
		_, b, _ := pwEnv(t)
		b.login("ann@example.test", pw)
		for _, c := range []string{"12345", "1234567", "12345a", "", "１２３４５６"} {
			if w := b.verify(c); w.Code != 400 {
				t.Fatalf("%q %d", c, w.Code)
			}
		}
	})
	t.Run("user disabled between password and code", func(t *testing.T) {
		e, b, u := pwEnv(t)
		b.login("ann@example.test", pw)
		e.store.SetDisabled(nil, u.ID, true)
		if w := b.verify(e.mail.last()); w.Code == 200 {
			t.Fatal("disabled user signed in")
		}
	})
}

func TestCodeRace(t *testing.T) {
	e := newEnv(t, func(c *Config) { c.VerifyAcct.Max, c.VerifyIP.Max = 1000, 1000 })
	u := e.addUser("ann@example.test", true, pw)
	b := e.browser()
	b.login("ann@example.test", pw)
	code := e.mail.last()
	var wg sync.WaitGroup
	var mu sync.Mutex
	ok := 0
	for i := 0; i < 16; i++ {
		c := b.clone()
		wg.Add(1)
		go func() {
			defer wg.Done()
			if w := c.verify(code); w.Code == 200 {
				mu.Lock()
				ok++
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	if ok != 1 || e.store.LiveSessions(u.ID) != 1 {
		t.Fatalf("ok=%d sessions=%d", ok, e.store.LiveSessions(u.ID))
	}
}

func TestNoRawCodeOrPasswordPersistedOrLogged(t *testing.T) {
	e, b, _ := pwEnv(t)
	b.login("ann@example.test", pw)
	code := e.mail.last()
	b.verify("999999")
	dump := e.store.Dump()
	for _, s := range []string{pw, "$argon2id$v=19$m=64,t=1,p=1$" + code} {
		if strings.Contains(dump, s) || strings.Contains(e.logs.String(), s) {
			t.Fatal("secret leaked")
		}
	}
	ch := e.store.Challenges()[0]
	if ch.CodeHash == code || !strings.HasPrefix(ch.CodeHash, "$argon2id$") {
		t.Fatal("code not slow-hashed")
	}
	if strings.Contains(e.logs.String(), code) {
		t.Fatal("code logged")
	}
	// salted: the same code hashes differently
	h1, _ := e.svc.Hasher().Hash(context.Background(), code)
	h2, _ := e.svc.Hasher().Hash(context.Background(), code)
	if h1 == h2 {
		t.Fatal("unsalted")
	}
}

func TestDeliveryFailure(t *testing.T) {
	e, b, u := pwEnv(t)
	e.mail.err = errors.New("smtp down")
	w := b.login("ann@example.test", pw)
	if w.Code != 503 || b.cookies[cookieChallenge] != "" || len(e.store.Challenges()) != 0 || e.store.LiveSessions(u.ID) != 0 {
		t.Fatalf("%d challenges=%d", w.Code, len(e.store.Challenges()))
	}
	// retry is explicit: cooldown stays spent, so an immediate retry is throttled; after it, works.
	e.mail.err = nil
	if w := b.login("ann@example.test", pw); w.Code != 429 || w.Header().Get("Retry-After") == "" {
		t.Fatalf("%d", w.Code)
	}
	e.clock.Add(61 * time.Second)
	if w := b.login("ann@example.test", pw); w.Code != 202 {
		t.Fatalf("%d", w.Code)
	}
}

func TestPasswordLoginCannotBeEnabledWithoutMailerOrFlag(t *testing.T) {
	e := newEnv(t, func(c *Config) { c.PasswordLogin = false })
	e.addUser("ann@example.test", true, pw)
	if w := e.browser().login("ann@example.test", pw); w.Code != 403 || e.mail.count() != 0 {
		t.Fatal(w.Code)
	}
	// Flag on but no mailer: still off.
	e2 := newEnv(t)
	e2.deps.Mailer = nil
	e2.svc = e2.build()
	if w := e2.browser().login("ann@example.test", pw); w.Code != 403 {
		t.Fatal(w.Code)
	}
	// Flag on, mailer present, but nobody enrolled: nobody can sign in. No default account exists.
	e3 := newEnv(t)
	if w := e3.browser().login("admin@example.test", "admin"); w.Code != 401 {
		t.Fatal(w.Code)
	}
	if len(e3.store.users) != 0 {
		t.Fatal("service seeded accounts")
	}
	// LoadConfig: password login is opt-in via env only.
	cfg, err := LoadConfig(func(k string) string {
		return map[string]string{"SAGE_ORIGIN": origin, "SAGE_CSRF_KEY": "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc="}[k]
	})
	if err != nil || cfg.PasswordLogin {
		t.Fatal(err, cfg.PasswordLogin)
	}
}

func TestStorageRandomFailuresClosed(t *testing.T) {
	for _, op := range []string{"RateHit", "UserByEmail", "PutPasswordChallenge"} {
		t.Run("login/"+op, func(t *testing.T) {
			e, b, u := pwEnv(t)
			e.store.FailOn = func(o string) error {
				if o == op {
					return errors.New("boom")
				}
				return nil
			}
			if w := b.login("ann@example.test", pw); w.Code != 503 || e.mail.count() != 0 || e.store.LiveSessions(u.ID) != 0 {
				t.Fatal(w.Code)
			}
		})
	}
	for _, op := range []string{"RateHit", "BeginChallengeAttempt", "ConsumeChallenge", "UserByID"} {
		t.Run("verify/"+op, func(t *testing.T) {
			e, b, u := pwEnv(t)
			b.login("ann@example.test", pw)
			code := e.mail.last()
			e.store.FailOn = func(o string) error {
				if o == op {
					return errors.New("boom")
				}
				return nil
			}
			if w := b.verify(code); w.Code != 503 || b.hasSession() || e.store.LiveSessions(u.ID) != 0 {
				t.Fatalf("%d", w.Code)
			}
		})
	}
	t.Run("random on login", func(t *testing.T) {
		e, b, _ := pwEnv(t)
		b.csrf()
		e.rnd.fail = true
		if w := b.login("ann@example.test", pw); w.Code != 503 || e.mail.count() != 0 {
			t.Fatal(w.Code)
		}
	})
	t.Run("random on verify", func(t *testing.T) {
		e, b, u := pwEnv(t)
		b.login("ann@example.test", pw)
		code := e.mail.last()
		e.rnd.fail = true
		if w := b.verify(code); w.Code != 503 || e.store.LiveSessions(u.ID) != 0 {
			t.Fatal(w.Code)
		}
	})
}

func TestCodeIsUnbiasedFormat(t *testing.T) {
	e := newEnv(t)
	seen := map[byte]int{}
	for i := 0; i < 2000; i++ {
		c, err := e.svc.code()
		if err != nil || len(c) != 6 {
			t.Fatal(c, err)
		}
		seen[c[0]]++
	}
	if len(seen) != 10 {
		t.Fatal("digits missing", seen)
	}
}

type passwordChallengeInterleaveStore struct {
	Store
	before func()
	after  func()
}

func (s passwordChallengeInterleaveStore) PutPasswordChallenge(ctx context.Context, c Challenge, hash string, generation int64) error {
	if s.before != nil {
		s.before()
	}
	err := s.Store.PutPasswordChallenge(ctx, c, hash, generation)
	if err == nil && s.after != nil {
		s.after()
	}
	return err
}

func TestPasswordLoginDisableReenableInterleavings(t *testing.T) {
	for _, order := range []string{"before-issue", "after-issue", "normal"} {
		t.Run(order, func(t *testing.T) {
			e, b, u := pwEnv(t)
			cycle := func() {
				if err := e.store.SetDisabled(context.Background(), u.ID, true); err != nil {
					t.Fatal(err)
				}
				if err := e.store.SetDisabled(context.Background(), u.ID, false); err != nil {
					t.Fatal(err)
				}
			}
			wrapper := passwordChallengeInterleaveStore{Store: e.store}
			if order == "before-issue" {
				wrapper.before = cycle
			}
			if order == "after-issue" {
				wrapper.after = cycle
			}
			e.deps.Store = wrapper
			e.svc = e.build()
			w := b.login(u.Email, pw)
			if order == "before-issue" {
				if w.Code == 202 || e.mail.count() != 0 || len(e.store.Challenges()) != 0 || b.hasSession() {
					t.Fatal("stale verification issued challenge")
				}
				return
			}
			if w.Code != 202 {
				t.Fatalf("login: %d %s", w.Code, body(w))
			}
			if order == "after-issue" {
				if len(e.store.Challenges()) != 0 || b.verify(e.mail.last()).Code == 200 || b.hasSession() {
					t.Fatal("revoked challenge authenticated")
				}
			} else if b.verify(e.mail.last()).Code != 200 || b.me().Code != 200 {
				t.Fatal("fresh challenge failed")
			}
		})
	}
}
