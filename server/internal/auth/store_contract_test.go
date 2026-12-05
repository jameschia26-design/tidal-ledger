package auth_test

import (
	"testing"

	"sage/server/internal/auth"
	"sage/server/internal/auth/storetest"
)

func TestMemStoreContract(t *testing.T) {
	storetest.Run(t, func(*testing.T) auth.Store { return auth.NewMemStore() })
}
