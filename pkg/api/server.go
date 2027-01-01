package api

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/google/uuid"

	"github.com/kubestellar/console/pkg/ai"
	"github.com/kubestellar/console/pkg/api/audit"
	"github.com/kubestellar/console/pkg/api/gpuworker"
	"github.com/kubestellar/console/pkg/api/handlers/ops"
	"github.com/kubestellar/console/pkg/api/metrics"
	"github.com/kubestellar/console/pkg/api/middleware"
	"github.com/kubestellar/console/pkg/api/tracing"
	"github.com/kubestellar/console/pkg/api/transport"
	"github.com/kubestellar/console/pkg/consoleconfig"
	"github.com/kubestellar/console/pkg/k8s"
	"github.com/kubestellar/console/pkg/mcp"
	"github.com/kubestellar/console/pkg/models"
	"github.com/kubestellar/console/pkg/notifications"
	"github.com/kubestellar/console/pkg/safego"
	"github.com/kubestellar/console/pkg/settings"
	"github.com/kubestellar/console/pkg/store"
)

const (
	serverShutdownTimeout   = 30 * time.Second
	serverHealthTimeout     = 2 * time.Second
	portReleaseTimeout      = 3 * time.Second
	portReleasePollInterval = 50 * time.Millisecond
)

type kbGapSweeper interface {
	SweepOldKBGaps(ctx context.Context) (int64, error)
}

// Server represents the API server
type Server struct {
	app                 *fiber.App
	store               store.Store
	config              Config
	hub                 *transport.Hub
	bridge              *mcp.Bridge
	k8sClient           *k8s.MultiClusterClient
	notificationService *notifications.Service
	persistenceStore    *store.PersistenceStore
	lifecycle           *serverLifecycle
	auth                *authRuntime
	background          *backgroundServices
	quantumCache        *quantumWorkloadCache
	tracingShutdown     tracing.Shutdown
	// consoleConfigStore holds the ConsoleConfiguration cluster defaults
	// (GitOps RFC Track 2, #25377). Always non-nil so the read surface can
	// serve "no active declaration" even without a cluster.
	consoleConfigStore *consoleconfig.SnapshotStore
	// timeline is the ops event-journal handler, retained so the stellar
	// route setup (which runs later) can wire its collector into Stellar's
	// event pipeline (#25490).
	timeline *ops.TimelineHandler
}

// NewServer creates a new API server. It starts a temporary loading page
// server immediately on the configured port, then performs heavy initialization
// (DB, k8s, MCP, etc.) while the loading page is shown. Start() shuts down
// the loading server and starts the real Fiber application.
func NewServer(cfg Config) (*Server, error) {
	// Check whether a pre-built frontend exists on disk (e.g. curl-to-bash installs).
	// When it does, the server serves static files from web/dist/ regardless of
	// dev mode — there is no Vite dev server to redirect to (#11813).
	hasStaticFrontend := fileExists("./web/dist/index.html")
	if cfg.DevMode && hasStaticFrontend {
		slog.Info("[Server] pre-built frontend found — serving static files instead of redirecting to Vite dev server")
	}

	// Compute default frontend URL if not explicitly set
	if cfg.FrontendURL == "" {
		if cfg.DevMode && !hasStaticFrontend {
			cfg.FrontendURL = defaultDevFrontendURL
		} else {
			cfg.FrontendURL = defaultProdFrontendURL
		}
	}

	// JWT secret handling — in dev mode, generate a random secret and persist
	// it to .jwt-secret so it survives server restarts and hot-reloads (#6850).
	// Set JWT_SECRET in .env to use a fixed secret instead.
	if cfg.JWTSecret == "" {
		if cfg.DevMode {
			cfg.JWTSecret = loadOrCreateDevSecret()
		} else {
			slog.Error("FATAL: JWT_SECRET environment variable is required in production mode. " +
				"Set JWT_SECRET to a cryptographically secure random string (at least 32 characters).")
			os.Exit(1)
		}
	}

	// Start a temporary loading page server immediately so the user
	// sees a loading screen instead of "connection refused" during init.
	// When BackendPort is set (watchdog mode), listen on that port instead.
	listenPort := cfg.Port
	if cfg.BackendPort > 0 {
		listenPort = cfg.BackendPort
	}
	addr := fmt.Sprintf(":%d", listenPort)
	loadingSrv := startLoadingServer(addr)

	// --- Heavy initialization (loading page is already being served) ---

	// Initialize store
	db, err := store.NewSQLiteStore(cfg.DatabasePath)
	if err != nil {
		if loadingSrv != nil {
			ctx, cancel := context.WithTimeout(context.Background(), serverHealthTimeout)
			defer cancel()
			_ = loadingSrv.Shutdown(ctx)
		}
		return nil, fmt.Errorf("failed to initialize store: %w", err)
	}

	// Wire up persistent token revocation so revoked JWTs survive restarts.
	middleware.InitTokenRevocation(db)
	middleware.InitUserValidation(db)
	bootstrapLiveTestUser(context.Background(), db)

	// Create Fiber app
	// trustedProxyCIDRs are the RFC-1918 and link-local ranges typical of
	// Kubernetes ingress controllers, cloud load-balancers, and service meshes.
	// When EnableTrustedProxyCheck is true, Fiber only honours X-Forwarded-For /
	// X-Real-Ip from source IPs within these CIDRs, so c.IP() returns the real
	// client IP instead of the proxy's IP (#7028).
	trustedProxyCIDRs := []string{
		"10.0.0.0/8",     // RFC-1918 Class A private
		"172.16.0.0/12",  // RFC-1918 Class B private
		"192.168.0.0/16", // RFC-1918 Class C private
		"fc00::/7",       // IPv6 ULA
		"127.0.0.0/8",    // loopback
		"::1/128",        // IPv6 loopback
	}

	// BodyLimit defaults to defaultMaxBodyBytes so POST /api/feedback/requests can
	// accept one advertised 10 MB attachment after base64 expansion. The route's
	// feedbackBodyGuard enforces feedbackBodyLimit with a descriptive 413, while
	// bodyGuard still caps most API routes at 1 MB and analyticsBodyGuard at 64 KB.
	// Deployers can override via MAX_BODY_BYTES env var (#9891) to raise the cap
	// for large form uploads or lower it to tighten the DoS surface further.
	// ReadTimeout (30s) further bounds the buffering window.
	maxBodyBytes := resolveMaxBodyBytes()
	slog.Info("fiber body limit configured", "bytes", maxBodyBytes)
	app := fiber.New(fiber.Config{
		ErrorHandler:            customErrorHandler,
		ReadBufferSize:          16384,
		WriteBufferSize:         16384,
		BodyLimit:               maxBodyBytes,
		ReadTimeout:             30 * time.Second,
		WriteTimeout:            5 * time.Minute, // large static assets on slow networks
		IdleTimeout:             2 * time.Minute,
		EnableTrustedProxyCheck: true,
		TrustedProxies:          trustedProxyCIDRs,
		ProxyHeader:             "X-Forwarded-For",
	})

	// WebSocket hub
	hub := transport.NewHub()
	hub.SetJWTSecret(cfg.JWTSecret)
	hub.SetDevMode(cfg.DevMode)
	safego.GoWith("api/hub-run", func() { hub.Run() })

	// Register self-metrics (including the client-go instrumentation hooks)
	// before any Kubernetes client is constructed, so console_k8s_client_*
	// series are visible from process startup rather than only appearing
	// after the middleware chain is wired up later in this function.
	metrics.Init()

	// Request-path tracing is opt-in: Init only dials/exports anything if an
	// operator has set OTEL_EXPORTER_OTLP_ENDPOINT (see pkg/api/tracing). A
	// failure here (e.g. an unreachable configured collector) must not block
	// server startup, so it is logged and otherwise ignored.
	tracingShutdown, tracingErr := tracing.Init(context.Background())
	if tracingErr != nil {
		slog.Warn("[Server] OpenTelemetry tracing initialization failed — continuing without it", "error", tracingErr)
	}

	// Initialize Kubernetes multi-cluster client
	k8sClient, err := k8s.NewMultiClusterClient(cfg.Kubeconfig)
	if err != nil {
		slog.Warn("Kubernetes client initialization failed — connect clusters via Settings or place a kubeconfig at ~/.kube/config", "error", err)
	} else {
		k8sClient.SetOnReload(func() {
			hub.BroadcastAll(transport.Message{
				Type: "kubeconfig_changed",
				Data: map[string]string{"message": "Kubeconfig updated"},
			})
			slog.Info("Broadcasted kubeconfig change to all clients")
		})

		if !k8sClient.HasClusterConfig() {
			slog.Warn("No kubeconfig found; starting in no-cluster mode", "path", k8sClient.KubeconfigPath())
			if err := k8sClient.StartWatching(); err != nil && !errors.Is(err, k8s.ErrNoClusterConfigured) {
				slog.Warn("Kubeconfig file watcher failed to start", "error", err)
			}
		} else if err := k8sClient.LoadConfig(); err != nil {
			slog.Warn("Failed to load kubeconfig — connect clusters via Settings or place a kubeconfig at ~/.kube/config", "error", err)
		} else {
			slog.Info("Kubernetes client initialized successfully")
			// Warmup: probe all clusters to populate health cache before serving.
			// Without this, first load hits ALL clusters (including offline) = 30s+ load.
			k8sClient.WarmupHealthCache()
			if err := k8sClient.StartWatching(); err != nil {
				slog.Warn("Kubeconfig file watcher failed to start", "error", err)
			}
		}
	}

	// Initialize MCP bridge (starts in background)
	var bridge *mcp.Bridge
	if cfg.KubestellarOpsPath != "" || cfg.KubestellarDeployPath != "" {
		bridge = mcp.NewBridge(mcp.BridgeConfig{
			KubestellarOpsPath:    cfg.KubestellarOpsPath,
			KubestellarDeployPath: cfg.KubestellarDeployPath,
			Kubeconfig:            cfg.Kubeconfig,
		})
		safego.GoWith("mcp-bridge-start", func() {
			ctx, cancel := context.WithTimeout(context.Background(), serverShutdownTimeout)
			defer cancel()
			if err := bridge.Start(ctx); err != nil {
				// MCP tools not installed — expected for local binary quickstart
				slog.Warn("MCP bridge not available (install kubestellar-ops/deploy plugins to enable)", "error", err)
			} else {
				slog.Info("MCP bridge started successfully")
			}
		})
	}

	// Set cluster context for AI providers
	ai.SetClusterContextProviders(bridge, k8sClient)

	// Initialize notification service
	notificationService := notifications.NewService()
	slog.Info("Notification service initialized")

	// Initialize persistence store
	persistenceConfigPath := filepath.Join(filepath.Dir(cfg.DatabasePath), "persistence.json")
	persistenceStore := store.NewPersistenceStore(persistenceConfigPath)
	if err := persistenceStore.Load(); err != nil {
		slog.Error("[Server] failed to load persistence config", "error", err)
	}
	slog.Info("Persistence store initialized")

	// Initialize persistent settings manager
	settingsManager := settings.GetSettingsManager()
	if err := settingsManager.MigrateFromConfigYaml(ai.GetConfigManager().(settings.ConfigProvider)); err != nil {
		slog.Error("[Server] failed to migrate settings from config.yaml", "error", err)
	}
	slog.Info("[Server] settings manager initialized", "path", settingsManager.GetSettingsPath())

	server := &Server{
		app:                 app,
		store:               db,
		config:              cfg,
		hub:                 hub,
		bridge:              bridge,
		k8sClient:           k8sClient,
		notificationService: notificationService,
		persistenceStore:    persistenceStore,
		lifecycle:           newServerLifecycle(loadingSrv),
		auth:                newAuthRuntime(),
		background:          newBackgroundServices(),
		quantumCache:        newQuantumWorkloadCache(),
		tracingShutdown:     tracingShutdown,
		consoleConfigStore:  consoleconfig.NewSnapshotStore(),
	}

	// Enable SQLite persistence for audit entries (#8670 Phase 3).
	audit.SetStore(db)

	server.setupMiddleware()
	server.setupRoutes()

	// Start GPU utilization background worker (collects hourly snapshots)
	if k8sClient != nil {
		server.background.gpuUtilWorker = gpuworker.New(db, k8sClient, notificationService)
		server.background.gpuUtilWorker.Start()
	} else {
		slog.Info("[Server] GPU utilization worker skipped — no Kubernetes client available")
	}
	// Start the ConsoleConfiguration reconciler (GitOps RFC Track 2, #25377).
	// It only watches and writes status; declarations are authored by GitOps
	// tooling, not the Console. The nil guard matters: a typed-nil
	// *k8s.MultiClusterClient would pass the interface nil check and panic in
	// IsInCluster.
	if k8sClient != nil {
		server.background.consoleConfigController = server.startConsoleConfigurationController(k8sClient)
	} else {
		slog.Info("[Server] ConsoleConfiguration controller skipped — no Kubernetes client available")
	}
	server.startKBGapsSweeper(db)
	// Publish the store's SQLite pool gauges every 15s on the same
	// lifecycle the sweeper uses (issue #26729).
	db.StartPoolReflector(server.lifecycle.done, &server.lifecycle.wg)

	slog.Info("Server initialization complete")

	return server, nil
}

func (s *Server) setupRoutes() {
	s.setupHealthRoutes()

	// Resolve OAuth credentials from SQLite if env vars are empty (manifest flow).
	s.resolveOAuthCredentials()

	routes := s.setupAuthRoutes(s.app)
	// Public routes must be registered before the guarded /api group exists:
	// Fiber matches a group's middleware by path prefix for every route
	// registered after the group (#20594, the pre-#13561 order restored).
	s.setupPublicRoutes(routes.publicLimiter, routes.analyticsBodyGuard, routes.publicAPI)
	s.setupAPICoreRoutes(routes)
	s.setupGovernanceRoutes(routes)
	s.setupIntegrationsRoutes(routes)
	s.setupFeedbackRoutes(routes)
	s.setupStellarRoutes(routes)
	s.setupWebSocketStaticRoutes(routes)
}

func (s *Server) startKBGapsSweeper(gapStore kbGapSweeper) {
	if gapStore == nil {
		return
	}
	s.lifecycle.wg.Add(1)
	safego.GoWith("api/kb-gap-sweeper", func() {
		defer s.lifecycle.wg.Done()
		runSweep := func() {
			deleted, err := gapStore.SweepOldKBGaps(context.Background())
			if err != nil {
				slog.Warn("[Server] failed to sweep KB query gaps", "error", err)
			}
			// Record the cycle either way so liveness distinguishes a
			// failing sweep from one that stopped running (#26729).
			metrics.RecordStoreKBGapSweep(deleted, err != nil)
		}

		runSweep()
		ticker := time.NewTicker(store.KBGapSweepInterval)
		defer ticker.Stop()
		for {
			select {
			case <-s.lifecycle.done:
				return
			case <-ticker.C:
				runSweep()
			}
		}
	})
}

func bootstrapLiveTestUser(ctx context.Context, users store.UserStore) {
	if !strings.EqualFold(strings.TrimSpace(os.Getenv("CONSOLE_LIVE_TEST_USER_BOOTSTRAP")), "true") {
		return
	}
	if users == nil {
		return
	}

	idRaw := strings.TrimSpace(os.Getenv("CONSOLE_LIVE_TEST_USER_ID"))
	login := strings.TrimSpace(os.Getenv("CONSOLE_LIVE_TEST_GITHUB_LOGIN"))
	if idRaw == "" || login == "" {
		slog.Warn("[Auth] live test user bootstrap requested without CONSOLE_LIVE_TEST_USER_ID and CONSOLE_LIVE_TEST_GITHUB_LOGIN")
		return
	}

	userID, err := uuid.Parse(idRaw)
	if err != nil {
		slog.Warn("[Auth] live test user bootstrap skipped because CONSOLE_LIVE_TEST_USER_ID is not a UUID", "error", err)
		return
	}

	role := models.UserRole(strings.TrimSpace(os.Getenv("CONSOLE_LIVE_TEST_USER_ROLE")))
	if role == "" {
		role = models.UserRoleAdmin
	}

	current, err := users.GetUser(ctx, userID)
	if err != nil {
		slog.Warn("[Auth] live test user bootstrap could not read user", "userID", userID, "error", err)
		return
	}

	user := &models.User{
		ID:          userID,
		GitHubID:    "console-live-test-" + userID.String(),
		GitHubLogin: login,
		Email:       login + "@users.noreply.github.com",
		Role:        role,
		Onboarded:   true,
	}
	if current == nil {
		if err := users.CreateUser(ctx, user); err != nil {
			slog.Warn("[Auth] live test user bootstrap could not create user", "userID", userID, "login", login, "error", err)
			return
		}
		slog.Info("[Auth] bootstrapped live test user", "userID", userID, "login", login, "role", role)
		return
	}

	current.GitHubID = user.GitHubID
	current.GitHubLogin = user.GitHubLogin
	current.Email = user.Email
	current.Role = user.Role
	current.Onboarded = true
	if err := users.UpdateUser(ctx, current); err != nil {
		slog.Warn("[Auth] live test user bootstrap could not update user", "userID", userID, "login", login, "error", err)
		return
	}
	slog.Info("[Auth] refreshed live test user", "userID", userID, "login", login, "role", role)
}
