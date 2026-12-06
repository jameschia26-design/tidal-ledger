package pgstore

import (
	"context"
	"errors"
	"testing"
	"time"

	"sage/server/internal/auth"
)

// A Google flow that started before a password reset must not link an identity.
func TestAttachGoogleIdentityRejectsStaleEpoch(t *testing.T) {
	s := New(testPool(t))
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	u := auth.User{ID: "stale", Email: "stale@example.test", EmailVerified: true}
	if err := s.CreateUser(ctx, u); err != nil {
		t.Fatal(err)
	}
	if err := s.CreateMembership(ctx, auth.Membership{UserID: u.ID, TenantID: "t", Role: "admin", Active: true}); err != nil {
		t.Fatal(err)
	}
	var startEpoch int64
	if err := s.pool.QueryRow(ctx, `SELECT epoch FROM auth_security_epoch WHERE singleton = true`).Scan(&startEpoch); err != nil {
		t.Fatal(err)
	}
	if err := s.ChangePassword(ctx, u.ID, "hash"); err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	sess := auth.Session{TokenHash: "stale-token", UserID: u.ID, CreatedAt: now, ExpiresAt: now.Add(time.Hour)}
	err := s.AttachGoogleIdentity(ctx, u.ID, auth.GoogleIssuer, "subject-stale", sess, 0, startEpoch)
	if !errors.Is(err, auth.ErrNotFound) {
		t.Fatalf("stale attach = %v, want ErrNotFound", err)
	}
	var count int
	if err := s.pool.QueryRow(ctx, `SELECT count(*) FROM identities WHERE user_id = $1`, u.ID).Scan(&count); err != nil {
		t.Fatal(err)
	}
	if count != 0 {
		t.Fatalf("stale flow created %d identities", count)
	}
}
