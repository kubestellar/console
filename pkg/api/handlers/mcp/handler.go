package mcp

import (
	"context"
	"log/slog"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gofiber/fiber/v2"
	"k8s.io/client-go/dynamic"
	"k8s.io/client-go/kubernetes"
	"k8s.io/client-go/rest"

	"github.com/kubestellar/console/pkg/api/handlers/internal/httputil"
	k8shandlers "github.com/kubestellar/console/pkg/api/handlers/k8s"
	"github.com/kubestellar/console/pkg/apis/v1alpha1"
	"github.com/kubestellar/console/pkg/k8s"
	"github.com/kubestellar/console/pkg/mcp"
	"github.com/kubestellar/console/pkg/models"
	"github.com/kubestellar/console/pkg/safego"
	"github.com/kubestellar/console/pkg/store"
)

// MaxResponseDeadline is the maximum time any multi-cluster REST handler will
// wait before returning whatever data has been collected. This is a fallback
// for when SSE streaming is not used. Set to 30s to allow healthy clusters
// time to respond (offline clusters are now skipped via HealthyClusters).
const MaxResponseDeadline = 30 * time.Second

// mcpHealthTimeout is the timeout for multi-cluster health check aggregation.
const mcpHealthTimeout = 60 * time.Second

// mcpDefaultTimeout is the default per-cluster timeout for standard MCP data
// fetches when MCP_K8S_TIMEOUT_SECONDS is not configured.
const mcpDefaultTimeout = 15 * time.Second

// mcpTimeoutEnvVar overrides mcpDefaultTimeout (in whole seconds) when set to
// a valid integer within [minMCPRequestTimeout, maxMCPRequestTimeout].
const mcpTimeoutEnvVar = "MCP_K8S_TIMEOUT_SECONDS"

// minMCPRequestTimeout and maxMCPRequestTimeout bound MCP_K8S_TIMEOUT_SECONDS.
const (
	minMCPRequestTimeout = 1 * time.Second
	maxMCPRequestTimeout = 5 * time.Minute
)

// mcpExtendedTimeout is the per-cluster timeout for heavier MCP operations
// (e.g. deployments, GPU queries) that may need extra time.
const mcpExtendedTimeout = 30 * time.Second

// resolveMCPDefaultTimeout returns the configured per-cluster timeout from
// MCP_K8S_TIMEOUT_SECONDS, falling back to mcpDefaultTimeout when unset,
// non-numeric, or outside [minMCPRequestTimeout, maxMCPRequestTimeout].
func resolveMCPDefaultTimeout() time.Duration {
	raw := strings.TrimSpace(os.Getenv(mcpTimeoutEnvVar))
	if raw == "" {
		return mcpDefaultTimeout
	}
	secs, err := strconv.Atoi(raw)
	if err != nil {
		slog.Warn("[MCP] invalid timeout env var, using default",
			"env", mcpTimeoutEnvVar, "value", raw, "default", mcpDefaultTimeout)
		return mcpDefaultTimeout
	}
	d := time.Duration(secs) * time.Second
	if d < minMCPRequestTimeout || d > maxMCPRequestTimeout {
		slog.Warn("[MCP] timeout env var out of range, using default",
			"env", mcpTimeoutEnvVar, "value", raw,
			"min", minMCPRequestTimeout, "max", maxMCPRequestTimeout, "default", mcpDefaultTimeout)
		return mcpDefaultTimeout
	}
	return d
}

// WaitWithDeadline waits for all goroutines in wg to finish, but returns
// early if the deadline is reached. When the deadline fires, cancel is
// called to signal the in-flight goroutines to stop, so they exit promptly
// rather than running indefinitely in the background. Returns true if the
// deadline was hit (partial results), false if all goroutines completed in
// time.
func WaitWithDeadline(wg *sync.WaitGroup, cancel context.CancelFunc, deadline time.Duration) bool {
	done := make(chan struct{})
	safego.Go(func() {
		wg.Wait()
		close(done)
	})
	timer := time.NewTimer(deadline)
	defer timer.Stop()
	select {
	case <-done:
		return false
	case <-timer.C:
		cancel()
		return true
	}
}

// waitWithContextDeadline waits for all goroutines in wg to finish, returning
// early if ctx is canceled or deadline elapses. On either early exit, cancel
// is called to signal in-flight goroutines to stop promptly. Returns true if
// the wait ended early (canceled or timed out), false if all goroutines
// completed in time.
func waitWithContextDeadline(ctx context.Context, wg *sync.WaitGroup, cancel context.CancelFunc, deadline time.Duration) bool {
	if ctx == nil {
		ctx = context.Background()
	}
	done := make(chan struct{})
	safego.Go(func() {
		wg.Wait()
		close(done)
	})
	timer := time.NewTimer(deadline)
	defer timer.Stop()
	select {
	case <-done:
		return false
	case <-ctx.Done():
		cancel()
		return true
	case <-timer.C:
		cancel()
		return true
	}
}

// sanitizedErrorMessages maps error types to user-friendly messages that do
// not expose internal infrastructure details (#4753).
var sanitizedErrorMessages = httputil.SanitizedErrorMessages

// HandleK8sError delegates to handlers.HandleK8sError for backward compatibility
// within the mcp package.
func HandleK8sError(c *fiber.Ctx, err error) error {
	return httputil.HandleK8sError(c, err)
}

// clusterErrorTracker collects per-cluster failures during multi-cluster
// fan-out operations. Thread-safe via its own mutex.
type clusterErrorTracker struct {
	mu     sync.Mutex
	errors []k8shandlers.ClusterError
}

func (t *clusterErrorTracker) add(cluster string, err error) {
	errType := k8s.ClassifyError(err.Error())
	msg, ok := sanitizedErrorMessages[errType]
	if !ok {
		msg = "An internal error occurred"
	}
	slog.Info("[MCP] per-cluster error", "cluster", cluster, "errorType", errType, "error", err)
	t.mu.Lock()
	t.errors = append(t.errors, k8shandlers.ClusterError{
		Cluster:   cluster,
		ErrorType: errType,
		Message:   msg,
	})
	t.mu.Unlock()
}

// annotate adds partial-failure metadata to a response map when there were
// cluster errors. If all clusters succeeded, the response is unchanged.
func (t *clusterErrorTracker) annotate(resp fiber.Map) fiber.Map {
	t.mu.Lock()
	var errs []k8shandlers.ClusterError
	if len(t.errors) > 0 {
		errs = make([]k8shandlers.ClusterError, len(t.errors))
		copy(errs, t.errors)
	}
	t.mu.Unlock()
	if len(errs) > 0 {
		resp["partial"] = true
		resp["clusterErrors"] = errs
	}
	return resp
}

// mcpClient is the narrow interface MCPHandlers requires from the cluster
// layer (#25201, following the #17788 pattern landed for namespaces,
// topology and timeline in #17813). It lists only the methods the mcp
// subpackage calls; *k8s.MultiClusterClient satisfies it implicitly, so
// NewMCPHandlers keeps accepting the concrete type and route wiring is
// unchanged, while tests can substitute a simple mock.
type mcpClient interface {
	HealthyClusters(ctx context.Context) (healthy []k8s.ClusterInfo, offline []k8s.ClusterInfo, err error)
	ListClusters(ctx context.Context) ([]k8s.ClusterInfo, error)
	GetAllClusterHealth(ctx context.Context) ([]k8s.ClusterHealth, error)
	GetClusterHealth(ctx context.Context, contextName string) (*k8s.ClusterHealth, error)
	GetCachedHealth() map[string]*k8s.ClusterHealth
	MarkSlow(clusterName string)
	IsSlow(clusterName string) bool
	GetPods(ctx context.Context, contextName, namespace string) ([]k8s.PodInfo, error)
	GetNodes(ctx context.Context, contextName string) ([]k8s.NodeInfo, error)
	GetEvents(ctx context.Context, contextName, namespace string, limit int, fieldSelectors ...string) ([]k8s.Event, error)
	GetWarningEvents(ctx context.Context, contextName, namespace string, limit int) ([]k8s.Event, error)
	FindPodIssues(ctx context.Context, contextName, namespace string) ([]k8s.PodIssue, error)
	CheckSecurityIssues(ctx context.Context, contextName, namespace string) ([]k8s.SecurityIssue, error)
	FindDeploymentIssues(ctx context.Context, contextName, namespace string) ([]k8s.DeploymentIssue, error)
	GetDeployments(ctx context.Context, contextName, namespace string) ([]k8s.Deployment, error)
	GetServices(ctx context.Context, contextName, namespace string) ([]k8s.Service, error)
	GetJobs(ctx context.Context, contextName, namespace string) ([]k8s.Job, error)
	GetPodLogs(ctx context.Context, contextName, namespace, podName, container string, tailLines int64) (string, error)
	GetConfigMaps(ctx context.Context, contextName, namespace string) ([]k8s.ConfigMap, error)
	GetSecrets(ctx context.Context, contextName, namespace string) ([]k8s.Secret, error)
	GetServiceAccounts(ctx context.Context, contextName, namespace string) ([]k8s.ServiceAccount, error)
	GetPVCs(ctx context.Context, contextName, namespace string) ([]k8s.PVC, error)
	GetPVs(ctx context.Context, contextName string) ([]k8s.PV, error)
	GetIngresses(ctx context.Context, contextName, namespace string) ([]k8s.Ingress, error)
	GetNetworkPolicies(ctx context.Context, contextName, namespace string) ([]k8s.NetworkPolicy, error)
	GetResourceQuotas(ctx context.Context, contextName, namespace string) ([]k8s.ResourceQuota, error)
	GetLimitRanges(ctx context.Context, contextName, namespace string) ([]k8s.LimitRange, error)
	GetHPAs(ctx context.Context, contextName, namespace string) ([]k8s.HPA, error)
	GetReplicaSets(ctx context.Context, contextName, namespace string) ([]k8s.ReplicaSet, error)
	GetStatefulSets(ctx context.Context, contextName, namespace string) ([]k8s.StatefulSet, error)
	GetDaemonSets(ctx context.Context, contextName, namespace string) ([]k8s.DaemonSet, error)
	GetCronJobs(ctx context.Context, contextName, namespace string) ([]k8s.CronJob, error)
	GetFlatcarNodes(ctx context.Context, contextName string) ([]k8s.FlatcarNodeInfo, error)
	ListWorkloads(ctx context.Context, cluster, namespace, workloadType string) (*v1alpha1.WorkloadList, error)
	ListWorkloadsForCluster(ctx context.Context, contextName, namespace, workloadType string) ([]v1alpha1.Workload, error)
	ListNamespacesWithDetails(ctx context.Context, contextName string) ([]models.NamespaceDetails, error)
	GetGPUNodes(ctx context.Context, contextName string) ([]k8s.GPUNode, error)
	GetGPUNodeHealth(ctx context.Context, contextName string) ([]k8s.GPUNodeHealthStatus, error)
	GetGPUHealthCronJobStatus(ctx context.Context, contextName string) (*k8s.GPUHealthCronJobStatus, error)
	GetNVIDIAOperatorStatus(ctx context.Context, contextName string) (*k8s.NVIDIAOperatorStatus, error)
	EnsureNamespaceExists(ctx context.Context, contextName, namespace string) error
	CreateOrUpdateResourceQuota(ctx context.Context, contextName string, spec k8s.ResourceQuotaSpec) (*k8s.ResourceQuota, error)
	DeleteResourceQuota(ctx context.Context, contextName, namespace, name string) error
	GetClient(contextName string) (kubernetes.Interface, error)
	GetDynamicClient(contextName string) (dynamic.Interface, error)
	GetRestConfig(contextName string) (*rest.Config, error)
}

// MCPHandlers handles MCP-related API endpoints
type MCPHandlers struct {
	bridge         *mcp.Bridge
	k8sClient      mcpClient
	store          store.Store
	requestTimeout time.Duration
}

// requestContext returns the request's UserContext so cancellation, deadlines,
// and trace values propagate to downstream Kubernetes and MCP calls. Unlike
// c.Context() (*fasthttp.RequestCtx), UserContext cancels on request context
// cancellation and is not recycled by fasthttp on early handler return.
func (h *MCPHandlers) requestContext(c *fiber.Ctx) context.Context {
	if c != nil {
		if ctx := c.UserContext(); ctx != nil {
			return ctx
		}
	}
	return context.Background()
}

// defaultTimeout returns the configured per-request timeout, falling back to
// resolveMCPDefaultTimeout when requestTimeout is not explicitly set.
func (h *MCPHandlers) defaultTimeout() time.Duration {
	if h != nil && h.requestTimeout > 0 {
		return h.requestTimeout
	}
	return resolveMCPDefaultTimeout()
}

// withRequestTimeout derives a bounded context from the request's UserContext.
func (h *MCPHandlers) withRequestTimeout(c *fiber.Ctx, timeout time.Duration) (context.Context, context.CancelFunc) {
	return context.WithTimeout(h.requestContext(c), timeout)
}

// NewMCPHandlers creates a new MCP handlers instance.
// Accepts the full *k8s.MultiClusterClient at the call-site but stores it as
// the narrow mcpClient interface so tests can substitute a simple mock.
// A nil concrete client is normalized to a nil interface: storing a typed
// nil pointer would make `h.k8sClient == nil` false everywhere while every
// method call still panicked, breaking the 45+ nil guards below.
func NewMCPHandlers(bridge *mcp.Bridge, k8sClient *k8s.MultiClusterClient, s store.Store) *MCPHandlers {
	var client mcpClient
	if k8sClient != nil {
		client = k8sClient
	}
	return &MCPHandlers{
		bridge:    bridge,
		k8sClient: client,
		store:     s,
	}
}

// GetStatus returns the MCP bridge status
func (h *MCPHandlers) GetStatus(c *fiber.Ctx) error {
	status := fiber.Map{
		"k8sClient": h.k8sClient != nil,
	}

	if h.bridge != nil {
		bridgeStatus := h.bridge.Status()
		status["mcpBridge"] = bridgeStatus
	} else {
		status["mcpBridge"] = fiber.Map{"available": false}
	}

	return c.JSON(status)
}

// GetOpsTools returns available kubestellar-ops tools
func (h *MCPHandlers) GetOpsTools(c *fiber.Ctx) error {
	if h.bridge == nil {
		return c.Status(503).JSON(fiber.Map{"error": "MCP bridge not available"})
	}

	tools := h.bridge.GetOpsTools()
	return c.JSON(fiber.Map{"tools": tools})
}

// GetDeployTools returns available kubestellar-deploy tools
func (h *MCPHandlers) GetDeployTools(c *fiber.Ctx) error {
	if h.bridge == nil {
		return c.Status(503).JSON(fiber.Map{"error": "MCP bridge not available"})
	}

	tools := h.bridge.GetDeployTools()
	return c.JSON(fiber.Map{"tools": tools})
}
