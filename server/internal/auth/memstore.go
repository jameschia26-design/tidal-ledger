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

	epoch   int64
	changed map[string]int64
	users   map[string]User
	email   map[string]string
	ident   map[string]string
	chal    map[string]Challenge
	states  map[string]OIDCState
	sess    map[string]Session
	family  map[string]string
	rate    map[string]rateWin
	mem     map[string]Membership
	inv     map[string]Invitation
	audit   []AuditEvent
}

type rateWin struct {
	n   int
	end time.Time
}

func NewMemStore() *MemStore {
	return &MemStore{epoch: 1, changed: map[string]int64{}, users: map[string]User{}, email: map[string]string{}, ident: map[string]string{},
		chal: map[string]Challenge{}, states: map[string]OIDCState{}, sess: map[string]Session{}, family: map[string]string{},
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
	m.epoch++
	m.changed[id] = m.epoch
	u.PasswordHash = hash
	u.AuthGeneration++
	m.users[id] = u
	for h, sess := range m.sess {
		if sess.UserID == id {
			sess.Revoked = true
			m.sess[h] = sess
		}
	}
	for key, c := range m.chal {
		if c.UserID == id {
			delete(m.chal, key)
		}
	}
	return nil
}

func (m *MemStore) ChangePassword(_ context.Context, id, hash string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("ChangePassword"); err != nil {
		return err
	}
	u, ok := m.users[id]
	if !ok {
		return ErrNotFound
	}
	m.epoch++
	m.changed[id] = m.epoch
	u.PasswordHash = hash
	u.AuthGeneration++
	m.users[id] = u
	for h, s := range m.sess {
		if s.UserID == id {
			s.Revoked = true
			m.sess[h] = s
		}
	}
	for key, c := range m.chal {
		if c.UserID == id {
			delete(m.chal, key)
		}
	}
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
	if u.Disabled != d {
		m.epoch++
		m.changed[id] = m.epoch
		u.AuthGeneration++
	}
	u.Disabled = d
	m.users[id] = u
	if d {
		for h, sess := range m.sess {
			if sess.UserID == id {
				sess.Revoked = true
				m.sess[h] = sess
			}
		}
		for key, c := range m.chal {
			if c.UserID == id {
				delete(m.chal, key)
			}
		}
	}
	return nil
}

func (m *MemStore) PutChallenge(_ context.Context, c Challenge) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("PutChallenge"); err != nil {
		return err
	}
	m.putChallenge(c)
	return nil
}

func (m *MemStore) PutPasswordChallenge(_ context.Context, c Challenge, hash string, generation int64) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("PutPasswordChallenge"); err != nil {
		return err
	}
	u, ok := m.users[c.UserID]
	if !ok || u.Disabled || u.PasswordHash != hash || hash == "" || u.AuthGeneration != generation {
		return ErrNotFound
	}
	m.putChallenge(c)
	return nil
}

func (m *MemStore) putChallenge(c Challenge) {
	for id, o := range m.chal {
		if o.UserID == c.UserID && o.Purpose == c.Purpose {
			delete(m.chal, id)
		}
	}
	m.chal[c.ID] = c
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
	if _, exists := m.sess[s.TokenHash]; exists {
		return false, ErrConflict
	}
	for oid, o := range m.chal {
		if o.UserID == c.UserID && o.Purpose == c.Purpose {
			delete(m.chal, oid)
		}
	}
	m.sess[s.TokenHash] = s
	m.family[s.TokenHash] = s.TokenHash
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
	st.SecurityEpoch = m.epoch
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
	if _, exists := m.sess[s.TokenHash]; exists {
		return ErrConflict
	}
	m.sess[s.TokenHash] = s
	m.family[s.TokenHash] = s.TokenHash
	return nil
}

func (m *MemStore) CreateSessionAtGeneration(_ context.Context, s Session, generation int64) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("CreateSession"); err != nil {
		return err
	}
	u, ok := m.users[s.UserID]
	if !ok || u.Disabled || u.AuthGeneration != generation {
		return ErrNotFound
	}
	if _, exists := m.sess[s.TokenHash]; exists {
		return ErrConflict
	}
	m.sess[s.TokenHash] = s
	m.family[s.TokenHash] = s.TokenHash
	return nil
}

func (m *MemStore) AdmitGoogleUser(_ context.Context, u User, issuer, subject string, sess Session, epoch int64, previous string, now func() time.Time) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("AdmitGoogleUser"); err != nil {
		return err
	}
	if epoch <= 0 || epoch > m.epoch || sess.UserID != u.ID || u.Disabled {
		return ErrNotFound
	}
	if err := m.fail("PendingInvitations"); err != nil {
		return err
	}
	invited := false
	current := now()
	for _, inv := range m.inv {
		if inv.Email == u.Email && live(inv, current) {
			invited = true
			break
		}
	}
	if !invited {
		return ErrNotFound
	}
	if err := m.fail("CreateUserWithIdentity"); err != nil {
		return err
	}
	if _, ok := m.ident[issuer+"\x00"+subject]; ok {
		return ErrConflict
	}
	if _, ok := m.users[u.ID]; ok {
		return ErrConflict
	}
	if _, ok := m.email[u.Email]; ok {
		return ErrConflict
	}
	if err := m.fail("CreateSession"); err != nil {
		return err
	}
	if _, ok := m.sess[sess.TokenHash]; ok {
		return ErrConflict
	}
	if previous != "" {
		if err := m.fail("RevokeSession"); err != nil {
			return err
		}
		if family, ok := m.family[previous]; ok {
			for key, old := range m.sess {
				if m.family[key] == family {
					old.Revoked = true
					m.sess[key] = old
				}
			}
		}
	}
	m.users[u.ID] = u
	m.email[u.Email] = u.ID
	m.ident[issuer+"\x00"+subject] = u.ID
	m.sess[sess.TokenHash] = sess
	m.family[sess.TokenHash] = sess.TokenHash
	return nil
}

func (m *MemStore) AttachGoogleIdentity(_ context.Context, userID, issuer, subject string, sess Session, generation, epoch int64) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("AttachGoogleIdentity"); err != nil {
		return err
	}
	if epoch <= 0 || sess.UserID != userID || m.changed[userID] > epoch {
		return ErrNotFound
	}
	u, ok := m.users[userID]
	if !ok || u.Disabled || !u.EmailVerified || u.AuthGeneration != generation {
		return ErrNotFound
	}
	active := false
	for _, mb := range m.mem {
		if mb.UserID == userID && mb.Active {
			active = true
			break
		}
	}
	if !active {
		return ErrNotFound
	}
	key := issuer + "\x00" + subject
	if _, exists := m.ident[key]; exists {
		return ErrConflict
	}
	if _, exists := m.sess[sess.TokenHash]; exists {
		return ErrConflict
	}
	m.ident[key] = userID
	m.sess[sess.TokenHash] = sess
	m.family[sess.TokenHash] = sess.TokenHash
	return nil
}

func (m *MemStore) CreateGoogleSession(_ context.Context, s Session, generation, epoch int64) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("CreateSession"); err != nil {
		return err
	}
	u, ok := m.users[s.UserID]
	if !ok || u.Disabled || u.AuthGeneration != generation || epoch <= 0 || m.changed[s.UserID] > epoch {
		return ErrNotFound
	}
	if _, exists := m.sess[s.TokenHash]; exists {
		return ErrConflict
	}
	m.sess[s.TokenHash] = s
	m.family[s.TokenHash] = s.TokenHash
	return nil
}

func (m *MemStore) RotateSession(_ context.Context, oldHash, userID, newHash string, now time.Time) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("RotateSession"); err != nil {
		return err
	}
	return m.rotateSession(oldHash, userID, newHash, now)
}

func (m *MemStore) rotateSession(oldHash, userID, newHash string, now time.Time) error {
	u, ok := m.users[userID]
	old, found := m.sess[oldHash]
	if !ok || u.Disabled || !found || old.UserID != userID || old.Revoked || !now.Before(old.ExpiresAt) || now.Sub(old.CreatedAt) >= SessionTTL {
		return ErrNotFound
	}
	if _, exists := m.sess[newHash]; exists {
		return ErrConflict
	}
	old.Revoked = true
	m.sess[oldHash] = old
	old.TokenHash, old.Revoked = newHash, false
	m.sess[newHash] = old
	m.family[newHash] = m.family[oldHash]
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
	if family, ok := m.family[h]; ok {
		for key, s := range m.sess {
			if m.family[key] == family {
				s.Revoked = true
				m.sess[key] = s
			}
		}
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

func (m *MemStore) ListMembers(_ context.Context, t string) ([]MemberInfo, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("ListMembers"); err != nil {
		return nil, err
	}
	var out []MemberInfo
	for _, mb := range m.mem {
		if mb.TenantID == t && mb.Active {
			out = append(out, MemberInfo{UserID: mb.UserID, Email: m.users[mb.UserID].Email, Role: mb.Role, Active: true})
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Email != out[j].Email {
			return out[i].Email < out[j].Email
		}
		return out[i].UserID < out[j].UserID
	})
	return out, nil
}

// lockMembers must be called with m.mu held. It returns the target row and the active-admin count.
func (m *MemStore) lockMembers(t, u string) (Membership, int, error) {
	mb, ok := m.mem[memKey(u, t)]
	if !ok || !mb.Active {
		return Membership{}, 0, ErrNotFound
	}
	admins := 0
	for _, other := range m.mem {
		if other.TenantID == t && other.Active && other.Role == RoleAdmin {
			admins++
		}
	}
	return mb, admins, nil
}

func (m *MemStore) SetMemberRole(_ context.Context, t, u, role string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("SetMemberRole"); err != nil {
		return err
	}
	mb, admins, err := m.lockMembers(t, u)
	if err != nil {
		return err
	}
	if mb.Role == role {
		return nil
	}
	if mb.Role == RoleAdmin && role != RoleAdmin && admins == 1 {
		return ErrLastAdmin
	}
	mb.Role = role
	m.mem[memKey(u, t)] = mb
	return nil
}

func (m *MemStore) DeactivateMember(_ context.Context, t, u string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("DeactivateMember"); err != nil {
		return err
	}
	mb, admins, err := m.lockMembers(t, u)
	if err != nil {
		return err
	}
	if mb.Role == RoleAdmin && admins == 1 {
		return ErrLastAdmin
	}
	mb.Active = false
	m.mem[memKey(u, t)] = mb
	return nil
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

func (m *MemStore) PendingTenantInvitations(_ context.Context, t string, now time.Time) ([]Invitation, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("PendingTenantInvitations"); err != nil {
		return nil, err
	}
	var out []Invitation
	for _, inv := range m.inv {
		if inv.TenantID == t && live(inv, now) {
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
	return m.acceptInvitation(id, uid, now)
}

func (m *MemStore) acceptInvitation(id, uid string, now time.Time) (Membership, error) {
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

func (m *MemStore) AcceptInvitationAndRotate(_ context.Context, id, uid, oldHash, newHash string, now time.Time) (Membership, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.fail("AcceptInvitationAndRotate"); err != nil {
		return Membership{}, err
	}
	// Validate rotation first; acceptance has not mutated anything if it fails.
	u, ok := m.users[uid]
	old, found := m.sess[oldHash]
	if !ok || u.Disabled || !found || old.UserID != uid || old.Revoked || !now.Before(old.ExpiresAt) || now.Sub(old.CreatedAt) >= SessionTTL {
		return Membership{}, ErrUnauthenticatedSession
	}
	if _, exists := m.sess[newHash]; exists {
		return Membership{}, ErrConflict
	}
	mb, err := m.acceptInvitation(id, uid, now)
	if err != nil {
		return Membership{}, err
	}
	// Validation and mutation are protected by the same mutex; rotation cannot fail here.
	_ = m.rotateSession(oldHash, uid, newHash, now)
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
