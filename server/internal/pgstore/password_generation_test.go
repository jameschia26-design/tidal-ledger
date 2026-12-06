package pgstore

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"sage/server/internal/auth"
)

type passwordServiceStore struct {
	auth.Store
	before, after func()
}

func (s passwordServiceStore) PutPasswordChallenge(ctx context.Context, c auth.Challenge, hash string, generation int64) error {
	if s.before != nil {
		s.before()
	}
	err := s.Store.PutPasswordChallenge(ctx, c, hash, generation)
	if err == nil && s.after != nil {
		s.after()
	}
	return err
}

type passwordMail struct{ code string }

func (m *passwordMail) SendLoginCode(_ context.Context, _, code string) error {
	m.code = code
	return nil
}

func TestPasswordServiceGenerationPostgres(t *testing.T) {
	for _, order := range []string{"before-issue", "after-issue", "normal"} {
		t.Run(order, func(t *testing.T) {
			s := New(testPool(t))
			ctx := context.Background()
			cfg := auth.DefaultConfig("https://sage.test", bytes.Repeat([]byte{7}, 32))
			cfg.PasswordLogin = true
			cfg.Argon = auth.Argon2Params{Time: 1, MemoryKiB: 64, Threads: 1}
			mail := &passwordMail{}
			wrapper := passwordServiceStore{Store: s}
			cycle := func() {
				if err := s.SetDisabled(ctx, "u", true); err != nil {
					t.Fatal(err)
				}
				if err := s.SetDisabled(ctx, "u", false); err != nil {
					t.Fatal(err)
				}
			}
			if order == "before-issue" {
				wrapper.before = cycle
			}
			if order == "after-issue" {
				wrapper.after = cycle
			}
			svc, err := auth.NewService(cfg, auth.Deps{Store: wrapper, Now: time.Now, Rand: rand.Reader, Mailer: mail})
			if err != nil {
				t.Fatal(err)
			}
			if err = s.CreateUser(ctx, auth.User{ID: "u", Email: "u@example.test", EmailVerified: true}); err != nil {
				t.Fatal(err)
			}
			if err = svc.EnrollPassword(ctx, "u", "correct horse battery"); err != nil {
				t.Fatal(err)
			}
			cookies := map[string]*http.Cookie{}
			request := func(method, path string, data any, csrf string) *httptest.ResponseRecorder {
				var b bytes.Buffer
				if data != nil {
					_ = json.NewEncoder(&b).Encode(data)
				}
				r := httptest.NewRequest(method, path, &b)
				r.RemoteAddr = "192.0.2.1:1234"
				for _, c := range cookies {
					r.AddCookie(c)
				}
				if csrf != "" {
					r.Header.Set("Origin", "https://sage.test")
					r.Header.Set("X-CSRF-Token", csrf)
				}
				w := httptest.NewRecorder()
				svc.Handler().ServeHTTP(w, r)
				for _, c := range w.Result().Cookies() {
					if c.MaxAge < 0 {
						delete(cookies, c.Name)
					} else {
						cookies[c.Name] = c
					}
				}
				return w
			}
			post := func(path string, data any) *httptest.ResponseRecorder {
				w := request("GET", "/api/v1/auth/csrf", nil, "")
				var v map[string]string
				_ = json.Unmarshal(w.Body.Bytes(), &v)
				return request("POST", path, data, v["csrf"])
			}
			w := post("/api/v1/auth/login", map[string]string{"email": "u@example.test", "password": "correct horse battery"})
			var n int
			if err = s.pool.QueryRow(ctx, `SELECT count(*) FROM challenges`).Scan(&n); err != nil {
				t.Fatal(err)
			}
			if order == "before-issue" {
				if w.Code == 202 || mail.code != "" || n != 0 || cookies["__Host-sage_session"] != nil {
					t.Fatal("stale login issued challenge")
				}
				return
			}
			if w.Code != 202 {
				t.Fatalf("login: %d %s", w.Code, w.Body)
			}
			w = post("/api/v1/auth/login/verify", map[string]string{"code": mail.code})
			if order == "after-issue" {
				if n != 0 || w.Code == 200 || cookies["__Host-sage_session"] != nil {
					t.Fatal("revoked challenge authenticated")
				}
			} else if n != 1 || w.Code != 200 || cookies["__Host-sage_session"] == nil {
				t.Fatalf("fresh challenge failed: %d %s", w.Code, w.Body)
			}
		})
	}
}

func TestPasswordChallengePostgresLockOrder(t *testing.T) {
	for _, order := range []string{"issue-first", "disable-first"} {
		t.Run(order, func(t *testing.T) {
			p := testPool(t)
			s := New(p)
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			must := func(err error) {
				t.Helper()
				if err != nil {
					t.Fatal(err)
				}
			}
			must(s.CreateUser(ctx, auth.User{ID: "u", Email: "u@example.test", PasswordHash: "hash"}))
			u, err := s.UserByID(ctx, "u")
			must(err)
			c := auth.Challenge{ID: "c", UserID: "u", Purpose: auth.PurposeLogin, ExpiresAt: time.Now().Add(time.Hour)}
			gate, err := p.Begin(ctx)
			must(err)
			defer gate.Rollback(context.Background())
			var pid int32
			must(gate.QueryRow(ctx, `SELECT pg_backend_pid()`).Scan(&pid))
			_, err = gate.Exec(ctx, `LOCK TABLE challenges IN ACCESS EXCLUSIVE MODE`)
			must(err)
			run := func(f func() error) <-chan error { ch := make(chan error, 1); go func() { ch <- f() }(); return ch }
			issue := func() error { return s.PutPasswordChallenge(ctx, c, u.PasswordHash, u.AuthGeneration) }
			disable := func() error { return s.SetDisabled(ctx, "u", true) }
			var issued, disabled <-chan error
			if order == "issue-first" {
				issued = run(issue)
				first := waitBlocked(t, ctx, s, `DELETE FROM challenges WHERE user_id = $1 AND purpose = $2`, pid)
				disabled = run(disable)
				waitBlocked(t, ctx, s, `UPDATE users SET`, first)
			} else {
				disabled = run(disable)
				first := waitBlocked(t, ctx, s, `DELETE FROM challenges WHERE user_id = $1`, pid)
				issued = run(issue)
				waitBlocked(t, ctx, s, `SELECT id FROM users WHERE id = $1 AND password_hash`, first)
			}
			must(gate.Commit(ctx))
			issueErr := <-issued
			must(<-disabled)
			if order == "issue-first" {
				must(issueErr)
			} else if !errors.Is(issueErr, auth.ErrNotFound) {
				t.Fatalf("stale insertion: %v", issueErr)
			}
			must(s.SetDisabled(ctx, "u", false))
			_, err = s.BeginChallengeAttempt(ctx, "c", time.Now(), 5)
			if !errors.Is(err, auth.ErrNotFound) {
				t.Fatalf("challenge survived: %v", err)
			}
			if err = s.PutPasswordChallenge(ctx, c, u.PasswordHash, u.AuthGeneration); !errors.Is(err, auth.ErrNotFound) {
				t.Fatalf("stale after reenable: %v", err)
			}
		})
	}
}
