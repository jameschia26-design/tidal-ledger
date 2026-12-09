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
	// ChangePassword atomically updates the hash, deletes challenges and revokes sessions.
	// A concurrent challenge consumption must either fail or create a revoked session.
	ChangePassword(ctx context.Context, userID, hash string) error
	// SetDisabled invalidates pending authentication on every change; disabling also revokes sessions and challenges atomically.
	SetDisabled(ctx context.Context, userID string, disabled bool) error

	// PutChallenge atomically replaces any other challenge for the same user and purpose.
	PutChallenge(ctx context.Context, c Challenge) error
	// PutPasswordChallenge inserts only if the user is enabled and the verified hash and authentication generation are still current.
	PutPasswordChallenge(ctx context.Context, c Challenge, verifiedHash string, generation int64) error
	// BeginChallengeAttempt atomically counts one attempt (persisted before any check) and returns the
	// challenge. ErrNotFound when missing, expired or attempts already >= max. Must NOT delete on
	// exhaustion: attempts that began within budget may still consume.
	BeginChallengeAttempt(ctx context.Context, id string, now time.Time, max int) (Challenge, error)
	// ConsumeChallenge atomically deletes the live challenge plus the user's other challenges of the
	// same purpose and creates the session. false if the challenge is gone or expired.
	// ErrConflict on duplicate session hash; no changes on error.
	ConsumeChallenge(ctx context.Context, id string, now time.Time, s Session) (bool, error)
	DeleteChallenge(ctx context.Context, id string) error
	// DeleteUserChallenges removes every challenge of the user (password change, disable).
	DeleteUserChallenges(ctx context.Context, userID string) error

	PutOIDCState(ctx context.Context, st OIDCState) error
	// ConsumeOIDCState atomically returns and deletes a live state; ErrNotFound otherwise.
	ConsumeOIDCState(ctx context.Context, stateHash string, now time.Time) (OIDCState, error)

	// CreateSession returns ErrConflict on duplicate token hash without changing the existing session.
	CreateSession(ctx context.Context, s Session) error
	// AdmitGoogleUser atomically checks a live invitation, creates the identity and session.
	// Existing email or identity returns ErrConflict; all failures leave no changes.
	// Revokes the presented session family atomically. Postgres uses its own wall clock.
	AdmitGoogleUser(ctx context.Context, u User, issuer, subject string, session Session, startEpoch int64, previousHash string, now func() time.Time) error
	// AttachGoogleIdentity links a verified Google identity to an existing enabled user with an
	// active membership, then creates the session. ErrNotFound when any check fails.
	AttachGoogleIdentity(ctx context.Context, userID, issuer, subject string, session Session, generation, startEpoch int64) error
	// CreateGoogleSession checks start epoch and generation under the user lock.
	CreateGoogleSession(ctx context.Context, s Session, generation, startEpoch int64) error
	// CreateSessionAtGeneration checks enabled status and generation atomically with session creation.
	CreateSessionAtGeneration(ctx context.Context, s Session, generation int64) error
	// RotateSession replaces a live session for an enabled user, preserving its lifetime. ErrNotFound
	// if the old session is invalid; no changes on error. Serialized with ChangePassword.
	RotateSession(ctx context.Context, oldHash, userID, newHash string, now time.Time) error
	SessionByHash(ctx context.Context, tokenHash string) (Session, error)
	// RevokeSession revokes the entire rotation family, including when tokenHash is already revoked.
	RevokeSession(ctx context.Context, tokenHash string) error
	RevokeUserSessions(ctx context.Context, userID string) error

	// RateHit atomically counts one hit in a fixed window and returns the count and window end.
	RateHit(ctx context.Context, key string, window time.Duration, now time.Time) (int, time.Time, error)

	// CreateMembership is for the operator-controlled offline bootstrap, never an HTTP route.
	CreateMembership(ctx context.Context, m Membership) error
	RemoveMembership(ctx context.Context, userID, tenantID string) error
	Membership(ctx context.Context, userID, tenantID string) (Membership, error)
	Memberships(ctx context.Context, userID string) ([]Membership, error)
	// ListMembers returns the tenant's active memberships, joined to email.
	ListMembers(ctx context.Context, tenantID string) ([]MemberInfo, error)
	// SetMemberRole and DeactivateMember require an active target of that tenant (ErrNotFound)
	// and refuse to remove the tenant's last active admin (ErrLastAdmin), atomically.
	SetMemberRole(ctx context.Context, tenantID, userID, role string) error
	DeactivateMember(ctx context.Context, tenantID, userID string) error

	CreateInvitation(ctx context.Context, inv Invitation) error
	InvitationByID(ctx context.Context, id string) (Invitation, error)
	RevokeInvitation(ctx context.Context, id string) error
	PendingInvitations(ctx context.Context, email string, now time.Time) ([]Invitation, error)
	// PendingTenantInvitations returns the tenant's live (unrevoked, unaccepted, unexpired) invitations.
	PendingTenantInvitations(ctx context.Context, tenantID string, now time.Time) ([]Invitation, error)
	// AcceptInvitation is atomic: the invitation must be live and match the verified, enabled user's
	// email. Creates (or reactivates) a membership; never changes an active membership
	// (ErrAlreadyMember) and never grants twice. Other failures are ErrNotFound.
	AcceptInvitation(ctx context.Context, id, userID string, now time.Time) (Membership, error)
	// AcceptInvitationAndRotate commits membership, invitation and session rotation together.
	// ErrUnauthenticatedSession means the presented session is no longer live.
	AcceptInvitationAndRotate(ctx context.Context, id, userID, oldHash, newHash string, now time.Time) (Membership, error)

	AppendAudit(ctx context.Context, e AuditEvent) error
}
