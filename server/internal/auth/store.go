package auth

import (
	"context"
	"time"
)

// Store is the persistence contract. Every method marked atomic must be a single transaction in the
// Postgres implementation (SELECT ... FOR UPDATE / unique constraints / DELETE ... RETURNING).
// Unique constraints required: normalized email; (issuer, subject); one challenge per (user, purpose).
type Store interface {
	UserByID(ctx context.Context, id string) (User, error)
	UserByEmail(ctx context.Context, email string) (User, error)
	UserByIdentity(ctx context.Context, issuer, subject string) (User, error)
	CreateUser(ctx context.Context, u User) error
	// CreateUserWithIdentity is atomic; ErrConflict on duplicate email or identity.
	CreateUserWithIdentity(ctx context.Context, u User, issuer, subject string) error
	SetPasswordHash(ctx context.Context, userID, hash string) error
	SetDisabled(ctx context.Context, userID string, disabled bool) error

	// PutChallenge atomically replaces any other challenge for the same user and purpose.
	PutChallenge(ctx context.Context, c Challenge) error
	// BeginChallengeAttempt atomically counts one attempt (persisted before any check) and returns the
	// challenge. ErrNotFound when missing, expired or attempts already >= max. Must NOT delete on
	// exhaustion: attempts that began within budget may still consume.
	BeginChallengeAttempt(ctx context.Context, id string, now time.Time, max int) (Challenge, error)
	// ConsumeChallenge atomically deletes the live challenge plus the user's other challenges of the
	// same purpose and creates the session. false if the challenge is gone or expired.
	ConsumeChallenge(ctx context.Context, id string, now time.Time, s Session) (bool, error)
	DeleteChallenge(ctx context.Context, id string) error
	// DeleteUserChallenges removes every challenge of the user (password change, disable).
	DeleteUserChallenges(ctx context.Context, userID string) error

	PutOIDCState(ctx context.Context, st OIDCState) error
	// ConsumeOIDCState atomically returns and deletes a live state; ErrNotFound otherwise.
	ConsumeOIDCState(ctx context.Context, stateHash string, now time.Time) (OIDCState, error)

	CreateSession(ctx context.Context, s Session) error
	SessionByHash(ctx context.Context, tokenHash string) (Session, error)
	RevokeSession(ctx context.Context, tokenHash string) error
	RevokeUserSessions(ctx context.Context, userID string) error

	// RateHit atomically counts one hit in a fixed window and returns the count and window end.
	RateHit(ctx context.Context, key string, window time.Duration, now time.Time) (int, time.Time, error)

	// CreateMembership is for the operator-controlled offline bootstrap, never an HTTP route.
	CreateMembership(ctx context.Context, m Membership) error
	RemoveMembership(ctx context.Context, userID, tenantID string) error
	Membership(ctx context.Context, userID, tenantID string) (Membership, error)
	Memberships(ctx context.Context, userID string) ([]Membership, error)

	CreateInvitation(ctx context.Context, inv Invitation) error
	InvitationByID(ctx context.Context, id string) (Invitation, error)
	RevokeInvitation(ctx context.Context, id string) error
	PendingInvitations(ctx context.Context, email string, now time.Time) ([]Invitation, error)
	// AcceptInvitation is atomic: the invitation must be live and match the verified, enabled user's
	// email. Creates (or reactivates) a membership; never changes an active membership
	// (ErrAlreadyMember) and never grants twice. Other failures are ErrNotFound.
	AcceptInvitation(ctx context.Context, id, userID string, now time.Time) (Membership, error)

	AppendAudit(ctx context.Context, e AuditEvent) error
}
