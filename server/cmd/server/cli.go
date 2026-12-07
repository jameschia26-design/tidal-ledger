package main

import (
	"bufio"
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"flag"
	"fmt"
	"io"
	"strings"

	"sage/server/internal/auth"
)

// Operator-only commands. They need the database URL, so they run where the operator holds it; there
// is no HTTP route to any of them. Secrets are never accepted on argv.

func newID() (string, error) {
	b := make([]byte, 32)
	if _, err := io.ReadFull(rand.Reader, b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

// adminCreate makes (or reuses) a verified user and gives it an active admin membership in the tenant.
// No password is set; sign in is Google or a later enrollment. Fails if the user is already an active member.
func adminCreate(ctx context.Context, st auth.Store, args []string, out io.Writer) error {
	fs := flag.NewFlagSet("admin-create", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	email := fs.String("email", "", "admin email")
	tenant := fs.String("tenant", "", "tenant id")
	if err := fs.Parse(args); err != nil || fs.NArg() != 0 {
		return errors.New("usage: server admin-create -email ADDRESS -tenant TENANT")
	}
	e, ok := auth.NormalizeEmail(*email)
	if !ok {
		return errors.New("invalid email")
	}
	if strings.TrimSpace(*tenant) == "" || len(*tenant) > 128 {
		return errors.New("tenant id required")
	}
	u, err := st.UserByEmail(ctx, e)
	switch {
	case errors.Is(err, auth.ErrNotFound):
		id, ierr := newID()
		if ierr != nil {
			return ierr
		}
		u = auth.User{ID: id, Email: e, EmailVerified: true}
		if err := st.CreateUser(ctx, u); err != nil {
			return fmt.Errorf("create user: %w", err)
		}
	case err != nil:
		return err
	case u.Disabled:
		return errors.New("user is disabled")
	}
	if err := st.CreateMembership(ctx, auth.Membership{UserID: u.ID, TenantID: *tenant, Role: auth.RoleAdmin, Active: true}); err != nil {
		if errors.Is(err, auth.ErrConflict) {
			return errors.New("user already has a membership in that tenant")
		}
		return err
	}
	_ = st.AppendAudit(ctx, auth.AuditEvent{At: nowFn(), Actor: "operator-cli", Action: "admin_create", Target: u.ID})
	fmt.Fprintf(out, "admin created for %s in tenant %s\n", e, *tenant)
	return nil
}

// passwordEnroll reads the password from stdin (one line, no prompt echo handling: pipe it in), so it
// never lands in argv, shell history or the process list.
func passwordEnroll(ctx context.Context, svc *auth.Service, st auth.Store, args []string, stdin io.Reader, out io.Writer) error {
	fs := flag.NewFlagSet("password-enroll", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	email := fs.String("email", "", "user email")
	if err := fs.Parse(args); err != nil || fs.NArg() != 0 {
		return errors.New("usage: server password-enroll -email ADDRESS   (password on stdin)")
	}
	e, ok := auth.NormalizeEmail(*email)
	if !ok {
		return errors.New("invalid email")
	}
	line, err := bufio.NewReaderSize(io.LimitReader(stdin, 4096), 4096).ReadString('\n')
	if err != nil && !(errors.Is(err, io.EOF) && line != "") {
		return errors.New("no password on stdin")
	}
	pw := strings.TrimRight(line, "\r\n")
	u, err := st.UserByEmail(ctx, e)
	if err != nil {
		if errors.Is(err, auth.ErrNotFound) {
			return errors.New("no such user")
		}
		return err
	}
	if u.Disabled {
		return errors.New("user is disabled")
	}
	if err := svc.EnrollPassword(ctx, u.ID, pw); err != nil {
		return err // length error text carries no password
	}
	_ = st.AppendAudit(ctx, auth.AuditEvent{At: nowFn(), Actor: "operator-cli", Action: "password_enroll", Target: u.ID})
	fmt.Fprintf(out, "password set for %s; existing sessions revoked\n", e)
	return nil
}

// passwordRemove clears an enrolled password and revokes that user's sessions and
// challenges. Google sign-in is unaffected; the operator can re-enroll later.
func passwordRemove(ctx context.Context, st auth.Store, args []string, out io.Writer) error {
	fs := flag.NewFlagSet("password-remove", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	email := fs.String("email", "", "user email")
	if err := fs.Parse(args); err != nil || fs.NArg() != 0 {
		return errors.New("usage: server password-remove -email ADDRESS")
	}
	e, ok := auth.NormalizeEmail(*email)
	if !ok {
		return errors.New("invalid email")
	}
	u, err := st.UserByEmail(ctx, e)
	if err != nil {
		if errors.Is(err, auth.ErrNotFound) {
			return errors.New("no such user")
		}
		return err
	}
	if err := st.SetPasswordHash(ctx, u.ID, ""); err != nil {
		return err
	}
	_ = st.AppendAudit(ctx, auth.AuditEvent{At: nowFn(), Actor: "operator-cli", Action: "password_remove", Target: u.ID})
	fmt.Fprintf(out, "password removed for %s; sessions revoked\n", e)
	return nil
}
