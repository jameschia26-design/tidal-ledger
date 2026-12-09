package auth

import "context"

// Memberships exposes the caller's active tenant memberships to the company
// handler. It reads storage on every request, so removing or deactivating a
// membership takes effect on that member's very next request instead of at the
// end of a cached session.
func (s *Service) Memberships(ctx context.Context, userID string) ([]Membership, error) {
	return s.d.Store.Memberships(ctx, userID)
}
