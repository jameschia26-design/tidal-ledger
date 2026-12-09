package auth

import (
	"errors"
	"net/http"
	"time"
)

type memberRoleReq struct {
	Role string `json:"role"`
}

func (s *Service) handleListMembers(w http.ResponseWriter, r *http.Request) {
	s.RequireMember(RoleAdmin, func(w http.ResponseWriter, r *http.Request, p Principal, m Membership) {
		if !s.validSessionBinding(r, p) {
			s.fail(w, errForbidden)
			return
		}
		ctx := r.Context()
		rows, err := s.d.Store.ListMembers(ctx, m.TenantID)
		if err != nil {
			s.fail(w, errUnavailable)
			return
		}
		invs, err := s.d.Store.PendingTenantInvitations(ctx, m.TenantID, s.d.Now())
		if err != nil {
			s.fail(w, errUnavailable)
			return
		}
		type memberOut struct {
			UserID string `json:"userId"`
			Email  string `json:"email"`
			Role   string `json:"role"`
			Active bool   `json:"active"`
		}
		type inviteOut struct {
			ID        string    `json:"id"`
			Email     string    `json:"email"`
			Role      string    `json:"role"`
			ExpiresAt time.Time `json:"expiresAt"`
		}
		out := []memberOut{}
		for _, x := range rows {
			if x.Active {
				out = append(out, memberOut{x.UserID, x.Email, x.Role, x.Active})
			}
		}
		outInv := []inviteOut{}
		for _, i := range invs {
			outInv = append(outInv, inviteOut{i.ID, i.Email, i.Role, i.ExpiresAt})
		}
		writeJSON(w, 200, map[string]any{"members": out, "invitations": outInv})
	}).ServeHTTP(w, r)
}

func (s *Service) handleSetMemberRole(w http.ResponseWriter, r *http.Request) {
	s.RequireMember(RoleAdmin, func(w http.ResponseWriter, r *http.Request, p Principal, m Membership) {
		ctx := r.Context()
		if !s.validSessionBinding(r, p) {
			s.fail(w, errForbidden)
			return
		}
		if !s.memberLimit(w, r) {
			return
		}
		var req memberRoleReq
		if err := decode(r, &req); err != nil || !validRole(req.Role) {
			s.fail(w, errBadRequest)
			return
		}
		uid := r.PathValue("uid")
		if err := s.d.Store.SetMemberRole(ctx, m.TenantID, uid, req.Role); err != nil {
			s.failMember(w, err)
			return
		}
		s.audit(r, p.User.ID, "member.role", uid)
		writeJSON(w, 200, map[string]string{"status": "updated"})
	}).ServeHTTP(w, r)
}

func (s *Service) handleRemoveMember(w http.ResponseWriter, r *http.Request) {
	s.RequireMember(RoleAdmin, func(w http.ResponseWriter, r *http.Request, p Principal, m Membership) {
		ctx := r.Context()
		if !s.validSessionBinding(r, p) {
			s.fail(w, errForbidden)
			return
		}
		if !s.memberLimit(w, r) {
			return
		}
		uid := r.PathValue("uid")
		if err := s.d.Store.DeactivateMember(ctx, m.TenantID, uid); err != nil {
			s.failMember(w, err)
			return
		}
		s.audit(r, p.User.ID, "member.remove", uid)
		writeJSON(w, 200, map[string]string{"status": "removed"})
	}).ServeHTTP(w, r)
}

// memberLimit applies the same per-IP budget as invitations. true means continue.
func (s *Service) memberLimit(w http.ResponseWriter, r *http.Request) bool {
	ip, err := s.clientIP(r)
	if err != nil {
		s.fail(w, err)
		return false
	}
	if err := s.limit(r.Context(), "invite-ip", ip, s.cfg.InviteIP); err != nil {
		s.fail(w, err)
		return false
	}
	return true
}

func (s *Service) failMember(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, ErrLastAdmin):
		s.fail(w, &apiErr{status: 409, code: "last_admin"})
	case errors.Is(err, ErrNotFound):
		s.fail(w, &apiErr{status: 404, code: "not_found"})
	default:
		s.fail(w, errUnavailable)
	}
}
