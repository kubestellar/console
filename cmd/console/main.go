package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"github.com/joho/godotenv"

	_ "github.com/kubestellar/console/pkg/agent" // Initialize AI providers
	"github.com/kubestellar/console/pkg/ai"
	"github.com/kubestellar/console/pkg/api"
	"github.com/kubestellar/console/pkg/safego"
)

func main() {
	// Load .env file if it exists (silently ignore if not found)
	_ = godotenv.Load()

	// Set up structured logging — JSON for production, human-readable text for dev.
	var logHandler slog.Handler
	if os.Getenv("DEV_MODE") == "true" {
		logHandler = slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelDebug})
	} else {
		logHandler = slog.NewJSONHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelInfo})
	}
	slog.SetDefault(slog.New(logHandler))

	// Parse flags
	devMode := flag.Bool("dev", false, "Run in development mode")
	port := flag.Int("port", 0, "Server port (default: 8080)")
	dbPath := flag.String("db", "", "Database path (default: ./data/console.db)")
	version := flag.Bool("version", false, "Print version and exit")
	flag.Parse()

	if *version {
		fmt.Printf("console version %s\n", api.Version) //nolint:forbidigo // CLI --version flag output
		os.Exit(0)
	}

	slog.Info("console starting", "version", api.Version)

	// Load config from environment
	cfg := api.LoadConfigFromEnv()

	// Override with flags
	if *devMode {
		cfg.DevMode = true
	}
	if *port > 0 {
		cfg.Port = *port
	}
	if *dbPath != "" {
		cfg.DatabasePath = *dbPath
	}

	// Ensure data directory exists
	if cfg.DatabasePath != "" {
		ensureDir(cfg.DatabasePath)
	}

	// Initialize AI providers early so they're available when the server starts
	if err := ai.InitializeProviders(); err != nil {
		slog.Warn("AI features disabled — add API keys in Settings to enable", "error", err)
	}

	// Create and start server — starts HTTP listener immediately with a loading
	// page, then initializes services (DB, k8s, MCP, etc.) in the background.
	server, err := api.NewServer(cfg)
	if err != nil {
		slog.Error("failed to create server", "error", err)
		os.Exit(1)
	}

	// Handle graceful shutdown synchronously so main never exits before
	// Server.Shutdown finishes draining HTTP requests, stopping background
	// workers, and closing the SQLite connection pool.
	sigCtx, stopSignals := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stopSignals()

	if err := runServer(sigCtx, server); err != nil {
		slog.Error("server error", "error", err)
		os.Exit(1)
	}
}

type managedServer interface {
	Start() error
	Shutdown() error
}

const serverStartExitTimeout = 5 * time.Second

// runServer runs srv.Start in a managed goroutine and coordinates graceful
// shutdown on context cancellation (SIGINT/SIGTERM) or unexpected Start exit.
// It always waits for srv.Shutdown to complete before returning so SQLite
// WAL checkpointing and pool closure finish before process exit.
func runServer(ctx context.Context, srv managedServer) error {
	startErrCh := make(chan error, 1)
	safego.GoWith("server-start", func() {
		startErrCh <- srv.Start()
	})

	select {
	case err := <-startErrCh:
		if shutdownErr := srv.Shutdown(); shutdownErr != nil {
			slog.Error("shutdown error after server exit", "error", shutdownErr)
			return errors.Join(err, shutdownErr)
		}
		return err

	case <-ctx.Done():
		slog.Info("Shutting down...")
		shutdownErr := srv.Shutdown()
		if shutdownErr != nil {
			slog.Error("shutdown error", "error", shutdownErr)
		}

		select {
		case startErr := <-startErrCh:
			if shutdownErr != nil {
				return shutdownErr
			}
			return startErr
		case <-time.After(serverStartExitTimeout):
			slog.Warn("timed out waiting for server listener goroutine to exit after shutdown")
			return shutdownErr
		}
	}
}

const dataDirPerms = 0o700

var chmodPath = os.Chmod //nolint:gochecknoglobals // overridden in tests

func ensureDir(path string) {
	if err := ensureDirPath(path); err != nil {
		slog.Error("failed to prepare data directory", "path", path, "error", err)
		os.Exit(1)
	}
}

func ensureDirPath(path string) error {
	dir := filepath.Dir(path)
	if dir == "." || dir == "" || dir == string(filepath.Separator) {
		return nil
	}

	_, statErr := os.Stat(dir)
	dirExisted := statErr == nil
	if statErr != nil && !errors.Is(statErr, os.ErrNotExist) {
		return fmt.Errorf("stat data directory: %w", statErr)
	}

	if err := os.MkdirAll(dir, dataDirPerms); err != nil {
		return fmt.Errorf("create data directory: %w", err)
	}
	if err := chmodPath(dir, dataDirPerms); err != nil {
		if dirExisted && os.IsPermission(err) {
			slog.Warn("could not tighten existing data directory permissions", "path", dir, "error", err)
			return nil
		}
		return fmt.Errorf("secure data directory permissions: %w", err)
	}
	return nil
}
