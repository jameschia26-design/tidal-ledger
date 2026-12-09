// Package auth is Sage's authentication slice, built to docs/AUTH_DESIGN.md.
// Default deny, fail closed: any store, limiter, mail, random or provider error ends without a session.
package auth

import (
	"errors"
	"time"
)

var (
	ErrNotFound               = errors.New("not found")
	ErrUnauthenticatedSession = errors.New("session no longer valid")
	ErrConflict               = errors.New("conflict")
	ErrAlreadyMember          = errors.New("already a member")
	ErrLastAdmin              = errors.New("last active admin")
)

const (
	RoleAdmin  = "admin"
	RoleMember = "member"

	PurposeLogin = "login"
)

func validRole(r string) bool { return r == RoleAdmin || r == RoleMember }

type User struct {
	ID             string
	Email          string // normalized
	EmailVerified  bool
	PasswordHash   string // empty = not enrolled; password sign-in impossible
	Disabled       bool
	AuthGeneration int64
}

type Membership struct {
	UserID, TenantID, Role string
	Active                 bool
}

// MemberInfo is one membership row joined to its user's email.
type MemberInfo struct {
	UserID, Email, Role string
	Active              bool
}

type Invitation struct {
	ID, TenantID, Email, Role, CreatedBy string
	ExpiresAt                            time.Time
	Revoked, Accepted                    bool
}

// Challenge stores only hashes: CodeHash is salted Argon2id, BrowserHash is SHA-256 of the browser secret.
type Challenge struct {
	ID, UserID, Purpose, CodeHash, BrowserHash string
	ExpiresAt                                  time.Time
	Attempts                                   int
}

type OIDCState struct {
	StateHash, Nonce, Verifier, BindingHash, Next string
	ExpiresAt                                     time.Time
	SecurityEpoch                                 int64
}

// Session stores the SHA-256 of the opaque token, never the token.
type Session struct {
	TokenHash, UserID    string
	CreatedAt, ExpiresAt time.Time
	Revoked              bool
}

// AuditEvent never carries credentials or message contents.
type AuditEvent struct {
	At                    time.Time
	Actor, Action, Target string
}
