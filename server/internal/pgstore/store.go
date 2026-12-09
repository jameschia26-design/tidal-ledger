// Package pgstore is the Postgres implementation of auth.Store (pgx/v5). Every method the Store contract
// calls atomic is one statement or one transaction; correctness never depends on app-side locking.
package pgstore

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"sage/server/internal/auth"
)

type Store struct{ pool *pgxpool.Pool }

var _ auth.Store = (*Store)(nil)

// New wraps an open pool. Call Migrate first.
func New(pool *pgxpool.Pool) *Store { return &Store{pool: pool} }

// Pool exposes the connection pool for packages that own their own tables.
func (s *Store) Pool() *pgxpool.Pool { return s.pool }

func isUnique(err error) bool {
	var pe *pgconn.PgError
	return errors.As(err, &pe) && pe.Code == "23505"
}

func nf(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return auth.ErrNotFound
	}
	return err
}

func (s *Store) tx(ctx context.Context, f func(pgx.Tx) error) error {
	return pgx.BeginFunc(ctx, s.pool, f)
}

// ---- users ----

const userCols = `id, email, email_verified, password_hash, disabled, auth_generation`

func (s *Store) user(ctx context.Context, where string, args ...any) (auth.User, error) {
	var u auth.User
	err := s.pool.QueryRow(ctx, `SELECT `+userCols+` FROM users WHERE `+where, args...).
		Scan(&u.ID, &u.Email, &u.EmailVerified, &u.PasswordHash, &u.Disabled, &u.AuthGeneration)
	return u, nf(err)
}

func (s *Store) UserByID(ctx context.Context, id string) (auth.User, error) {
	return s.user(ctx, `id = $1`, id)
}

func (s *Store) UserByEmail(ctx context.Context, email string) (auth.User, error) {
	return s.user(ctx, `email = $1`, email)
}

func (s *Store) UserByIdentity(ctx context.Context, issuer, subject string) (auth.User, error) {
	return s.user(ctx, `id = (SELECT user_id FROM identities WHERE issuer = $1 AND subject = $2)`, issuer, subject)
}

const insUser = `INSERT INTO users (id, email, email_verified, password_hash, disabled) VALUES ($1,$2,$3,$4,$5)`

func (s *Store) CreateUser(ctx context.Context, u auth.User) error {
	_, err := s.pool.Exec(ctx, insUser, u.ID, u.Email, u.EmailVerified, u.PasswordHash, u.Disabled)
	if isUnique(err) {
		return auth.ErrConflict
	}
	return err
}

func (s *Store) CreateUserWithIdentity(ctx context.Context, u auth.User, issuer, subject string) error {
	err := s.tx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, insUser, u.ID, u.Email, u.EmailVerified, u.PasswordHash, u.Disabled); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `INSERT INTO identities (issuer, subject, user_id) VALUES ($1,$2,$3)`, issuer, subject, u.ID)
		return err
	})
	if isUnique(err) {
		return auth.ErrConflict
	}
	return err
}

func (s *Store) updateUser(ctx context.Context, q string, args ...any) error {
	tag, err := s.pool.Exec(ctx, q, args...)
	if err == nil && tag.RowsAffected() == 0 {
		return auth.ErrNotFound
	}
	return err
}

// Lock order: global epoch, user, challenges, sessions. Failed transactions roll back epoch.
func advanceEpoch(ctx context.Context, tx pgx.Tx) (int64, error) {
	var epoch int64
	err := tx.QueryRow(ctx, `UPDATE auth_security_epoch SET epoch = epoch + 1 WHERE singleton = true RETURNING epoch`).Scan(&epoch)
	return epoch, err
}

func (s *Store) SetPasswordHash(ctx context.Context, userID, hash string) error {
	return s.passwordUpdate(ctx, userID, hash, true)
}

func (s *Store) ChangePassword(ctx context.Context, userID, hash string) error {
	return s.passwordUpdate(ctx, userID, hash, true)
}

func (s *Store) passwordUpdate(ctx context.Context, userID, hash string, revoke bool) error {
	return s.tx(ctx, func(tx pgx.Tx) error {
		epoch, err := advanceEpoch(ctx, tx)
		if err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `UPDATE users SET password_hash = $2, auth_generation = auth_generation + 1, security_epoch = $3 WHERE id = $1`, userID, hash, epoch)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return auth.ErrNotFound
		}
		if !revoke {
			return nil
		}
		if _, err := tx.Exec(ctx, `DELETE FROM challenges WHERE user_id = $1`, userID); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE sessions SET revoked = true WHERE user_id = $1`, userID)
		return err
	})
}

func (s *Store) SetDisabled(ctx context.Context, userID string, disabled bool) error {
	return s.tx(ctx, func(tx pgx.Tx) error {
		epoch, err := advanceEpoch(ctx, tx)
		if err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `UPDATE users SET disabled = $2, auth_generation = auth_generation + CASE WHEN disabled IS DISTINCT FROM $2 THEN 1 ELSE 0 END, security_epoch = CASE WHEN disabled IS DISTINCT FROM $2 THEN $3 ELSE security_epoch END WHERE id = $1`, userID, disabled, epoch)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return auth.ErrNotFound
		}
		if disabled {
			if _, err := tx.Exec(ctx, `DELETE FROM challenges WHERE user_id = $1`, userID); err != nil {
				return err
			}
			_, err = tx.Exec(ctx, `UPDATE sessions SET revoked = true WHERE user_id = $1`, userID)
		}
		return err
	})
}

// ---- challenges ----

func (s *Store) PutChallenge(ctx context.Context, c auth.Challenge) error {
	return s.tx(ctx, func(tx pgx.Tx) error { return putChallenge(ctx, tx, c) })
}

func (s *Store) PutPasswordChallenge(ctx context.Context, c auth.Challenge, hash string, generation int64) error {
	return s.tx(ctx, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `SELECT id FROM users WHERE id = $1 AND password_hash = $2 AND password_hash <> '' AND NOT disabled AND auth_generation = $3 FOR UPDATE`, c.UserID, hash, generation).Scan(&id)
		if err != nil {
			return nf(err)
		}
		return putChallenge(ctx, tx, c)
	})
}

func putChallenge(ctx context.Context, tx pgx.Tx, c auth.Challenge) error {
	// Serialize writers for one (user, purpose) so the unique constraint is never the arbiter.
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, "chal|"+c.UserID+"|"+c.Purpose); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM challenges WHERE user_id = $1 AND purpose = $2`, c.UserID, c.Purpose); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `INSERT INTO challenges (id, user_id, purpose, code_hash, browser_hash, expires_at, attempts)
			VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO UPDATE SET user_id = EXCLUDED.user_id, purpose = EXCLUDED.purpose,
			code_hash = EXCLUDED.code_hash, browser_hash = EXCLUDED.browser_hash, expires_at = EXCLUDED.expires_at, attempts = EXCLUDED.attempts`,
		c.ID, c.UserID, c.Purpose, c.CodeHash, c.BrowserHash, c.ExpiresAt, c.Attempts)
	return err
}

func (s *Store) BeginChallengeAttempt(ctx context.Context, id string, now time.Time, max int) (auth.Challenge, error) {
	var c auth.Challenge
	err := s.pool.QueryRow(ctx, `UPDATE challenges SET attempts = attempts + 1
		WHERE id = $1 AND expires_at > $2 AND attempts < $3
		RETURNING id, user_id, purpose, code_hash, browser_hash, expires_at, attempts`, id, now, max).
		Scan(&c.ID, &c.UserID, &c.Purpose, &c.CodeHash, &c.BrowserHash, &c.ExpiresAt, &c.Attempts)
	c.ExpiresAt = c.ExpiresAt.UTC()
	return c, nf(err)
}

func (s *Store) ConsumeChallenge(ctx context.Context, id string, now time.Time, sess auth.Session) (bool, error) {
	ok := false
	err := s.tx(ctx, func(tx pgx.Tx) error {
		var uid, purpose string
		// A concurrent consumer blocks on this row lock, then finds it gone: exactly one wins.
		err := tx.QueryRow(ctx, `DELETE FROM challenges WHERE id = $1 AND expires_at > $2 RETURNING user_id, purpose`, id, now).Scan(&uid, &purpose)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM challenges WHERE user_id = $1 AND purpose = $2`, uid, purpose); err != nil {
			return err
		}
		if err := putSession(ctx, tx, sess); err != nil {
			return err
		}
		ok = true
		return nil
	})
	return ok && err == nil, err
}

func (s *Store) DeleteChallenge(ctx context.Context, id string) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM challenges WHERE id = $1`, id)
	return err
}

func (s *Store) DeleteUserChallenges(ctx context.Context, userID string) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM challenges WHERE user_id = $1`, userID)
	return err
}

// ---- OIDC state ----

func (s *Store) PutOIDCState(ctx context.Context, st auth.OIDCState) error {
	return s.tx(ctx, func(tx pgx.Tx) error {
		var epoch int64
		if err := tx.QueryRow(ctx, `SELECT epoch FROM auth_security_epoch WHERE singleton = true FOR SHARE`).Scan(&epoch); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `INSERT INTO oidc_states (state_hash, nonce, verifier, binding_hash, next, expires_at, security_epoch)
   VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (state_hash) DO UPDATE SET nonce = EXCLUDED.nonce, verifier = EXCLUDED.verifier, binding_hash = EXCLUDED.binding_hash, next = EXCLUDED.next, expires_at = EXCLUDED.expires_at, security_epoch = EXCLUDED.security_epoch`, st.StateHash, st.Nonce, st.Verifier, st.BindingHash, st.Next, st.ExpiresAt, epoch)
		return err
	})
}

func (s *Store) ConsumeOIDCState(ctx context.Context, stateHash string, now time.Time) (auth.OIDCState, error) {
	var st auth.OIDCState
	// Single DELETE ... RETURNING: concurrent callbacks serialize on the row; one sees it, the rest see none.
	err := s.pool.QueryRow(ctx, `DELETE FROM oidc_states WHERE state_hash = $1 AND expires_at > $2
		RETURNING state_hash, nonce, verifier, binding_hash, next, expires_at, COALESCE(security_epoch, 0)`, stateHash, now).
		Scan(&st.StateHash, &st.Nonce, &st.Verifier, &st.BindingHash, &st.Next, &st.ExpiresAt, &st.SecurityEpoch)
	if errors.Is(err, pgx.ErrNoRows) {
		// Expired states are also single-use: drop it so it cannot linger.
		_, derr := s.pool.Exec(ctx, `DELETE FROM oidc_states WHERE state_hash = $1`, stateHash)
		if derr != nil {
			return auth.OIDCState{}, derr
		}
		return auth.OIDCState{}, auth.ErrNotFound
	}
	st.ExpiresAt = st.ExpiresAt.UTC()
	return st, err
}

// ---- sessions ----

type execer interface {
	Exec(context.Context, string, ...any) (pgconn.CommandTag, error)
}

func putSession(ctx context.Context, q execer, s auth.Session) error {
	_, err := q.Exec(ctx, `INSERT INTO sessions (token_hash, user_id, created_at, expires_at, revoked, family_id) VALUES ($1,$2,$3,$4,$5,$1)`, s.TokenHash, s.UserID, s.CreatedAt, s.ExpiresAt, s.Revoked)
	if isUnique(err) {
		return auth.ErrConflict
	}
	return err
}

func (s *Store) CreateSession(ctx context.Context, sess auth.Session) error {
	return putSession(ctx, s.pool, sess)
}

func (s *Store) CreateSessionAtGeneration(ctx context.Context, sess auth.Session, generation int64) error {
	return s.tx(ctx, func(tx pgx.Tx) error {
		var id string
		if err := tx.QueryRow(ctx, `SELECT id FROM users WHERE id = $1 AND NOT disabled AND auth_generation = $2 FOR UPDATE`, sess.UserID, generation).Scan(&id); err != nil {
			return nf(err)
		}
		return putSession(ctx, tx, sess)
	})
}

// Admission locks the invitation through session insertion, serializing withdrawal and acceptance.
func (s *Store) AdmitGoogleUser(ctx context.Context, u auth.User, issuer, subject string, sess auth.Session, epoch int64, previous string, _ func() time.Time) error {
	if epoch <= 0 || sess.UserID != u.ID || u.Disabled {
		return auth.ErrNotFound
	}
	err := s.tx(ctx, func(tx pgx.Tx) error {
		// New accounts have last-change epoch zero; reject invalid/future epochs too.
		var current int64
		if err := tx.QueryRow(ctx, `SELECT epoch FROM auth_security_epoch WHERE singleton = true FOR SHARE`).Scan(&current); err != nil {
			return err
		}
		if epoch > current {
			return auth.ErrNotFound
		}
		// Lock old session owner before invitations, matching acceptance and rotation lock order.
		if previous != "" {
			if err := lockSessionOwner(ctx, tx, previous); err != nil {
				return err
			}
		}
		rows, err := tx.Query(ctx, `SELECT id FROM invitations WHERE email = $1 AND NOT revoked AND NOT accepted ORDER BY id FOR UPDATE`, u.Email)
		if err != nil {
			return err
		}
		var invitations []string
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				rows.Close()
				return err
			}
			invitations = append(invitations, id)
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			return err
		}
		if len(invitations) == 0 {
			return auth.ErrNotFound
		}
		if _, err := tx.Exec(ctx, insUser, u.ID, u.Email, u.EmailVerified, u.PasswordHash, u.Disabled); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO identities (issuer, subject, user_id) VALUES ($1,$2,$3)`, issuer, subject, u.ID); err != nil {
			return err
		}
		if err := putSession(ctx, tx, sess); err != nil {
			return err
		}
		if previous != "" {
			if err := revokeSessionFamily(ctx, tx, previous); err != nil {
				return err
			}
		}
		// Last potentially blocking writes are complete; use database wall time, not transaction time.
		var live bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM invitations WHERE id = ANY($1) AND NOT revoked AND NOT accepted AND expires_at > clock_timestamp())`, invitations).Scan(&live); err != nil {
			return err
		}
		if !live {
			return auth.ErrNotFound
		}
		return nil
	})
	if isUnique(err) {
		return auth.ErrConflict
	}
	return err
}

// AttachGoogleIdentity links a verified Google identity to an existing enabled user who already
// holds an active membership. Lock order: global epoch, user, sessions.
func (s *Store) AttachGoogleIdentity(ctx context.Context, userID, issuer, subject string, sess auth.Session, generation, epoch int64) error {
	if epoch <= 0 || sess.UserID != userID {
		return auth.ErrNotFound
	}
	err := s.tx(ctx, func(tx pgx.Tx) error {
		var current int64
		if err := tx.QueryRow(ctx, `SELECT epoch FROM auth_security_epoch WHERE singleton = true FOR SHARE`).Scan(&current); err != nil {
			return err
		}
		if epoch > current {
			return auth.ErrNotFound
		}
		var id string
		err := tx.QueryRow(ctx, `SELECT u.id FROM users u
			WHERE u.id = $1 AND NOT u.disabled AND u.email_verified AND u.auth_generation = $2
			  AND u.security_epoch <= $3
			  AND EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id AND m.active)
			FOR UPDATE`, userID, generation, epoch).Scan(&id)
		if err != nil {
			return nf(err)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO identities (issuer, subject, user_id) VALUES ($1,$2,$3)`, issuer, subject, userID); err != nil {
			return err
		}
		return putSession(ctx, tx, sess)
	})
	if isUnique(err) {
		return auth.ErrConflict
	}
	return err
}

func (s *Store) CreateGoogleSession(ctx context.Context, sess auth.Session, generation, epoch int64) error {
	if epoch <= 0 {
		return auth.ErrNotFound
	}
	return s.tx(ctx, func(tx pgx.Tx) error {
		var id string
		if err := tx.QueryRow(ctx, `SELECT id FROM users WHERE id = $1 AND NOT disabled AND auth_generation = $2 AND security_epoch <= $3 FOR UPDATE`, sess.UserID, generation, epoch).Scan(&id); err != nil {
			return nf(err)
		}
		return putSession(ctx, tx, sess)
	})
}

func lockEnabledUser(ctx context.Context, tx pgx.Tx, userID string) error {
	var id string
	return nf(tx.QueryRow(ctx, `SELECT id FROM users WHERE id = $1 AND NOT disabled FOR UPDATE`, userID).Scan(&id))
}

func rotateSession(ctx context.Context, tx pgx.Tx, oldHash, userID, newHash string, now time.Time) error {
	var created, expires time.Time
	var family string
	err := tx.QueryRow(ctx, `UPDATE sessions SET revoked = true
  WHERE token_hash = $1 AND user_id = $2 AND NOT revoked AND expires_at > $3 AND created_at > $4
  RETURNING created_at, expires_at, family_id`, oldHash, userID, now, now.Add(-auth.SessionTTL)).Scan(&created, &expires, &family)
	if err != nil {
		return nf(err)
	}
	_, err = tx.Exec(ctx, `INSERT INTO sessions (token_hash, user_id, created_at, expires_at, revoked, family_id) VALUES ($1,$2,$3,$4,false,$5)`, newHash, userID, created, expires, family)
	return err
}

func (s *Store) RotateSession(ctx context.Context, oldHash, userID, newHash string, now time.Time) error {
	err := s.tx(ctx, func(tx pgx.Tx) error {
		if err := lockEnabledUser(ctx, tx, userID); err != nil {
			return err
		}
		return rotateSession(ctx, tx, oldHash, userID, newHash, now)
	})
	if isUnique(err) {
		return auth.ErrConflict
	}
	return err
}

func (s *Store) SessionByHash(ctx context.Context, tokenHash string) (auth.Session, error) {
	var x auth.Session
	err := s.pool.QueryRow(ctx, `SELECT token_hash, user_id, created_at, expires_at, revoked FROM sessions WHERE token_hash = $1`, tokenHash).
		Scan(&x.TokenHash, &x.UserID, &x.CreatedAt, &x.ExpiresAt, &x.Revoked)
	x.CreatedAt, x.ExpiresAt = x.CreatedAt.UTC(), x.ExpiresAt.UTC()
	return x, nf(err)
}

func lockSessionOwner(ctx context.Context, tx pgx.Tx, tokenHash string) error {
	var uid string
	err := tx.QueryRow(ctx, `SELECT user_id FROM sessions WHERE token_hash = $1`, tokenHash).Scan(&uid)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `SELECT id FROM users WHERE id = $1 FOR UPDATE`, uid)
	return err
}

func revokeSessionFamily(ctx context.Context, tx pgx.Tx, tokenHash string) error {
	_, err := tx.Exec(ctx, `UPDATE sessions SET revoked = true WHERE family_id = (SELECT family_id FROM sessions WHERE token_hash = $1)`, tokenHash)
	return err
}

func (s *Store) RevokeSession(ctx context.Context, tokenHash string) error {
	return s.tx(ctx, func(tx pgx.Tx) error {
		if err := lockSessionOwner(ctx, tx, tokenHash); err != nil {
			return err
		}
		return revokeSessionFamily(ctx, tx, tokenHash)
	})
}

func (s *Store) RevokeUserSessions(ctx context.Context, userID string) error {
	_, err := s.pool.Exec(ctx, `UPDATE sessions SET revoked = true WHERE user_id = $1`, userID)
	return err
}

// ---- rate limits ----

func (s *Store) RateHit(ctx context.Context, key string, window time.Duration, now time.Time) (int, time.Time, error) {
	var n int
	var end time.Time
	// One upsert statement: the row lock makes concurrent hits count exactly once each.
	err := s.pool.QueryRow(ctx, `INSERT INTO rate_limits AS r (key, n, window_end) VALUES ($1, 1, $2::timestamptz + $3::interval)
		ON CONFLICT (key) DO UPDATE SET
		  n = CASE WHEN r.window_end <= $2 THEN 1 ELSE r.n + 1 END,
		  window_end = CASE WHEN r.window_end <= $2 THEN $2::timestamptz + $3::interval ELSE r.window_end END
		RETURNING n, window_end`, key, now, window).Scan(&n, &end)
	return n, end.UTC(), err
}

// ---- memberships ----

func (s *Store) CreateMembership(ctx context.Context, m auth.Membership) error {
	_, err := s.pool.Exec(ctx, `INSERT INTO memberships (user_id, tenant_id, role, active) VALUES ($1,$2,$3,$4)`, m.UserID, m.TenantID, m.Role, m.Active)
	if isUnique(err) {
		return auth.ErrConflict
	}
	return err
}

func (s *Store) RemoveMembership(ctx context.Context, userID, tenantID string) error {
	_, err := s.pool.Exec(ctx, `UPDATE memberships SET active = false WHERE user_id = $1 AND tenant_id = $2`, userID, tenantID)
	return err
}

func (s *Store) Membership(ctx context.Context, userID, tenantID string) (auth.Membership, error) {
	var m auth.Membership
	err := s.pool.QueryRow(ctx, `SELECT user_id, tenant_id, role, active FROM memberships WHERE user_id = $1 AND tenant_id = $2`, userID, tenantID).
		Scan(&m.UserID, &m.TenantID, &m.Role, &m.Active)
	return m, nf(err)
}

func (s *Store) Memberships(ctx context.Context, userID string) ([]auth.Membership, error) {
	rows, err := s.pool.Query(ctx, `SELECT user_id, tenant_id, role, active FROM memberships WHERE user_id = $1 AND active ORDER BY tenant_id`, userID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (m auth.Membership, err error) {
		err = r.Scan(&m.UserID, &m.TenantID, &m.Role, &m.Active)
		return
	})
}

func (s *Store) ListMembers(ctx context.Context, tenantID string) ([]auth.MemberInfo, error) {
	rows, err := s.pool.Query(ctx, `SELECT m.user_id, u.email, m.role, m.active
		FROM memberships m JOIN users u ON u.id = m.user_id
		WHERE m.tenant_id = $1 AND m.active ORDER BY u.email, m.user_id`, tenantID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (m auth.MemberInfo, err error) {
		err = r.Scan(&m.UserID, &m.Email, &m.Role, &m.Active)
		return
	})
}

// lockTargetAdminCount locks the tenant's memberships in a deterministic order under one
// transaction, so concurrent demotions or removals cannot both see two active admins.
func lockTargetAdminCount(ctx context.Context, tx pgx.Tx, tenantID, userID string) (auth.Membership, int, error) {
	rows, err := tx.Query(ctx, `SELECT user_id, tenant_id, role, active FROM memberships
		WHERE tenant_id = $1 ORDER BY user_id FOR UPDATE`, tenantID)
	if err != nil {
		return auth.Membership{}, 0, err
	}
	members, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (m auth.Membership, err error) {
		err = r.Scan(&m.UserID, &m.TenantID, &m.Role, &m.Active)
		return
	})
	if err != nil {
		return auth.Membership{}, 0, err
	}
	admins := 0
	var target auth.Membership
	found := false
	for _, m := range members {
		if m.Active && m.Role == auth.RoleAdmin {
			admins++
		}
		if m.UserID == userID {
			target, found = m, true
		}
	}
	if !found || !target.Active {
		return auth.Membership{}, admins, auth.ErrNotFound
	}
	return target, admins, nil
}

func (s *Store) SetMemberRole(ctx context.Context, tenantID, userID, role string) error {
	return s.tx(ctx, func(tx pgx.Tx) error {
		mb, admins, err := lockTargetAdminCount(ctx, tx, tenantID, userID)
		if err != nil {
			return err
		}
		if mb.Role == role {
			return nil
		}
		if mb.Role == auth.RoleAdmin && role != auth.RoleAdmin && admins == 1 {
			return auth.ErrLastAdmin
		}
		_, err = tx.Exec(ctx, `UPDATE memberships SET role = $3 WHERE tenant_id = $1 AND user_id = $2`, tenantID, userID, role)
		return err
	})
}

func (s *Store) DeactivateMember(ctx context.Context, tenantID, userID string) error {
	return s.tx(ctx, func(tx pgx.Tx) error {
		mb, admins, err := lockTargetAdminCount(ctx, tx, tenantID, userID)
		if err != nil {
			return err
		}
		if mb.Role == auth.RoleAdmin && admins == 1 {
			return auth.ErrLastAdmin
		}
		_, err = tx.Exec(ctx, `UPDATE memberships SET active = false WHERE tenant_id = $1 AND user_id = $2`, tenantID, userID)
		return err
	})
}

// ---- invitations ----

const invCols = `id, tenant_id, email, role, created_by, expires_at, revoked, accepted`

func scanInv(r pgx.Row) (i auth.Invitation, err error) {
	err = r.Scan(&i.ID, &i.TenantID, &i.Email, &i.Role, &i.CreatedBy, &i.ExpiresAt, &i.Revoked, &i.Accepted)
	i.ExpiresAt = i.ExpiresAt.UTC()
	return
}

func (s *Store) CreateInvitation(ctx context.Context, i auth.Invitation) error {
	_, err := s.pool.Exec(ctx, `INSERT INTO invitations (`+invCols+`) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
		i.ID, i.TenantID, i.Email, i.Role, i.CreatedBy, i.ExpiresAt, i.Revoked, i.Accepted)
	if isUnique(err) {
		return auth.ErrConflict
	}
	return err
}

func (s *Store) InvitationByID(ctx context.Context, id string) (auth.Invitation, error) {
	i, err := scanInv(s.pool.QueryRow(ctx, `SELECT `+invCols+` FROM invitations WHERE id = $1`, id))
	return i, nf(err)
}

func (s *Store) RevokeInvitation(ctx context.Context, id string) error {
	return s.updateUser(ctx, `UPDATE invitations SET revoked = true WHERE id = $1`, id)
}

func (s *Store) PendingInvitations(ctx context.Context, email string, now time.Time) ([]auth.Invitation, error) {
	rows, err := s.pool.Query(ctx, `SELECT `+invCols+` FROM invitations WHERE email = $1 AND NOT revoked AND NOT accepted AND expires_at > $2 ORDER BY id`, email, now)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (auth.Invitation, error) { return scanInv(r) })
}

func (s *Store) PendingTenantInvitations(ctx context.Context, tenantID string, now time.Time) ([]auth.Invitation, error) {
	rows, err := s.pool.Query(ctx, `SELECT `+invCols+` FROM invitations WHERE tenant_id = $1 AND NOT revoked AND NOT accepted AND expires_at > $2 ORDER BY id`, tenantID, now)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (auth.Invitation, error) { return scanInv(r) })
}

func acceptInvitation(ctx context.Context, tx pgx.Tx, id, userID string, now time.Time) (auth.Membership, error) {
	var mb auth.Membership
	// User first, then invitation: same order as password changes and rotations.
	var email string
	var verified, disabled bool
	if err := tx.QueryRow(ctx, `SELECT email, email_verified, disabled FROM users WHERE id = $1 FOR UPDATE`, userID).Scan(&email, &verified, &disabled); err != nil {
		return mb, nf(err)
	}
	inv, err := scanInv(tx.QueryRow(ctx, `SELECT `+invCols+` FROM invitations WHERE id = $1 FOR UPDATE`, id))
	if err != nil {
		return mb, nf(err)
	}
	if disabled || !verified || inv.Email != email || inv.Revoked || inv.Accepted || !now.Before(inv.ExpiresAt) {
		return mb, auth.ErrNotFound
	}
	err = tx.QueryRow(ctx, `INSERT INTO memberships AS m (user_id, tenant_id, role, active) VALUES ($1,$2,$3,true)
  ON CONFLICT (user_id, tenant_id) DO UPDATE SET role = EXCLUDED.role, active = true WHERE NOT m.active
  RETURNING user_id, tenant_id, role, active`, userID, inv.TenantID, inv.Role).Scan(&mb.UserID, &mb.TenantID, &mb.Role, &mb.Active)
	if errors.Is(err, pgx.ErrNoRows) {
		return mb, auth.ErrAlreadyMember
	}
	if err != nil {
		return mb, err
	}
	_, err = tx.Exec(ctx, `UPDATE invitations SET accepted = true WHERE id = $1`, id)
	return mb, err
}

func (s *Store) AcceptInvitation(ctx context.Context, id, userID string, now time.Time) (auth.Membership, error) {
	var mb auth.Membership
	err := s.tx(ctx, func(tx pgx.Tx) error { var err error; mb, err = acceptInvitation(ctx, tx, id, userID, now); return err })
	if err != nil {
		return auth.Membership{}, err
	}
	return mb, nil
}

func (s *Store) AcceptInvitationAndRotate(ctx context.Context, id, userID, oldHash, newHash string, now time.Time) (auth.Membership, error) {
	var mb auth.Membership
	err := s.tx(ctx, func(tx pgx.Tx) error {
		if err := lockEnabledUser(ctx, tx, userID); err != nil {
			if errors.Is(err, auth.ErrNotFound) {
				return auth.ErrUnauthenticatedSession
			}
			return err
		}
		if err := rotateSession(ctx, tx, oldHash, userID, newHash, now); err != nil {
			if errors.Is(err, auth.ErrNotFound) {
				return auth.ErrUnauthenticatedSession
			}
			return err
		}
		var err error
		mb, err = acceptInvitation(ctx, tx, id, userID, now)
		return err
	})
	if isUnique(err) {
		return auth.Membership{}, auth.ErrConflict
	}
	if err != nil {
		return auth.Membership{}, err
	}
	return mb, nil
}

// ---- audit ----

func (s *Store) AppendAudit(ctx context.Context, e auth.AuditEvent) error {
	_, err := s.pool.Exec(ctx, `INSERT INTO audit (at, actor, action, target) VALUES ($1,$2,$3,$4)`, e.At, e.Actor, e.Action, e.Target)
	return err
}

// ---- TTL eviction ----

// Evict deletes rows that can never be read again: elapsed rate windows, expired OIDC states and
// challenges, sessions expired for over a day, and companies deleted over 30 days ago (their
// owner can restore them inside that window). Idempotent and safe to run on every instance.
func (s *Store) Evict(ctx context.Context, now time.Time) error {
	for _, q := range []string{
		`DELETE FROM rate_limits WHERE window_end <= $1`,
		`DELETE FROM oidc_states WHERE expires_at <= $1`,
		`DELETE FROM challenges WHERE expires_at <= $1`,
		`DELETE FROM sessions WHERE expires_at <= $1::timestamptz - interval '1 day'`,
		`DELETE FROM companies WHERE deleted_at IS NOT NULL AND deleted_at <= $1::timestamptz - interval '30 days'`,
	} {
		if _, err := s.pool.Exec(ctx, q, now); err != nil {
			return err
		}
	}
	return nil
}

// RunEviction calls Evict every interval until ctx ends.
func (s *Store) RunEviction(ctx context.Context, interval time.Duration, onErr func(error)) {
	t := time.NewTicker(interval)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			if err := s.Evict(ctx, time.Now()); err != nil && ctx.Err() == nil && onErr != nil {
				onErr(err)
			}
		}
	}
}
