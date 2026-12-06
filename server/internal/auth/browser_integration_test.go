package auth

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/url"
	"sync"

	"github.com/go-jose/go-jose/v4"
	"golang.org/x/oauth2"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"
)

// Run explicitly: SAGE_BROWSER_DIST=/absolute/path/to/build go test ./internal/auth -run '^TestBrowserIntegration$' -v
// Fixture uses in-memory storage and mail only. Never use it as a server.
func TestBrowserIntegration(t *testing.T) {
	dist := os.Getenv("SAGE_BROWSER_DIST")
	if dist == "" {
		t.Skip("set SAGE_BROWSER_DIST to an isolated frontend build")
	}
	dist, err := filepath.Abs(dist)
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewUnstartedServer(nil)
	defer server.Close()
	fixtureOrigin := "https://" + server.Listener.Addr().String()
	e := newEnv(t, func(c *Config) { c.Origin = fixtureOrigin })
	e.addUser("browser@example.test", true, pw)
	// Production OAuth URL construction and code exchange, with a loopback-only transport.
	var transport *http.Transport
	hc := &http.Client{Timeout: 5 * time.Second, Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
		if r.URL.Scheme != "https" || r.URL.Host != server.Listener.Addr().String() {
			return nil, fmt.Errorf("non-fixture outbound request blocked")
		}
		return transport.RoundTrip(r)
	})}
	g := buildGoogleClient(e.cfg, oauth2.Endpoint{AuthURL: "https://accounts.google.com/o/oauth2/v2/auth", TokenURL: fixtureOrigin + "/__fixture/token", AuthStyle: oauth2.AuthStyleInParams}, hc, e.clock.Now)
	// Keep signature verification real, without Google's remote key endpoint.
	g.verifier = e.deps.Verifier
	e.deps.OIDC, e.deps.Verifier = g, g
	e.build()
	if err := e.store.CreateUserWithIdentity(context.Background(), User{ID: "google-user", Email: "google@example.test", EmailVerified: true}, GoogleIssuer, "google-sub"); err != nil {
		t.Fatal(err)
	}
	api := e.h
	type issued struct{ nonce, challenge, mode string }
	var mu sync.Mutex
	codes := map[string]issued{}
	mode := "ok"
	files := http.FileServer(http.Dir(dist))
	server.Config.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/__fixture/mode":
			mu.Lock()
			mode = r.URL.Query().Get("value")
			mu.Unlock()
		case r.URL.Path == "/__fixture/authorize":
			q := r.URL.Query()
			if q.Get("client_id") != clientID || q.Get("redirect_uri") != fixtureOrigin+"/api/v1/auth/google/callback" || q.Get("response_type") != "code" || q.Get("state") == "" || q.Get("nonce") == "" || q.Get("code_challenge") == "" || q.Get("code_challenge_method") != "S256" {
				http.Error(w, "invalid authorization", 400)
				return
			}
			mu.Lock()
			m := mode
			code := q.Get("state")
			codes[code] = issued{q.Get("nonce"), q.Get("code_challenge"), m}
			mu.Unlock()
			v := url.Values{"state": {q.Get("state")}, "code": {code}}
			if m == "denied" {
				v = url.Values{"state": {q.Get("state")}, "error": {"access_denied"}}
			}
			http.Redirect(w, r, fixtureOrigin+"/api/v1/auth/google/callback?"+v.Encode(), http.StatusFound)
		case r.URL.Path == "/__fixture/token":
			if r.Method != "POST" || r.ParseForm() != nil {
				http.Error(w, "invalid request", 400)
				return
			}
			mu.Lock()
			c, ok := codes[r.Form.Get("code")]
			delete(codes, r.Form.Get("code"))
			mu.Unlock()
			hash := sha256.Sum256([]byte(r.Form.Get("code_verifier")))
			if !ok || c.challenge != base64.RawURLEncoding.EncodeToString(hash[:]) || r.Form.Get("client_id") != clientID || r.Form.Get("client_secret") != "secret" || r.Form.Get("redirect_uri") != fixtureOrigin+"/api/v1/auth/google/callback" || r.Form.Get("grant_type") != "authorization_code" {
				http.Error(w, "invalid grant", 400)
				return
			}
			key := testKey
			if c.mode == "bad_signature" {
				key = otherKey
			}
			raw := e.mint(key, jose.RS256, e.baseClaims("google-sub", "google@example.test", c.nonce))
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]string{"access_token": "synthetic", "token_type": "Bearer", "id_token": raw})
		case r.URL.Path == "/__fixture/mail":
			fmt.Fprint(w, e.mail.last())
		case strings.HasPrefix(r.URL.Path, "/api/"):
			api.ServeHTTP(w, r)
		default:
			if r.URL.Path == "/login" {
				http.ServeFile(w, r, filepath.Join(dist, "index.html"))
				return
			}
			files.ServeHTTP(w, r)
		}
	})
	server.StartTLS()
	transport = server.Client().Transport.(*http.Transport).Clone()
	transport.Proxy = nil
	defer transport.CloseIdleConnections()
	cmd := exec.Command("python3", "../../../tests/browser-integration.py", server.URL)
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	// Browser is launched directly in this group, not via Playwright's detached launcher.
	pgid := -cmd.Process.Pid
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()
	var runErr error
	select {
	case runErr = <-done:
	case <-time.After(90 * time.Second):
		_ = syscall.Kill(pgid, syscall.SIGTERM)
		select {
		case <-done:
		case <-time.After(5 * time.Second):
			_ = syscall.Kill(pgid, syscall.SIGKILL)
			<-done
		}
		runErr = fmt.Errorf("browser test timed out")
	}
	// Also terminate any descendants left behind after early exit or graceful shutdown.
	_ = syscall.Kill(pgid, syscall.SIGKILL)
	if runErr != nil {
		t.Fatal(runErr)
	}
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
