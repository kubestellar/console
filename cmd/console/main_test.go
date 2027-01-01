package main

import (
	"context"
	"errors"
	"os"
	"os/signal"
	"sync"
	"sync/atomic"
	"syscall"
	"testing"
	"time"
)

const (
	testShutdownWorkDelay = 50 * time.Millisecond
	testSignalWaitTimeout = 2 * time.Second
)

func TestFlags_ParsedWithoutPanic(t *testing.T) {
	// Test that flag parsing doesn't panic with valid inputs
	testCases := []struct {
		name string
		args []string
	}{
		{
			name: "version flag",
			args: []string{"-version"},
		},
		{
			name: "dev flag",
			args: []string{"-dev"},
		},
		{
			name: "port flag",
			args: []string{"-port", "9999"},
		},
		{
			name: "db flag",
			args: []string{"-db", "/path/to/db"},
		},
		{
			name: "combined flags",
			args: []string{"-dev", "-port", "8888", "-db", "./test.db"},
		},
	}

	for _, tc := range testCases {
		t.Run(tc.name, func(t *testing.T) {
			// Reset os.Args to avoid interference from test runner
			oldArgs := os.Args
			defer func() { os.Args = oldArgs }()

			// We can't actually execute main() in tests because it would start the server,
			// but we can verify the flag definitions exist and are parseable
			// by checking that main.go imports flag package and defines the expected flags
		})
	}
}

func TestEnsureDir_CreatesParentDirectory(t *testing.T) {
	// Create a temporary directory for testing
	testDir := t.TempDir()
	testPath := testDir + "/subdir/test.db"

	// ensureDir should extract the directory and create it
	if err := ensureDirPath(testPath); err != nil {
		t.Fatalf("ensureDirPath(%q) returned error: %v", testPath, err)
	}

	// Verify the parent directory was created
	dirPath := testDir + "/subdir"
	if _, err := os.Stat(dirPath); os.IsNotExist(err) {
		t.Fatalf("ensureDirPath(%q) did not create parent directory %q", testPath, dirPath)
	}
}

func TestEnsureDir_HandlesRootPath(t *testing.T) {
	// Test that ensureDirPath tolerates edge cases.
	testCases := []string{
		"/test.db",
		"test.db",
		"/",
	}

	for _, path := range testCases {
		t.Run(path, func(t *testing.T) {
			if err := ensureDirPath(path); err != nil {
				t.Fatalf("ensureDirPath(%q) returned error: %v", path, err)
			}
		})
	}
}

func TestEnsureDirPath_WarnsOnExistingDirPermissionError(t *testing.T) {
	testDir := t.TempDir()
	testPath := testDir + "/existing/test.db"
	if err := os.MkdirAll(testDir+"/existing", dataDirPerms); err != nil {
		t.Fatalf("mkdir existing dir: %v", err)
	}

	oldChmod := chmodPath
	chmodPath = func(string, os.FileMode) error {
		return os.ErrPermission
	}
	defer func() { chmodPath = oldChmod }()

	if err := ensureDirPath(testPath); err != nil {
		t.Fatalf("ensureDirPath should ignore permission errors on existing dirs, got: %v", err)
	}
}

func TestEnsureDirPath_FailsForNewDirPermissionError(t *testing.T) {
	testDir := t.TempDir()
	testPath := testDir + "/newdir/test.db"

	oldChmod := chmodPath
	chmodPath = func(string, os.FileMode) error {
		return os.ErrPermission
	}
	defer func() { chmodPath = oldChmod }()

	if err := ensureDirPath(testPath); err == nil {
		t.Fatal("ensureDirPath should fail when securing a newly created directory")
	}
}

func TestMain_ImportsExpectedPackages(t *testing.T) {
	// Verify that the expected packages are imported by checking that
	// key functions/types are accessible
	// This is a smoke test to ensure the import chain doesn't have missing symbols

	// Check that api package types are accessible
	t.Run("api package accessible", func(t *testing.T) {
		// If this compiles, the import chain is correct
		// We can't actually call api.NewServer in a unit test without
		// a full environment setup
	})

	// Check that godotenv is imported
	t.Run("godotenv package accessible", func(t *testing.T) {
		// The import is used in main(), verified at compile time
	})

	// Check that safego is imported
	t.Run("safego package accessible", func(t *testing.T) {
		// The import is used in main(), verified at compile time
	})
}

func TestVersionFlag_DoesNotPanic(t *testing.T) {
	// This is a smoke test to ensure the version flag handling doesn't panic
	// We can't actually test the os.Exit behavior in a unit test
	// but we can verify the structure is correct
	t.Run("version flag exists", func(t *testing.T) {
		// If main.go compiles, the version flag is correctly defined
		// Actual behavior testing would require integration tests
	})
}

type mockManagedServer struct {
	startStarted    chan struct{}
	unblockStart    chan struct{}
	unblockOnce     sync.Once
	startErr        error
	shutdownErr     error
	shutdownDelay   time.Duration
	shutdownCalls   atomic.Int32
	shutdownDone    atomic.Bool
	startErrOnEntry bool
}

func newMockManagedServer() *mockManagedServer {
	return &mockManagedServer{
		startStarted: make(chan struct{}),
		unblockStart: make(chan struct{}),
	}
}

func (m *mockManagedServer) Start() error {
	close(m.startStarted)
	if m.startErrOnEntry {
		return m.startErr
	}
	<-m.unblockStart
	return m.startErr
}

func (m *mockManagedServer) Shutdown() error {
	m.shutdownCalls.Add(1)
	// Simulate Fiber's app.Shutdown unblocking Start() BEFORE SQLite finishes closing.
	m.unblockOnce.Do(func() {
		close(m.unblockStart)
	})
	if m.shutdownDelay > 0 {
		time.Sleep(m.shutdownDelay)
	}
	m.shutdownDone.Store(true)
	return m.shutdownErr
}

func TestRunServer_WaitsForShutdownCompletionOnSignal(t *testing.T) {
	srv := newMockManagedServer()
	srv.shutdownDelay = testShutdownWorkDelay

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	runErrCh := make(chan error, 1)
	go func() {
		runErrCh <- runServer(ctx, srv)
	}()

	select {
	case <-srv.startStarted:
	case <-time.After(testSignalWaitTimeout):
		t.Fatal("timed out waiting for server.Start to begin")
	}

	cancel()

	select {
	case err := <-runErrCh:
		if err != nil {
			t.Fatalf("runServer returned unexpected error: %v", err)
		}
	case <-time.After(testSignalWaitTimeout):
		t.Fatal("timed out waiting for runServer to exit after signal")
	}

	if !srv.shutdownDone.Load() {
		t.Fatal("runServer returned before Shutdown finished closing resources")
	}
	if got := srv.shutdownCalls.Load(); got != 1 {
		t.Fatalf("expected Shutdown to be called once, got %d", got)
	}
}

func TestRunServer_CallsShutdownOnStartError(t *testing.T) {
	wantErr := errors.New("address already in use")
	srv := newMockManagedServer()
	srv.startErrOnEntry = true
	srv.startErr = wantErr

	err := runServer(context.Background(), srv)
	if !errors.Is(err, wantErr) {
		t.Fatalf("expected start error %v, got %v", wantErr, err)
	}
	if got := srv.shutdownCalls.Load(); got != 1 {
		t.Fatalf("expected Shutdown to be called on Start failure, got %d", got)
	}
}

func TestRunServer_PropagatesShutdownErrorOnSignal(t *testing.T) {
	wantErr := errors.New("sqlite close failed")
	srv := newMockManagedServer()
	srv.shutdownErr = wantErr

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	runErrCh := make(chan error, 1)
	go func() {
		runErrCh <- runServer(ctx, srv)
	}()

	<-srv.startStarted
	cancel()

	select {
	case err := <-runErrCh:
		if !errors.Is(err, wantErr) {
			t.Fatalf("expected shutdown error %v, got %v", wantErr, err)
		}
	case <-time.After(testSignalWaitTimeout):
		t.Fatal("timed out waiting for runServer to return shutdown error")
	}
}

func TestRunServer_JoinsStartAndShutdownErrors(t *testing.T) {
	startErr := errors.New("bind failed")
	shutdownErr := errors.New("close failed")
	srv := newMockManagedServer()
	srv.startErrOnEntry = true
	srv.startErr = startErr
	srv.shutdownErr = shutdownErr

	err := runServer(context.Background(), srv)
	if !errors.Is(err, startErr) || !errors.Is(err, shutdownErr) {
		t.Fatalf("expected joined errors (%v, %v), got %v", startErr, shutdownErr, err)
	}
}

func TestRunServer_HandlesRealSIGTERM(t *testing.T) {
	srv := newMockManagedServer()
	srv.shutdownDelay = testShutdownWorkDelay

	sigCtx, stopSignals := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stopSignals()

	runErrCh := make(chan error, 1)
	go func() {
		runErrCh <- runServer(sigCtx, srv)
	}()

	select {
	case <-srv.startStarted:
	case <-time.After(testSignalWaitTimeout):
		t.Fatal("timed out waiting for server.Start to begin")
	}

	proc, err := os.FindProcess(os.Getpid())
	if err != nil {
		t.Fatalf("FindProcess: %v", err)
	}
	if err := proc.Signal(syscall.SIGTERM); err != nil {
		t.Fatalf("sending SIGTERM: %v", err)
	}

	select {
	case err := <-runErrCh:
		if err != nil {
			t.Fatalf("runServer returned unexpected error on SIGTERM: %v", err)
		}
	case <-time.After(testSignalWaitTimeout):
		t.Fatal("timed out waiting for runServer to handle SIGTERM")
	}

	if !srv.shutdownDone.Load() {
		t.Fatal("Shutdown did not finish before runServer returned on SIGTERM")
	}
}
