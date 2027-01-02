package store

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"
)

// TestSQLiteStore_PingContext_HealthyThenClosed is the store half of issue
// #26904: the health routes need a bounded liveness check on the SQLite
// store, and a probe racing Shutdown must get a coherent error (not a
// panic) from a closed pool.
func TestSQLiteStore_PingContext_HealthyThenClosed(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "ping-readiness.db")
	s, err := NewSQLiteStore(dbPath)
	require.NoError(t, err)
	defer func() { _ = s.Close() }()

	require.NoError(t, s.PingContext(context.Background()), "a freshly-opened store must answer its readiness ping")

	require.NoError(t, s.Close())
	require.Error(t, s.PingContext(context.Background()), "a closed store must fail its readiness ping, not panic or report healthy")
}

// TestSQLiteStore_PingContext_NilStoreGuard pins the nil-receiver guard:
// unit servers that never set a store must not panic when the health
// routes ask it to ping.
func TestSQLiteStore_PingContext_NilStoreGuard(t *testing.T) {
	var s *SQLiteStore
	require.Error(t, s.PingContext(context.Background()), "a nil store must report unhealthy, not panic")
}

// TestSQLiteStore_PingContext_BoundedByTimeout pins the ping budget: a
// context that is already expired must fail the ping fast instead of
// blocking a probe on a wedged pool.
func TestSQLiteStore_PingContext_BoundedByTimeout(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "ping-timeout.db")
	s, err := NewSQLiteStore(dbPath)
	require.NoError(t, err)
	defer func() { _ = s.Close() }()

	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	require.Error(t, s.PingContext(ctx), "an expired context must fail the ping")
}
