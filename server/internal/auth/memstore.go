package auth

import (
	"context"
	"fmt"
	"sort"
	"strings"
	"sync"
	"time"
)

// MemStore is the in-memory Store for tests. One mutex gives every method transaction semantics.
// Expired rate windows and OIDC states are evicted on write; Postgres needs a TTL job or index.
type MemStore struct {
	mu sync.Mutex
	// FailOn, when set, is called with the method name and its error aborts that call (fault injection).
	FailOn func(op string) error

	users  map[string]User
	email  map[string]string
	ident  map[string]string
	chal   map[string]Challenge
	states map[string]OIDCState
	sess   map[string]Session
	rate   map[string]rateWin
	mem    map[string]Membership
	inv    map[string]Invitation
	audit  []AuditEvent
}

type rateWin struct {
	n   int
	end time.Time
}

func NewMemStore() *MemStore {
	return &MemStore{users: map[string]User{}, email: map[string]string{}, ident: map[string]string{},
		chal: map[string]Challenge{}, states: map[string]OIDCState{}, sess: map[string]Session{},
		rate: map[string]rateWin{}, mem: map[string]Membership{}, inv: map[string]Invitation{}}
}

func (m *MemStore) fail(op string) error {
	if m.FailOn != nil {
		return m.FailOn(op)
	}
	return nil
}

func (m *MemStore) UserByID(_ context.Context, id string) (User, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("UserByID"); err != nil {
		return User{}, err
	}
	u, ok := m.users[id]
	if !ok {
		return User{}, ErrNotFound
	}
	return u, nil
}

func (m *MemStore) UserByEmail(_ context.Context, email string) (User, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("UserByEmail"); err != nil {
		return User{}, err
	}
	id, ok := m.email[email]
	if !ok {
		return User{}, ErrNotFound
	}
	return m.users[id], nil
}

func (m *MemStore) UserByIdentity(_ context.Context, iss, sub string) (User, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("UserByIdentity"); err != nil {
		return User{}, err
	}
	id, ok := m.ident[iss+"\x00"+sub]
	if !ok {
		return User{}, ErrNotFound
	}
	return m.users[id], nil
}

func (m *MemStore) createUser(u User) error {
	if _, ok := m.users[u.ID]; ok {
		return ErrConflict
	}
	if _, ok := m.email[u.Email]; ok {
		return ErrConflict
	}
	m.users[u.ID] = u
	m.email[u.Email] = u.ID
	return nil
}

func (m *MemStore) CreateUser(_ context.Context, u User) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("CreateUser"); err != nil {
		return err
	}
	return m.createUser(u)
}

func (m *MemStore) CreateUserWithIdentity(_ context.Context, u User, iss, sub string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("CreateUserWithIdentity"); err != nil {
		return err
	}
	k := iss + "\x00" + sub
	if _, ok := m.ident[k]; ok {
		return ErrConflict
	}
	if err := m.createUser(u); err != nil {
		return err
	}
	m.ident[k] = u.ID
	return nil
}

func (m *MemStore) SetPasswordHash(_ context.Context, id, hash string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("SetPasswordHash"); err != nil {
		return err
	}
	u, ok := m.users[id]
	if !ok {
		return ErrNotFound
	}
	u.PasswordHash = hash
	m.users[id] = u
	return nil
}

func (m *MemStore) SetDisabled(_ context.Context, id string, d bool) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("SetDisabled"); err != nil {
		return err
	}
	u, ok := m.users[id]
	if !ok {
		return ErrNotFound
	}
	u.Disabled = d
	m.users[id] = u
	return nil
}

func (m *MemStore) PutChallenge(_ context.Context, c Challenge) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("PutChallenge"); err != nil {
		return err
	}
	for id, o := range m.chal {
		if o.UserID == c.UserID && o.Purpose == c.Purpose {
			delete(m.chal, id)
		}
	}
	m.chal[c.ID] = c
	return nil
}

func (m *MemStore) BeginChallengeAttempt(_ context.Context, id string, now time.Time, max int) (Challenge, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("BeginChallengeAttempt"); err != nil {
		return Challenge{}, err
	}
	c, ok := m.chal[id]
	if !ok {
		return Challenge{}, ErrNotFound
	}
	if !now.Before(c.ExpiresAt) || c.Attempts >= max {
		// Not deleted on exhaustion: an in-flight attempt that started within budget may still win.
		return Challenge{}, ErrNotFound
	}
	c.Attempts++
	m.chal[id] = c
	return c, nil
}

func (m *MemStore) ConsumeChallenge(_ context.Context, id string, now time.Time, s Session) (bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("ConsumeChallenge"); err != nil {
		return false, err
	}
	c, ok := m.chal[id]
	if !ok || !now.Before(c.ExpiresAt) {
		return false, nil
	}
	for oid, o := range m.chal {
		if o.UserID == c.UserID && o.Purpose == c.Purpose {
			delete(m.chal, oid)
		}
	}
	m.sess[s.TokenHash] = s
	return true, nil
}

func (m *MemStore) DeleteChallenge(_ context.Context, id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("DeleteChallenge"); err != nil {
		return err
	}
	delete(m.chal, id)
	return nil
}

func (m *MemStore) DeleteUserChallenges(_ context.Context, userID string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("DeleteUserChallenges"); err != nil {
		return err
	}
	for id, c := range m.chal {
		if c.UserID == userID {
			delete(m.chal, id)
		}
	}
	return nil
}

func (m *MemStore) PutOIDCState(_ context.Context, st OIDCState) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("PutOIDCState"); err != nil {
		return err
	}
	// Abandoned logins never come back to consume their state; the store has no clock, so the
	// new state's own issue time is unknown. Entries expired relative to the newest expiry minus the
	// TTL are dead.
	cut := st.ExpiresAt.Add(-StateTTL)
	for h, o := range m.states {
		if !cut.Before(o.ExpiresAt) {
			delete(m.states, h)
		}
	}
	m.states[st.StateHash] = st
	return nil
}

func (m *MemStore) ConsumeOIDCState(_ context.Context, h string, now time.Time) (OIDCState, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("ConsumeOIDCState"); err != nil {
		return OIDCState{}, err
	}
	st, ok := m.states[h]
	delete(m.states, h)
	if !ok || !now.Before(st.ExpiresAt) {
		return OIDCState{}, ErrNotFound
	}
	return st, nil
}

func (m *MemStore) CreateSession(_ context.Context, s Session) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("CreateSession"); err != nil {
		return err
	}
	m.sess[s.TokenHash] = s
	return nil
}

func (m *MemStore) SessionByHash(_ context.Context, h string) (Session, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("SessionByHash"); err != nil {
		return Session{}, err
	}
	s, ok := m.sess[h]
	if !ok {
		return Session{}, ErrNotFound
	}
	return s, nil
}

func (m *MemStore) RevokeSession(_ context.Context, h string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("RevokeSession"); err != nil {
		return err
	}
	if s, ok := m.sess[h]; ok {
		s.Revoked = true
		m.sess[h] = s
	}
	return nil
}

func (m *MemStore) RevokeUserSessions(_ context.Context, uid string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("RevokeUserSessions"); err != nil {
		return err
	}
	for h, s := range m.sess {
		if s.UserID == uid {
			s.Revoked = true
			m.sess[h] = s
		}
	}
	return nil
}

func (m *MemStore) RateHit(_ context.Context, key string, window time.Duration, now time.Time) (int, time.Time, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("RateHit"); err != nil {
		return 0, time.Time{}, err
	}
	for k, o := range m.rate {
		if !now.Before(o.end) {
			delete(m.rate, k)
		}
	}
	w, ok := m.rate[key]
	if !ok || !now.Before(w.end) {
		w = rateWin{end: now.Add(window)}
	}
	w.n++
	m.rate[key] = w
	return w.n, w.end, nil
}

func memKey(u, t string) string { return u + "\x00" + t }

func (m *MemStore) CreateMembership(_ context.Context, mb Membership) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("CreateMembership"); err != nil {
		return err
	}
	if _, ok := m.mem[memKey(mb.UserID, mb.TenantID)]; ok {
		return ErrConflict
	}
	m.mem[memKey(mb.UserID, mb.TenantID)] = mb
	return nil
}

func (m *MemStore) RemoveMembership(_ context.Context, u, t string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("RemoveMembership"); err != nil {
		return err
	}
	if mb, ok := m.mem[memKey(u, t)]; ok {
		mb.Active = false
		m.mem[memKey(u, t)] = mb
	}
	return nil
}

func (m *MemStore) Membership(_ context.Context, u, t string) (Membership, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("Membership"); err != nil {
		return Membership{}, err
	}
	mb, ok := m.mem[memKey(u, t)]
	if !ok {
		return Membership{}, ErrNotFound
	}
	return mb, nil
}

func (m *MemStore) Memberships(_ context.Context, u string) ([]Membership, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("Memberships"); err != nil {
		return nil, err
	}
	var out []Membership
	for _, mb := range m.mem {
		if mb.UserID == u && mb.Active {
			out = append(out, mb)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].TenantID < out[j].TenantID })
	return out, nil
}

func (m *MemStore) CreateInvitation(_ context.Context, inv Invitation) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("CreateInvitation"); err != nil {
		return err
	}
	if _, ok := m.inv[inv.ID]; ok {
		return ErrConflict
	}
	m.inv[inv.ID] = inv
	return nil
}

func (m *MemStore) InvitationByID(_ context.Context, id string) (Invitation, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("InvitationByID"); err != nil {
		return Invitation{}, err
	}
	inv, ok := m.inv[id]
	if !ok {
		return Invitation{}, ErrNotFound
	}
	return inv, nil
}

func (m *MemStore) RevokeInvitation(_ context.Context, id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("RevokeInvitation"); err != nil {
		return err
	}
	inv, ok := m.inv[id]
	if !ok {
		return ErrNotFound
	}
	inv.Revoked = true
	m.inv[id] = inv
	return nil
}

func live(inv Invitation, now time.Time) bool {
	return !inv.Revoked && !inv.Accepted && now.Before(inv.ExpiresAt)
}

func (m *MemStore) PendingInvitations(_ context.Context, email string, now time.Time) ([]Invitation, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("PendingInvitations"); err != nil {
		return nil, err
	}
	var out []Invitation
	for _, inv := range m.inv {
		if inv.Email == email && live(inv, now) {
			out = append(out, inv)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out, nil
}

func (m *MemStore) AcceptInvitation(_ context.Context, id, uid string, now time.Time) (Membership, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("AcceptInvitation"); err != nil {
		return Membership{}, err
	}
	u, ok := m.users[uid]
	inv, iok := m.inv[id]
	if !ok || !iok || u.Disabled || !u.EmailVerified || inv.Email != u.Email || !live(inv, now) {
		return Membership{}, ErrNotFound
	}
	k := memKey(uid, inv.TenantID)
	if ex, ok := m.mem[k]; ok && ex.Active {
		return Membership{}, ErrAlreadyMember
	}
	mb := Membership{UserID: uid, TenantID: inv.TenantID, Role: inv.Role, Active: true}
	m.mem[k] = mb
	inv.Accepted = true
	m.inv[id] = inv
	return mb, nil
}

func (m *MemStore) AppendAudit(_ context.Context, e AuditEvent) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("AppendAudit"); err != nil {
		return err
	}
	m.audit = append(m.audit, e)
	return nil
}

// Test inspection helpers.

func (m *MemStore) Audit() []AuditEvent {
	m.mu.Lock()
	defer m.mu.Unlock()
	return append([]AuditEvent(nil), m.audit...)
}

func (m *MemStore) LiveSessions(userID string) int {
	m.mu.Lock()
	defer m.mu.Unlock()
	n := 0
	for _, s := range m.sess {
		if s.UserID == userID && !s.Revoked {
			n++
		}
	}
	return n
}

func (m *MemStore) Challenges() []Challenge {
	m.mu.Lock()
	defer m.mu.Unlock()
	var out []Challenge
	for _, c := range m.chal {
		out = append(out, c)
	}
	return out
}

// Dump renders every persisted record so tests can scan for raw secrets.
func (m *MemStore) Dump() string {
	m.mu.Lock()
	defer m.mu.Unlock()
	var b strings.Builder
	fmt.Fprintf(&b, "%+v\n%+v\n%+v\n%+v\n%+v\n%+v\n%+v\n", m.users, m.chal, m.states, m.sess, m.mem, m.inv, m.audit)
	return b.String()
}

func (m *MemStore) RateKeys() []string {
	m.mu.Lock()
	defer m.mu.Unlock()
	var out []string
	for k := range m.rate {
		out = append(out, k)
	}
	return out
}

func (m *MemStore) OIDCStateCount() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return len(m.states)
}

func (m *MemStore) SessionCount() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return len(m.sess)
}
