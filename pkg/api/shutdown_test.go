package api

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kubestellar/console/pkg/api/audit"
	"github.com/kubestellar/console/pkg/api/transport"
	"github.com/kubestellar/console/pkg/store"
)

const (
	shutdownWaitInterval    = 50 * time.Millisecond
	shutdownCompleteTimeout = 3 * time.Second
	shutdownHTTPTimeout     = 5 * time.Second
	shutdownConcurrentCalls = 4
)

// TestShutdown_DrainsBackgroundWorkers is a regression test for #21198.
// Previously Shutdown() closed lifecycle.done and returned without waiting for
// background goroutines (KB gap sweeper, GPU utilization worker) to finish their
// in-flight writes. If an in-flight SQLite write raced with t.TempDir cleanup
// (os.RemoveAll), the test failed intermittently with:
//
//	testing.go:1464: TempDir RemoveAll cleanup: unlinkat .../001: directory not empty
//
// The fix adds lifecycle.wg tracking: Shutdown() calls lifecycle.wg.Wait() (with
// a timeout) before closing the store so all goroutine writes complete before the
// data directory can be removed.
func TestShutdown_DrainsBackgroundWorkers(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "drain-test.db")
	sqliteStore, err := store.NewSQLiteStore(dbPath)
	if err != nil {
		t.Fatalf("failed to open sqlite store: %v", err)
	}

	lc := newServerLifecycle(nil)

	// Simulate a background goroutine (e.g. KB gap sweeper) that holds the
	// WaitGroup open for a brief window after it receives the done signal,
	// modelling an in-flight write that outlasts the signal.
	unblock := make(chan struct{})
	lc.wg.Add(1)
	go func() {
		defer lc.wg.Done()
		<-lc.done // wait for the shutdown signal
		<-unblock // simulate in-flight write that completes asynchronously
	}()

	s := &Server{
		app:        fiber.New(),
		store:      sqliteStore,
		hub:        transport.NewHub(),
		lifecycle:  lc,
		background: newBackgroundServices(),
	}

	shutdownDone := make(chan struct{})
	go func() {
		defer close(shutdownDone)
		_ = s.Shutdown()
	}()

	// Allow Shutdown to signal done and start waiting on the WaitGroup.
	time.Sleep(50 * time.Millisecond)

	// Shutdown must NOT have returned yet — the simulated worker is still running.
	select {
	case <-shutdownDone:
		t.Fatal("Shutdown returned before background worker exited (#21198 regression)")
	default:
	}

	// Unblock the worker; Shutdown should complete promptly.
	close(unblock)
	select {
	case <-shutdownDone:
		// expected: Shutdown waited for the worker before returning
	case <-time.After(2 * time.Second):
		t.Fatal("Shutdown did not complete after worker exited (#21198)")
	}
}

// TestShutdown_Idempotent is a regression test for #6478. Previously
// Server.Shutdown closed the lifecycle done channel directly, so a second call
// panicked with "close of closed channel". The fix wraps teardown in sync.Once so
// subsequent calls are no-ops.
func TestShutdown_Idempotent(t *testing.T) {
	// Build a minimal Server with only the dependencies Shutdown touches.
	// k8sClient, bridge, gpuUtilWorker, loadingSrv are nil-guarded in
	// Shutdown so we can leave them unset. hub, store, and app must be
	// non-nil.
	dbPath := filepath.Join(t.TempDir(), "shutdown-test.db")
	sqliteStore, err := store.NewSQLiteStore(dbPath)
	if err != nil {
		t.Fatalf("failed to open sqlite store: %v", err)
	}

	s := &Server{
		app:       fiber.New(),
		store:     sqliteStore,
		hub:       transport.NewHub(),
		lifecycle: newServerLifecycle(nil),
	}

	// First call tears everything down.
	if err := s.Shutdown(); err != nil {
		t.Fatalf("first Shutdown returned error: %v", err)
	}

	// done must be closed after the first call. A receive on a closed
	// channel returns immediately with the zero value.
	select {
	case <-s.lifecycle.done:
		// expected
	default:
		t.Fatalf("expected lifecycle.done to be closed after first Shutdown")
	}

	// Second call must NOT panic (#6478). Before the fix this panicked
	// with "close of closed channel" inside Shutdown.
	defer func() {
		if r := recover(); r != nil {
			t.Fatalf("second Shutdown panicked: %v", r)
		}
	}()
	if err := s.Shutdown(); err != nil {
		t.Fatalf("second Shutdown returned error: %v", err)
	}
}

// TestShutdown_DrainsInFlightHTTPRequestBeforeClosingSQLite verifies that
// Server.Shutdown drains active HTTP requests before closing the SQLite
// connection pool, then closes the pool cleanly and persists writes.
func TestShutdown_DrainsInFlightHTTPRequestBeforeClosingSQLite(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "inflight-http.db")
	sqliteStore, err := store.NewSQLiteStore(dbPath)
	require.NoError(t, err)

	app := fiber.New(fiber.Config{DisableStartupMessage: true})
	inHandler := make(chan struct{})
	releaseHandler := make(chan struct{})

	app.Get("/slow-write", func(c *fiber.Ctx) error {
		close(inHandler)
		<-releaseHandler
		if writeErr := sqliteStore.RecordKBGap(c.UserContext(), "/inflight-request"); writeErr != nil {
			return c.Status(fiber.StatusInternalServerError).SendString(writeErr.Error())
		}
		return c.SendStatus(fiber.StatusOK)
	})

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	addr := ln.Addr().String()

	serveDone := make(chan error, 1)
	go func() {
		serveDone <- app.Listener(ln)
	}()

	s := &Server{
		app:        app,
		store:      sqliteStore,
		hub:        transport.NewHub(),
		lifecycle:  newServerLifecycle(nil),
		background: newBackgroundServices(),
	}

	// Start an HTTP request that pauses inside the handler before writing to SQLite.
	reqErrCh := make(chan error, 1)
	respCodeCh := make(chan int, 1)
	go func() {
		client := &http.Client{Timeout: shutdownHTTPTimeout}
		resp, getErr := client.Get(fmt.Sprintf("http://%s/slow-write", addr))
		if getErr != nil {
			reqErrCh <- getErr
			return
		}
		defer resp.Body.Close()
		respCodeCh <- resp.StatusCode
		reqErrCh <- nil
	}()

	select {
	case <-inHandler:
	case <-time.After(shutdownCompleteTimeout):
		t.Fatal("timed out waiting for HTTP request to enter handler")
	}

	// Initiate graceful shutdown while the HTTP request is still in flight.
	shutdownErrCh := make(chan error, 1)
	go func() {
		shutdownErrCh <- s.Shutdown()
	}()

	// Shutdown must wait for the in-flight HTTP request before closing SQLite.
	time.Sleep(shutdownWaitInterval)
	select {
	case err := <-shutdownErrCh:
		t.Fatalf("Shutdown returned before in-flight HTTP request finished (err=%v)", err)
	default:
	}

	// Allow the in-flight handler to perform its SQLite write and complete.
	close(releaseHandler)

	select {
	case reqErr := <-reqErrCh:
		require.NoError(t, reqErr, "in-flight HTTP request should complete cleanly during shutdown")
	case <-time.After(shutdownCompleteTimeout):
		t.Fatal("timed out waiting for in-flight HTTP request to finish")
	}
	assert.Equal(t, http.StatusOK, <-respCodeCh, "in-flight SQLite write must succeed before DB closes")

	select {
	case shutdownErr := <-shutdownErrCh:
		require.NoError(t, shutdownErr)
	case <-time.After(shutdownCompleteTimeout):
		t.Fatal("timed out waiting for Shutdown to complete")
	}

	select {
	case serveErr := <-serveDone:
		require.NoError(t, serveErr)
	case <-time.After(shutdownCompleteTimeout):
		t.Fatal("timed out waiting for Fiber listener to exit")
	}

	// After Shutdown returns, SQLite must be closed.
	err = sqliteStore.RecordKBGap(context.Background(), "/post-shutdown")
	require.Error(t, err, "SQLite store must be closed after Shutdown completes")

	// Reopening the database file must contain the in-flight request's write.
	reopened, err := store.NewSQLiteStore(dbPath)
	require.NoError(t, err)
	defer func() { _ = reopened.Close() }()

	const topLimit = 10
	gaps, err := reopened.ListTopKBGaps(context.Background(), topLimit)
	require.NoError(t, err)
	require.Len(t, gaps, 1)
	assert.Equal(t, "/inflight-request", gaps[0].Path)
}

type failingCloseStore struct {
	*store.SQLiteStore
	closeErr   error
	closeCalls atomic.Int32
}

func (f *failingCloseStore) Close() error {
	f.closeCalls.Add(1)
	_ = f.SQLiteStore.Close()
	return f.closeErr
}

// TestShutdown_PropagatesStoreCloseErrorAndRunsFullTeardown verifies that a
// store.Close() failure is propagated consistently across repeated/concurrent
// Shutdown calls, tracing still flushes, and global audit store is cleared.
func TestShutdown_PropagatesStoreCloseErrorAndRunsFullTeardown(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "close-err.db")
	baseStore, err := store.NewSQLiteStore(dbPath)
	require.NoError(t, err)

	wantErr := errors.New("simulated sqlite close failure")
	spyStore := &failingCloseStore{
		SQLiteStore: baseStore,
		closeErr:    wantErr,
	}

	audit.SetStore(spyStore)
	t.Cleanup(func() { audit.SetStore(nil) })

	var tracingCalled atomic.Bool
	s := &Server{
		app:       fiber.New(fiber.Config{DisableStartupMessage: true}),
		store:     spyStore,
		hub:       transport.NewHub(),
		lifecycle: newServerLifecycle(nil),
		tracingShutdown: func(context.Context) error {
			tracingCalled.Store(true)
			return nil
		},
	}

	var wg sync.WaitGroup
	errs := make([]error, shutdownConcurrentCalls)
	for i := 0; i < shutdownConcurrentCalls; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			errs[idx] = s.Shutdown()
		}(i)
	}
	wg.Wait()

	for i, gotErr := range errs {
		require.ErrorIs(t, gotErr, wantErr, "Shutdown caller %d should receive store close error", i)
	}
	assert.Equal(t, int32(1), spyStore.closeCalls.Load(), "store.Close must be called exactly once")
	assert.True(t, tracingCalled.Load(), "tracingShutdown must run during Shutdown")
}

// TestShutdown_NilSafeAndLoadingServer verifies nil guards and mutex-protected
// loading server shutdown without data races.
func TestShutdown_NilSafeAndLoadingServer(t *testing.T) {
	var nilServer *Server
	assert.NoError(t, nilServer.Shutdown())

	assert.NoError(t, (&Server{}).Shutdown())

	// &serverLifecycle{} with nil done channel and nil dependencies must not panic.
	assert.NoError(t, (&Server{lifecycle: &serverLifecycle{}}).Shutdown())

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	addr := ln.Addr().String()
	require.NoError(t, ln.Close())

	loadingSrv := startLoadingServer(addr)
	lc := newServerLifecycle(loadingSrv)

	var wg sync.WaitGroup
	for i := 0; i < shutdownConcurrentCalls; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			lc.shutdownLoadingServer()
		}()
	}
	wg.Wait()
	assert.False(t, lc.shutdownLoadingServer(), "loading server should already be cleared")
}

// TestServer_StartAndShutdown_ClosesLoadingServerAndSQLite exercises the real
// Start() -> serving -> Shutdown() lifecycle on an ephemeral loopback port,
// confirming the temporary loading server is shut down, /healthz answers 200,
// and Shutdown cleanly stops the Fiber listener and closes SQLite.
func TestServer_StartAndShutdown_ClosesLoadingServerAndSQLite(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	port := ln.Addr().(*net.TCPAddr).Port
	require.NoError(t, ln.Close())

	addr := fmt.Sprintf("127.0.0.1:%d", port)
	loadingSrv := startLoadingServer(addr)

	dbPath := filepath.Join(t.TempDir(), "start-shutdown.db")
	sqliteStore, err := store.NewSQLiteStore(dbPath)
	require.NoError(t, err)

	app := fiber.New(fiber.Config{DisableStartupMessage: true})
	s := &Server{
		app:   app,
		store: sqliteStore,
		config: Config{
			ServerConfig: ServerConfig{
				Port:    port,
				DevMode: true,
			},
		},
		hub:        transport.NewHub(),
		lifecycle:  newServerLifecycle(loadingSrv),
		background: newBackgroundServices(),
	}
	s.setupHealthRoutes()

	startErrCh := make(chan error, 1)
	go func() {
		startErrCh <- s.Start()
	}()

	// Poll /healthz until the real Fiber server is serving 200 OK.
	client := &http.Client{Timeout: shutdownHTTPTimeout}
	healthURL := fmt.Sprintf("http://127.0.0.1:%d/healthz", port)
	require.Eventually(t, func() bool {
		resp, reqErr := client.Get(healthURL)
		if reqErr != nil {
			return false
		}
		defer resp.Body.Close()
		return resp.StatusCode == http.StatusOK
	}, shutdownCompleteTimeout, shutdownWaitInterval, "real Fiber server should answer /healthz with 200 OK")

	require.NoError(t, s.Shutdown())

	select {
	case startErr := <-startErrCh:
		require.NoError(t, startErr)
	case <-time.After(shutdownCompleteTimeout):
		t.Fatal("Start did not return after Shutdown")
	}

	// Verify SQLite pool is closed after Shutdown.
	err = sqliteStore.RecordKBGap(context.Background(), "/after-start-shutdown")
	require.Error(t, err, "SQLite store must be closed after Shutdown")
}

// TestNewServer_StoreInitFailureShutsDownLoadingServer verifies that when
// SQLite initialization fails inside NewServer, the temporary loading server
// is shut down instead of leaking the bound port.
func TestNewServer_StoreInitFailureShutsDownLoadingServer(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	port := ln.Addr().(*net.TCPAddr).Port
	require.NoError(t, ln.Close())

	// Use a regular file as the parent directory so SQLite store creation fails.
	const testBlockerFilePerms = 0o600
	blockerFile := filepath.Join(t.TempDir(), "not-a-dir")
	require.NoError(t, os.WriteFile(blockerFile, nil, testBlockerFilePerms))

	cfg := Config{
		ServerConfig: ServerConfig{
			Port:         port,
			DatabasePath: filepath.Join(blockerFile, "console.db"),
			DevMode:      true,
		},
		AuthConfig: AuthConfig{
			JWTSecret: "test-jwt-secret",
		},
	}

	srv, err := NewServer(cfg)
	require.Error(t, err)
	assert.Nil(t, srv)

	// The port bound by the temporary loading server must be released.
	require.NoError(t, waitForPortRelease(port, shutdownCompleteTimeout))
}
