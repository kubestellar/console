package store

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const concurrentCloseGoroutines = 8

func TestSQLiteStore_Close_CheckpointsWALAndClosesPool(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "close-checkpoint.db")
	s, err := NewSQLiteStore(dbPath)
	require.NoError(t, err)

	// Perform a write so WAL frames are generated before Close.
	require.NoError(t, s.RecordKBGap(context.Background(), "/graceful-shutdown-test"))

	require.NoError(t, s.Close())

	// Subsequent operations must fail because the pool is closed.
	err = s.RecordKBGap(context.Background(), "/after-close")
	require.Error(t, err, "store queries after Close must fail")

	// If a -wal sidecar still exists on disk, truncation should have emptied it.
	if walInfo, statErr := os.Stat(dbPath + "-wal"); statErr == nil {
		assert.Equal(t, int64(0), walInfo.Size(), "WAL sidecar should be truncated after Close")
	}

	// Reopen the database file and verify the committed write survived shutdown.
	reopened, err := NewSQLiteStore(dbPath)
	require.NoError(t, err)
	defer func() { _ = reopened.Close() }()

	const topLimit = 10
	gaps, err := reopened.ListTopKBGaps(context.Background(), topLimit)
	require.NoError(t, err)
	require.Len(t, gaps, 1)
	assert.Equal(t, "/graceful-shutdown-test", gaps[0].Path)
}

func TestSQLiteStore_Close_IdempotentAndConcurrent(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "close-concurrent.db")
	s, err := NewSQLiteStore(dbPath)
	require.NoError(t, err)

	var wg sync.WaitGroup
	errs := make([]error, concurrentCloseGoroutines)
	for i := 0; i < concurrentCloseGoroutines; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			errs[idx] = s.Close()
		}(i)
	}
	wg.Wait()

	for i, closeErr := range errs {
		assert.NoError(t, closeErr, "concurrent Close call %d should succeed", i)
	}
	assert.NoError(t, s.Close(), "subsequent Close call should remain idempotent")
}

func TestSQLiteStore_Close_NilSafety(t *testing.T) {
	var nilStore *SQLiteStore
	assert.NoError(t, nilStore.Close())

	emptyStore := &SQLiteStore{}
	assert.NoError(t, emptyStore.Close())
}

func TestSQLiteStore_Close_AlreadyClosedUnderlyingDB(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "already-closed.db")
	s, err := NewSQLiteStore(dbPath)
	require.NoError(t, err)

	// Closing the raw *sql.DB beforehand forces checkpointBeforeClose to fail;
	// Close must handle the checkpoint error gracefully without panicking.
	require.NoError(t, s.db.Close())
	assert.NoError(t, s.Close())
}

func TestSQLiteStore_Close_BusyWALStillClosesPool(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "busy-wal.db")
	s, err := NewSQLiteStore(dbPath)
	require.NoError(t, err)

	// Hold an external read transaction open on the same SQLite file so
	// PRAGMA wal_checkpoint(TRUNCATE) reports busy != 0 while a writer has
	// produced a WAL frame.
	reader, err := sql.Open("sqlite", dbPath)
	require.NoError(t, err)
	defer func() { _ = reader.Close() }()

	tx, err := reader.BeginTx(context.Background(), &sql.TxOptions{ReadOnly: true})
	require.NoError(t, err)
	var one int
	require.NoError(t, tx.QueryRow("SELECT 1").Scan(&one))
	defer func() { _ = tx.Rollback() }()

	require.NoError(t, s.RecordKBGap(context.Background(), "/busy-wal-frame"))

	// Even when the WAL checkpoint reports busy frames, Close must succeed in
	// closing the connection pool.
	require.NoError(t, s.Close())
	require.Error(t, s.RecordKBGap(context.Background(), "/after-busy-close"))
}

type failingCloseDriverConn struct {
	closeErr error
}

func (c *failingCloseDriverConn) Prepare(string) (driver.Stmt, error) {
	return nil, errors.New("not implemented")
}
func (c *failingCloseDriverConn) Close() error { return c.closeErr }
func (c *failingCloseDriverConn) Begin() (driver.Tx, error) {
	return nil, errors.New("not implemented")
}

type failingCloseConnector struct {
	closeErr error
}

func (c *failingCloseConnector) Connect(context.Context) (driver.Conn, error) {
	return &failingCloseDriverConn{closeErr: c.closeErr}, nil
}
func (c *failingCloseConnector) Driver() driver.Driver { return nil }

func TestSQLiteStore_Close_PropagatesAndCachesDBCloseError(t *testing.T) {
	wantErr := errors.New("simulated driver close error")
	db := sql.OpenDB(&failingCloseConnector{closeErr: wantErr})
	// Force one physical connection into the idle pool so db.Close() invokes
	// failingCloseDriverConn.Close().
	require.NoError(t, db.Ping())

	s := &SQLiteStore{db: db}
	require.ErrorIs(t, s.Close(), wantErr)
	// Repeated calls return the exact same cached error without re-closing.
	require.ErrorIs(t, s.Close(), wantErr)
}
