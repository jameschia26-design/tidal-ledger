package auth

import (
	"errors"
	"net"
	"strconv"
	"sync"
	"testing"
	"time"
)

func TestLoginAccountLimitAndBoundary(t *testing.T) {
	e := newEnv(t, func(c *Config) { c.LoginIP.Max = 1000 })
	e.addUser("ann@example.test", true, pw)
	b := e.browser()
	for i := 1; i <= 10; i++ {
		if w := b.login("ann@example.test", "wrong password!!"); w.Code != 401 {
			t.Fatalf("attempt %d: %d", i, w.Code)
		}
	}
	w := b.login("ann@example.test", pw) // correct password but throttled
	if w.Code != 429 || e.mail.count() != 0 {
		t.Fatal(w.Code)
	}
	ra, err := strconv.Atoi(w.Header().Get("Retry-After"))
	if err != nil || ra < 1 || ra > 900 {
		t.Fatalf("Retry-After %q", w.Header().Get("Retry-After"))
	}
	if body(w) != `{"error":"rate_limited"}`+"\n" {
		t.Fatal(body(w))
	}
	e.clock.Add(15*time.Minute - time.Second)
	if b.login("ann@example.test", pw).Code != 429 {
		t.Fatal("window ended early")
	}
	e.clock.Add(time.Second)
	if w := b.login("ann@example.test", pw); w.Code != 202 {
		t.Fatalf("window did not reset: %d", w.Code)
	}
}

func TestUnknownAccountCountsAndIsIndistinguishable(t *testing.T) {
	e := newEnv(t, func(c *Config) { c.LoginIP.Max = 1000 })
	e.addUser("ann@example.test", true, pw)
	var codes [2][]int
	for i, em := range []string{"ann@example.test", "ghost@example.test"} {
		b := e.browser()
		for n := 0; n < 12; n++ {
			codes[i] = append(codes[i], b.login(em, "wrong password!!").Code)
		}
	}
	for i := range codes[0] {
		if codes[0][i] != codes[1][i] {
			t.Fatalf("attempt %d differs: %d vs %d", i, codes[0][i], codes[1][i])
		}
	}
	if codes[1][10] != 429 {
		t.Fatal("unknown account not throttled")
	}
}

func TestLoginIPLimitAndSpoofedForwardedHeaders(t *testing.T) {
	e := newEnv(t, func(c *Config) { c.LoginAcct.Max = 1000; c.LoginIP = Limit{5, time.Hour} })
	b := e.browser()
	for i := 0; i < 5; i++ {
		// each request claims a different forwarded address from an untrusted peer
		b.xff = "203.0.113." + strconv.Itoa(i+1)
		if w := b.login("u"+strconv.Itoa(i)+"@example.test", "wrong password!!"); w.Code != 401 {
			t.Fatal(w.Code)
		}
	}
	b.xff = "203.0.113.200"
	if w := b.login("fresh@example.test", "x"); w.Code != 429 {
		t.Fatalf("XFF spoof bypassed IP limit: %d", w.Code)
	}
	// another real peer is unaffected
	b2 := e.browser()
	b2.ip = "192.0.2.99"
	if w := b2.login("fresh@example.test", "x"); w.Code != 401 {
		t.Fatal(w.Code)
	}
}

func TestTrustedProxyForwarding(t *testing.T) {
	_, n, _ := net.ParseCIDR("10.0.0.0/8")
	e := newEnv(t, func(c *Config) {
		c.TrustedProxies = []*net.IPNet{n}
		c.LoginAcct.Max = 1000
		c.LoginIP = Limit{2, time.Hour}
	})
	mk := func(client string) *browser {
		b := e.browser()
		b.ip = "10.1.1.1"
		b.xff = "198.51.100.77, " + client + ", 10.2.2.2" // leftmost is client-controlled spoof
		return b
	}
	for i := 0; i < 2; i++ {
		if w := mk("203.0.113.5").login("a@example.test", "x"); w.Code != 401 {
			t.Fatal(w.Code)
		}
	}
	if w := mk("203.0.113.5").login("a@example.test", "x"); w.Code != 429 {
		t.Fatal("same real client not limited", w.Code)
	}
	if w := mk("203.0.113.6").login("a@example.test", "x"); w.Code != 401 {
		t.Fatal("different client wrongly limited", w.Code)
	}
	bad := e.browser()
	bad.ip, bad.xff = "10.1.1.1", "not-an-ip"
	if w := bad.login("a@example.test", "x"); w.Code != 400 {
		t.Fatal("malformed XFF accepted", w.Code)
	}
}

func TestCodeIssuanceLimits(t *testing.T) {
	e := newEnv(t)
	e.addUser("ann@example.test", true, pw)
	b := e.browser()
	if b.login("ann@example.test", pw).Code != 202 {
		t.Fatal()
	}
	// 60 s cooldown
	if w := b.login("ann@example.test", pw); w.Code != 429 {
		t.Fatal(w.Code)
	}
	e.clock.Add(59 * time.Second)
	if b.login("ann@example.test", pw).Code != 429 {
		t.Fatal("cooldown ended early")
	}
	// five codes per hour: bump through them, every 61 s
	for i := 0; i < 4; i++ {
		e.clock.Add(61 * time.Second)
		if w := b.login("ann@example.test", pw); w.Code != 202 {
			t.Fatalf("issue %d: %d", i+2, w.Code)
		}
	}
	if e.mail.count() != 5 {
		t.Fatal(e.mail.count())
	}
	e.clock.Add(61 * time.Second)
	if w := b.login("ann@example.test", pw); w.Code != 429 || e.mail.count() != 5 {
		t.Fatalf("sixth code in an hour: %d", w.Code)
	}
	if len(e.store.Challenges()) != 1 {
		t.Fatal("more than one active challenge")
	}
}

func TestIssuanceGlobalAndIPLimits(t *testing.T) {
	e := newEnv(t, func(c *Config) {
		c.LoginAcct.Max, c.LoginIP.Max = 1000, 1000
		c.CodeCool.Max, c.CodeAcct.Max = 1000, 1000
		c.CodeIP = Limit{2, time.Hour}
		c.CodeGlobal = Limit{3, time.Hour}
	})
	for i := 0; i < 6; i++ {
		e.addUser("u"+strconv.Itoa(i)+"@example.test", true, pw)
	}
	b := e.browser()
	got := []int{}
	for i := 0; i < 3; i++ {
		got = append(got, b.login("u"+strconv.Itoa(i)+"@example.test", pw).Code)
	}
	if got[0] != 202 || got[1] != 202 || got[2] != 429 {
		t.Fatalf("per-IP issuance: %v", got)
	}
	b2 := e.browser()
	b2.ip = "192.0.2.50"
	b3 := e.browser()
	b3.ip = "192.0.2.51"
	if b2.login("u3@example.test", pw).Code != 202 || b3.login("u4@example.test", pw).Code != 429 {
		t.Fatal("global issuance cap")
	}
}

func TestVerifyLimitsPerChallengeAccountAndIP(t *testing.T) {
	e := newEnv(t, func(c *Config) { c.VerifyAcct = Limit{3, time.Minute}; c.VerifyIP = Limit{100, time.Hour} })
	e.addUser("ann@example.test", true, pw)
	b := e.browser()
	b.login("ann@example.test", pw)
	good := e.mail.last()
	wrong := "000000"
	if good == wrong {
		wrong = "000001"
	}
	for i := 0; i < 3; i++ {
		b.verify(wrong)
	}
	w := b.verify(good)
	if w.Code != 429 || w.Header().Get("Retry-After") == "" || b.hasSession() {
		t.Fatalf("%d", w.Code)
	}
	e2 := newEnv(t, func(c *Config) { c.VerifyIP = Limit{2, time.Hour} })
	e2.addUser("ann@example.test", true, pw)
	c := e2.browser()
	c.login("ann@example.test", pw)
	c.verify("000000")
	c.verify("000000")
	if w := c.verify(e2.mail.last()); w.Code != 429 {
		t.Fatal(w.Code)
	}
}

func TestOIDCStartLimit(t *testing.T) {
	e := newEnv(t, func(c *Config) { c.OIDCStartIP = Limit{3, time.Hour} })
	b := e.browser()
	for i := 0; i < 3; i++ {
		if w := b.get("/api/v1/auth/google/start"); w.Code != 302 {
			t.Fatal(w.Code)
		}
	}
	if w := b.get("/api/v1/auth/google/start"); w.Code != 429 || w.Header().Get("Retry-After") == "" {
		t.Fatal(w.Code)
	}
	e.clock.Add(time.Hour)
	if w := b.get("/api/v1/auth/google/start"); w.Code != 302 {
		t.Fatal(w.Code)
	}
}

func TestInviteLimit(t *testing.T) {
	e := newEnv(t, func(c *Config) { c.InviteIP = Limit{2, time.Hour}; c.CodeCool.Max = 100 })
	a := e.addUser("admin@example.test", true, pw)
	e.member(a, "t1", RoleAdmin)
	b := e.browser()
	b.signIn(a.Email)
	var codes []int
	for i := 0; i < 3; i++ {
		codes = append(codes, b.post(invitePath("t1"), map[string]string{"email": "x" + strconv.Itoa(i) + "@example.test", "role": RoleMember}).Code)
	}
	if codes[0] != 201 || codes[1] != 201 || codes[2] != 429 {
		t.Fatal(codes)
	}
}

func TestLimitsSharedAcrossInstancesAndRestart(t *testing.T) {
	e := newEnv(t, func(c *Config) { c.LoginIP.Max = 1000; c.LoginAcct = Limit{4, time.Hour} })
	e.addUser("ann@example.test", true, pw)
	b := e.browser()
	for i := 0; i < 2; i++ {
		b.login("ann@example.test", "wrong password!!")
	}
	// "restart": a new Service on the same store
	e.svc = e.build()
	for i := 0; i < 2; i++ {
		b.login("ann@example.test", "wrong password!!")
	}
	// "second instance" sharing the store; the token binding key is shared too
	e.svc = e.build()
	if w := b.login("ann@example.test", pw); w.Code != 429 {
		t.Fatalf("limit lost across instances: %d", w.Code)
	}
}

func TestLimiterConcurrentExactness(t *testing.T) {
	e := newEnv(t, func(c *Config) { c.LoginIP.Max = 1000; c.LoginAcct = Limit{10, time.Hour} })
	b := e.browser()
	b.csrf()
	var wg sync.WaitGroup
	var mu sync.Mutex
	throttled, passed := 0, 0
	for i := 0; i < 40; i++ {
		c := b.clone()
		wg.Add(1)
		go func() {
			defer wg.Done()
			w := c.login("ghost@example.test", "wrong password!!")
			mu.Lock()
			defer mu.Unlock()
			if w.Code == 429 {
				throttled++
			} else if w.Code == 401 {
				passed++
			}
		}()
	}
	wg.Wait()
	if passed != 10 || throttled != 30 {
		t.Fatalf("passed=%d throttled=%d", passed, throttled)
	}
}

func TestLimiterAndBackendFailuresFailClosed(t *testing.T) {
	e := newEnv(t)
	e.addUser("ann@example.test", true, pw)
	e.store.FailOn = func(op string) error {
		if op == "RateHit" {
			return errors.New("limiter down")
		}
		return nil
	}
	b := e.browser()
	b.cookies[cookieChallenge] = "id.secret"
	for name, w := range map[string]int{
		"login":  b.login("ann@example.test", pw).Code,
		"verify": b.verify("123456").Code,
		"oidc":   b.get("/api/v1/auth/google/start").Code,
	} {
		if w != 503 {
			t.Fatal(name, w)
		}
	}
	if e.mail.count() != 0 || e.store.SessionCount() != 0 {
		t.Fatal("work done with limiter down")
	}
}

func TestSecretsNotInLogsOrAudit(t *testing.T) {
	e := newEnv(t)
	e.addUser("ann@example.test", true, pw)
	b := e.browser()
	b.signIn("ann@example.test")
	e.store.FailOn = func(string) error { return errors.New("db secret-detail") }
	b.me()
	b.login("ann@example.test", pw)
	for _, s := range []string{pw, b.cookies[cookieSession], "secret-detail"} {
		if s != "" && contains(e.logs.String(), s) {
			t.Fatalf("log leaked %q", s)
		}
	}
}

func contains(h, n string) bool { return len(n) > 0 && (len(h) >= len(n)) && (indexOf(h, n) >= 0) }
func indexOf(h, n string) int {
	for i := 0; i+len(n) <= len(h); i++ {
		if h[i:i+len(n)] == n {
			return i
		}
	}
	return -1
}
