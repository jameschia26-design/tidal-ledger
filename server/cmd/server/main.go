// Command server is Sage's HTTP server and operator CLI.
//
//	server                         serve (default)
//	server serve
//	server admin-create -email A -tenant T
//	server password-enroll -email A     (password from stdin)
//	server password-remove -email A     (revoke password sign-in and sessions)
//
// Configuration is environment only; see env.go and internal/auth/config.go.
package main

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"sage/server/internal/auth"
	"sage/server/internal/company"
	"sage/server/internal/pgstore"
)

var nowFn = time.Now

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, os.Args[1:], os.Getenv, os.Stdin, os.Stdout, os.Stderr); err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string, getenv func(string) string, stdin io.Reader, stdout, stderr io.Writer) error {
	cmd := "serve"
	if len(args) > 0 {
		cmd, args = args[0], args[1:]
	}
	if cmd != "serve" && cmd != "admin-create" && cmd != "password-enroll" && cmd != "password-remove" {
		return fmt.Errorf("unknown command %q (serve, admin-create, password-enroll, password-remove)", cmd)
	}
	set, err := loadSettings(getenv)
	if err != nil {
		return err
	}
	log := slog.New(slog.NewJSONHandler(stderr, nil))

	pool, err := pgxpool.New(ctx, set.DatabaseURL)
	if err != nil {
		return errors.New("bad SAGE_DATABASE_URL") // the URL carries the password: never echo it
	}
	defer pool.Close()
	pctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	if err := pool.Ping(pctx); err != nil {
		return errors.New("database unreachable")
	}
	if err := pgstore.Migrate(pctx, pool); err != nil {
		return fmt.Errorf("migrate: %w", err)
	}
	store := pgstore.New(pool)

	if cmd == "admin-create" {
		return adminCreate(ctx, store, args, stdout)
	}

	cfg, err := auth.LoadConfig(getenv)
	if err != nil {
		return err
	}
	mailer, err := newMailer(set.Mail)
	if err != nil {
		return err
	}
	d := auth.Deps{Store: store, Now: nowFn, Rand: rand.Reader, Log: log}
	if mailer != nil {
		d.Mailer = mailer
	}
	if cfg.GoogleClientID != "" && cmd == "serve" {
		g, err := auth.NewGoogleClient(ctx, cfg, nowFn)
		if err != nil {
			return errors.New("google sign-in setup failed")
		}
		d.OIDC, d.Verifier = g, g
	}
	svc, err := auth.NewService(cfg, d)
	if err != nil {
		return err
	}
	if cmd == "password-enroll" {
		return passwordEnroll(ctx, svc, store, args, stdin, stdout)
	}
	if cmd == "password-remove" {
		return passwordRemove(ctx, store, args, stdout)
	}
	if cfg.DevPasswordOnly {
		log.Warn("SAGE_DEV_PASSWORD_ONLY is on: listed accounts sign in without the emailed code. This is staging only; production refuses to start with it.")
	}
	if cfg.PasswordLogin && mailer == nil {
		log.Warn("SAGE_PASSWORD_LOGIN is true but no mail transport is configured: password sign-in stays disabled")
	}

	api := svc.Handler()
	if cmd == "serve" {
		ch := company.NewHandler(company.New(store.Pool()), svc)
		outer := http.NewServeMux()
		outer.Handle("/api/v1/companies", ch)
		outer.Handle("/api/v1/companies/", ch)
		outer.Handle("/", api)
		api = outer
	}
	srv := &http.Server{
		Handler:           newMux(api, set.StaticDir),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
		MaxHeaderBytes:    16 << 10,
		ErrorLog:          slog.NewLogLogger(log.Handler(), slog.LevelError),
	}
	ln, err := net.Listen("tcp", ":"+set.Port)
	if err != nil {
		return err
	}
	return serve(ctx, srv, ln, store, log)
}

// serve runs until ctx ends, then drains in-flight requests for up to 20 seconds.
func serve(ctx context.Context, srv *http.Server, ln net.Listener, store *pgstore.Store, log *slog.Logger) error {
	evictCtx, stopEvict := context.WithCancel(ctx)
	defer stopEvict()
	go store.RunEviction(evictCtx, 5*time.Minute, func(err error) { log.Error("eviction failed", "kind", "store") })

	errc := make(chan error, 1)
	go func() { errc <- srv.Serve(ln) }()
	log.Info("listening", "addr", ln.Addr().String())
	select {
	case err := <-errc:
		return err
	case <-ctx.Done():
	}
	sctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	if err := srv.Shutdown(sctx); err != nil {
		_ = srv.Close()
		return err
	}
	log.Info("stopped")
	return nil
}
