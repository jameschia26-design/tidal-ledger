package main

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"sage/server/internal/auth"
	"sage/server/internal/pgstore"
)

func env(m map[string]string) func(string) string { return func(k string) string { return m[k] } }

func TestSettings(t *testing.T) {
	ok := map[string]string{"SAGE_DATABASE_URL": "postgres://x"}
	s, err := loadSettings(env(ok))
	if err != nil || s.Port != "8080" || s.StaticDir != "/app/dist" || s.Mail.Transport != "" {
		t.Fatalf("%+v %v", s, err)
	}
	for name, m := range map[string]map[string]string{
		"no db":        {},
		"bad port":     {"SAGE_DATABASE_URL": "x", "PORT": "99999"},
		"bad mail":     {"SAGE_DATABASE_URL": "x", "SAGE_MAIL_TRANSPORT": "pigeon"},
		"smtp no host": {"SAGE_DATABASE_URL": "x", "SAGE_MAIL_TRANSPORT": "smtp", "SAGE_MAIL_FROM": "a@b.test"},
		"smtp user":    {"SAGE_DATABASE_URL": "x", "SAGE_MAIL_TRANSPORT": "smtp", "SAGE_MAIL_FROM": "a@b.test", "SAGE_SMTP_HOST": "h", "SAGE_SMTP_USER": "u"},
		"brevo no key": {"SAGE_DATABASE_URL": "x", "SAGE_MAIL_TRANSPORT": "brevo", "SAGE_MAIL_FROM": "a@b.test"},
	} {
		if _, err := loadSettings(env(m)); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
}

func TestNoMailTransportMeansNoMailer(t *testing.T) {
	m, err := newMailer(mailSettings{})
	if m != nil || err != nil {
		t.Fatal(m, err)
	}
}

func TestHealthzAndHeaders(t *testing.T) {
	dir := t.TempDir()
	os.MkdirAll(filepath.Join(dir, "assets"), 0o755)
	os.WriteFile(filepath.Join(dir, "index.html"), []byte("<html>shell</html>"), 0o644)
	os.WriteFile(filepath.Join(dir, "assets", "a.js"), []byte("js"), 0o644)
	os.WriteFile(filepath.Join(dir, ".secret"), []byte("no"), 0o644)
	api := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { http.NotFound(w, r) })
	h := newMux(api, dir)
	get := func(method, path string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(method, path, nil))
		return w
	}
	for path, want := range map[string]struct {
		code int
		body string
	}{
		"/healthz":        {200, "ok"},
		"/":               {200, "shell"},
		"/some/route":     {200, "shell"},
		"/assets/a.js":    {200, "js"},
		"/assets/":        {404, ""}, // no directory listing
		"/assets/gone.js": {404, ""},
		"/.secret":        {404, ""},
		"/a/../.secret":   {307, ""}, // mux cleans the path; the target is then a 404
		"/api/v1/nope":    {404, ""},
		"/index.html":     {200, "shell"},
	} {
		w := get("GET", path)
		if w.Code != want.code || !strings.Contains(w.Body.String(), want.body) {
			t.Errorf("%s: %d %q", path, w.Code, w.Body.String())
		}
		for _, hd := range []string{"Content-Security-Policy", "Strict-Transport-Security", "X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy"} {
			if w.Header().Get(hd) == "" {
				t.Errorf("%s: missing %s", path, hd)
			}
		}
	}
	if c := get("GET", "/assets/a.js").Header().Get("Cache-Control"); !strings.Contains(c, "immutable") {
		t.Error(c)
	}
	if c := get("GET", "/").Header().Get("Cache-Control"); c != "no-cache" {
		t.Error(c)
	}
	if get("POST", "/").Code != 405 {
		t.Error("POST to static must be 405")
	}
	if !strings.Contains(csp, "frame-ancestors 'none'") || strings.Contains(csp, "unsafe") {
		t.Error(csp)
	}
}

func TestShippedIndexFitsCSP(t *testing.T) {
	b, err := os.ReadFile("../../../dist/index.html")
	if err != nil {
		t.Skip("frontend not built")
	}
	s := string(b)
	if strings.Contains(s, "<script>") || strings.Contains(s, " onclick=") || strings.Contains(s, "<style") {
		t.Fatal("index.html has inline script or style, which the CSP blocks")
	}
}

func TestBrevo(t *testing.T) {
	var got map[string]any
	var key string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key = r.Header.Get("api-key")
		json.NewDecoder(r.Body).Decode(&got)
		if got["subject"] == "FAIL" {
			w.WriteHeader(500)
		}
		w.WriteHeader(201)
	}))
	defer srv.Close()
	b := &brevoMailer{m: mailSettings{BrevoKey: "k-secret", From: "from@x.test", FromName: "Sage"}, url: srv.URL, hc: srv.Client()}
	if err := b.SendLoginCode(context.Background(), "to@x.test", "123456"); err != nil {
		t.Fatal(err)
	}
	if key != "k-secret" || !strings.Contains(got["textContent"].(string), "123456") {
		t.Fatalf("%v %v", key, got)
	}
	if b.SendLoginCode(context.Background(), "to@x.test\r\nBcc: e@x.test", "1") == nil {
		t.Fatal("header injection accepted")
	}
	srv.Close()
	err := b.SendLoginCode(context.Background(), "to@x.test", "654321")
	if err == nil || strings.Contains(err.Error(), "654321") || strings.Contains(err.Error(), "k-secret") {
		t.Fatalf("error must fail and leak nothing: %v", err)
	}
}

// fakeSMTP is a loopback plaintext SMTP sink. The production path requires TLS; only tests use plain.
func fakeSMTP(t *testing.T) (addr string, msgs chan string) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ln.Close() })
	msgs = make(chan string, 4)
	go func() {
		c, err := ln.Accept()
		if err != nil {
			return
		}
		defer c.Close()
		r := bufio.NewReader(c)
		w := func(s string) { io.WriteString(c, s+"\r\n") }
		w("220 hi")
		var data strings.Builder
		in := false
		for {
			l, err := r.ReadString('\n')
			if err != nil {
				return
			}
			l = strings.TrimRight(l, "\r\n")
			if in {
				if l == "." {
					in = false
					msgs <- data.String()
					w("250 ok")
					continue
				}
				data.WriteString(l + "\n")
				continue
			}
			switch {
			case strings.HasPrefix(l, "EHLO"), strings.HasPrefix(l, "HELO"):
				w("250 hi")
			case l == "DATA":
				in = true
				w("354 go")
			case l == "QUIT":
				w("221 bye")
				return
			default:
				w("250 ok")
			}
		}
	}()
	return ln.Addr().String(), msgs
}

func TestSMTPMailer(t *testing.T) {
	addr, msgs := fakeSMTP(t)
	m := &smtpMailer{m: mailSettings{From: "from@x.test", FromName: "Sage", SMTPHost: "127.0.0.1"}, plain: true, addr: addr}
	if err := m.SendLoginCode(context.Background(), "to@x.test", "424242"); err != nil {
		t.Fatal(err)
	}
	msg := <-msgs
	if !strings.Contains(msg, "To: to@x.test") || !strings.Contains(msg, "424242") || !strings.Contains(msg, "Subject: Your Fig Tree sign-in code") {
		t.Fatal(msg)
	}
	if m.SendLoginCode(context.Background(), "a@x.test\r\nBcc: z@x.test", "1") == nil {
		t.Fatal("header injection accepted")
	}
	// A server with no STARTTLS must be refused when TLS is required: no plaintext fallback.
	addr2, _ := fakeSMTP(t)
	tm := &smtpMailer{m: mailSettings{From: "from@x.test", SMTPHost: "127.0.0.1", TLS: "starttls"}, addr: addr2}
	if err := tm.SendLoginCode(context.Background(), "to@x.test", "1"); err == nil || !strings.Contains(err.Error(), "STARTTLS") {
		t.Fatalf("got %v", err)
	}
}

func TestAdminCreateAndEnroll(t *testing.T) {
	st := auth.NewMemStore()
	ctx := context.Background()
	var out strings.Builder
	if err := adminCreate(ctx, st, []string{"-email", " Boss@X.test ", "-tenant", "t1"}, &out); err != nil {
		t.Fatal(err)
	}
	u, err := st.UserByEmail(ctx, "boss@x.test")
	if err != nil || !u.EmailVerified || u.PasswordHash != "" {
		t.Fatalf("%+v %v", u, err)
	}
	m, err := st.Membership(ctx, u.ID, "t1")
	if err != nil || m.Role != auth.RoleAdmin || !m.Active {
		t.Fatalf("%+v %v", m, err)
	}
	if adminCreate(ctx, st, []string{"-email", "boss@x.test", "-tenant", "t1"}, &out) == nil {
		t.Fatal("second create for the same tenant must fail")
	}
	for _, a := range [][]string{{"-email", "nope", "-tenant", "t"}, {"-email", "a@x.test"}, {"-email", "a@x.test", "-tenant", "t", "extra"}} {
		if adminCreate(ctx, st, a, &out) == nil {
			t.Errorf("accepted %v", a)
		}
	}

	cfg := auth.DefaultConfig("https://sage.test", []byte(strings.Repeat("k", 32)))
	cfg.Argon = auth.Argon2Params{Time: 1, MemoryKiB: 8, Threads: 1}
	svc, err := auth.NewService(cfg, auth.Deps{Store: st, Now: time.Now, Rand: strings.NewReader(strings.Repeat("r", 1<<16)), Log: slog.New(slog.NewTextHandler(io.Discard, nil))})
	if err != nil {
		t.Fatal(err)
	}
	out.Reset()
	if err := passwordEnroll(ctx, svc, st, []string{"-email", "boss@x.test"}, strings.NewReader("a long enough password\n"), &out); err != nil {
		t.Fatal(err)
	}
	u, _ = st.UserByEmail(ctx, "boss@x.test")
	if !strings.HasPrefix(u.PasswordHash, "$argon2id$") || strings.Contains(out.String(), "a long enough") {
		t.Fatalf("hash %q out %q", u.PasswordHash, out.String())
	}
	for name, in := range map[string]string{"short": "tiny\n", "empty": "", "eof": "\n"} {
		err := passwordEnroll(ctx, svc, st, []string{"-email", "boss@x.test"}, strings.NewReader(in), &out)
		if err == nil || strings.Contains(err.Error(), "tiny") {
			t.Errorf("%s: %v", name, err)
		}
	}
	if passwordEnroll(ctx, svc, st, []string{"-email", "ghost@x.test"}, strings.NewReader("a long enough password\n"), &out) == nil {
		t.Error("unknown user accepted")
	}
	// The password must never be a flag.
	if passwordEnroll(ctx, svc, st, []string{"-email", "boss@x.test", "-password", "x"}, strings.NewReader("a long enough password\n"), &out) == nil {
		t.Error("-password flag accepted")
	}
	out.Reset()
	if err := passwordRemove(ctx, st, []string{"-email", "boss@x.test"}, &out); err != nil {
		t.Fatal(err)
	}
	u, _ = st.UserByEmail(ctx, "boss@x.test")
	if u.PasswordHash != "" {
		t.Fatal("password hash was not cleared")
	}
	if passwordRemove(ctx, st, []string{"-email", "ghost@x.test"}, &out) == nil {
		t.Error("unknown user accepted")
	}
}

func TestUnknownCommandFailsBeforeAnyIO(t *testing.T) {
	err := run(context.Background(), []string{"bogus"}, env(nil), nil, io.Discard, io.Discard)
	if err == nil || !strings.Contains(err.Error(), "unknown command") {
		t.Fatal(err)
	}
}

func TestGracefulShutdown(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	started := make(chan struct{})
	release := make(chan struct{})
	srv := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(started)
		<-release
		io.WriteString(w, "done")
	})}
	ctx, cancel := context.WithCancel(context.Background())
	fin := make(chan error, 1)
	go func() { fin <- serve(ctx, srv, ln, &pgstore.Store{}, slog.New(slog.NewTextHandler(io.Discard, nil))) }()
	body := make(chan string, 1)
	go func() {
		r, err := http.Get("http://" + ln.Addr().String())
		if err != nil {
			body <- err.Error()
			return
		}
		b, _ := io.ReadAll(r.Body)
		body <- string(b)
	}()
	<-started
	cancel()
	select {
	case <-fin:
		t.Fatal("exited with a request in flight")
	case <-time.After(150 * time.Millisecond):
	}
	close(release)
	if b := <-body; b != "done" {
		t.Fatalf("in-flight request got %q", b)
	}
	if err := <-fin; err != nil {
		t.Fatal(err)
	}
}
