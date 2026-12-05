package auth

import (
	"errors"
	"net/http"
	"time"
)

type inviteReq struct {
	Email string `json:"email"`
	Role  string `json:"role"`
}

func (s *Service) handleInvite(w http.ResponseWriter, r *http.Request) {
	s.RequireMember(RoleAdmin, func(w http.ResponseWriter, r *http.Request, p Principal, m Membership) {
		ctx := r.Context()
		ip, err := s.clientIP(r)
		if err != nil {
			s.fail(w, err)
			return
		}
		if err := s.limit(ctx, "invite-ip", ip, s.cfg.InviteIP); err != nil {
			s.fail(w, err)
			return
		}
		var req inviteReq
		if err := decode(r, &req); err != nil {
			s.fail(w, err)
			return
		}
		email, ok := NormalizeEmail(req.Email)
		if !ok || !validRole(req.Role) {
			s.fail(w, errBadRequest)
			return
		}
		id, err := s.token()
		if err != nil {
			s.fail(w, errUnavailable)
			return
		}
		inv := Invitation{ID: id, TenantID: m.TenantID, Email: email, Role: req.Role, CreatedBy: p.User.ID, ExpiresAt: s.d.Now().Add(InviteTTL)}
		if err := s.d.Store.CreateInvitation(ctx, inv); err != nil {
			s.fail(w, errUnavailable)
			return
		}
		s.audit(r, p.User.ID, "invitation.create", id)
		writeJSON(w, 201, map[string]string{"id": id})
	}).ServeHTTP(w, r)
}

func (s *Service) handleRevoke(w http.ResponseWriter, r *http.Request) {
	s.RequireMember(RoleAdmin, func(w http.ResponseWriter, r *http.Request, p Principal, m Membership) {
		ctx := r.Context()
		ip, err := s.clientIP(r)
		if err != nil {
			s.fail(w, err)
			return
		}
		if err := s.limit(ctx, "invite-ip", ip, s.cfg.InviteIP); err != nil {
			s.fail(w, err)
			return
		}
		id := r.PathValue("id")
		inv, err := s.d.Store.InvitationByID(ctx, id)
		if errors.Is(err, ErrNotFound) || (err == nil && inv.TenantID != m.TenantID) {
			s.fail(w, errForbidden) // cross-tenant looks the same as missing
			return
		}
		if err != nil || s.d.Store.RevokeInvitation(ctx, id) != nil {
			s.fail(w, errUnavailable)
			return
		}
		s.audit(r, p.User.ID, "invitation.revoke", id)
		writeJSON(w, 200, map[string]string{"status": "revoked"})
	}).ServeHTTP(w, r)
}

func (s *Service) handleListInvitations(w http.ResponseWriter, r *http.Request) {
	p, err := s.Authenticate(r)
	if err != nil {
		s.fail(w, err)
		return
	}
	if !p.User.EmailVerified {
		writeJSON(w, 200, map[string]any{"invitations": []any{}})
		return
	}
	invs, err := s.d.Store.PendingInvitations(r.Context(), p.User.Email, s.d.Now())
	if err != nil {
		s.fail(w, errUnavailable)
		return
	}
	type o struct{ ID, Tenant, Role string }
	out := []o{}
	for _, i := range invs {
		out = append(out, o{i.ID, i.TenantID, i.Role})
	}
	writeJSON(w, 200, map[string]any{"invitations": out})
}

// handleAccept needs a live session, a verified matching email and an explicit unsafe request. The
// session is rotated because privileges changed.
func (s *Service) handleAccept(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	p, err := s.Authenticate(r)
	if err != nil {
		s.fail(w, err)
		return
	}
	if err := s.guard(r); err != nil {
		s.fail(w, err)
		return
	}
	ip, err := s.clientIP(r)
	if err != nil {
		s.fail(w, err)
		return
	}
	if err := s.limit(ctx, "invite-ip", ip, s.cfg.InviteIP); err != nil {
		s.fail(w, err)
		return
	}
	id := r.PathValue("id")
	m, err := s.d.Store.AcceptInvitation(ctx, id, p.User.ID, s.d.Now())
	switch {
	case errors.Is(err, ErrNotFound):
		s.fail(w, &apiErr{status: 404, code: "invitation_unavailable"})
		return
	case errors.Is(err, ErrAlreadyMember):
		s.fail(w, &apiErr{status: 409, code: "already_member"})
		return
	case err != nil:
		s.fail(w, errUnavailable)
		return
	}
	s.audit(r, p.User.ID, "invitation.accept", id)
	sess, tok, err := s.startSession(w, p.User.ID)
	// Rotation must not extend the absolute 12h cap: carry over the old lifetime.
	sess.CreatedAt, sess.ExpiresAt = p.Session.CreatedAt, p.Session.ExpiresAt
	if err != nil || s.d.Store.CreateSession(ctx, sess) != nil || s.d.Store.RevokeSession(ctx, p.TokenHash) != nil {
		// Membership exists; the old session is still valid, so the user is not locked out.
		s.fail(w, errUnavailable)
		return
	}
	s.issueCookie(w, tok, max(time.Second, p.Session.ExpiresAt.Sub(s.d.Now())))
	writeJSON(w, 200, map[string]string{"tenant": m.TenantID, "role": m.Role})
}

// audit records actor/action/target only. Failure is logged without detail.
// ponytail: Postgres store should write audit inside the same transaction as the change.
func (s *Service) audit(r *http.Request, actor, action, target string) {
	if err := s.d.Store.AppendAudit(r.Context(), AuditEvent{At: s.d.Now(), Actor: actor, Action: action, Target: target}); err != nil {
		s.d.Log.Error("audit write failed", "action", action)
	}
}
