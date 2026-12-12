package gitops

import (
	"bufio"
	"bytes"
	"context"
	"fmt"
	"log/slog"
	"os/exec"
	"strings"
	"sync"
	"time"

	"github.com/gofiber/fiber/v2"

	"github.com/kubestellar/console/pkg/api/handlers/internal/httputil"
	"github.com/kubestellar/console/pkg/api/handlers/mcp"
	"github.com/kubestellar/console/pkg/safego"
)

// OperatorFrameworkResource is one row of the Operator Framework card: either
// an OLM install plan or a catalog source, discriminated by Kind.
type OperatorFrameworkResource struct {
	Kind      string `json:"kind"`
	Name      string `json:"name"`
	Namespace string `json:"namespace"`
	// Phase carries the resource's status phase: an install plan's
	// status.phase (Complete / Installing / RequiresApproval / Failed) or
	// a catalog source's connection state (READY / CONNECTING / ...).
	Phase string `json:"phase"`
	// Source names the install plan's catalog source, or the catalog
	// source's image registry.
	Source string `json:"source,omitempty"`
	// CSVNames are the cluster service versions an install plan installs,
	// joined for display.
	CSVNames string `json:"csvNames,omitempty"`
	Cluster  string `json:"cluster,omitempty"`
}

// installPlanPerClusterTimeout bounds per-cluster OLM install plan and
// catalog source queries.
const installPlanPerClusterTimeout = 30 * time.Second

const (
	// operatorFrameworkKindInstallPlan marks an OLM install plan row.
	operatorFrameworkKindInstallPlan = "InstallPlan"
	// operatorFrameworkKindCatalogSource marks an OLM catalog source row.
	operatorFrameworkKindCatalogSource = "CatalogSource"
)

// ListOperatorFramework returns OLM install plans and catalog sources across
// clusters, the Operator Framework resources the existing operator_status /
// operator_subscriptions cards do not cover (issue console-marketplace#1324).
func (h *GitOpsHandlers) ListOperatorFramework(c *fiber.Ctx) error {
	cluster := c.Query("cluster")

	// SECURITY: Validate cluster name before passing to kubectl CLI
	if cluster != "" {
		if err := validateK8sName(cluster, "cluster"); err != nil {
			slog.Warn("[gitops] invalid cluster parameter (operator-framework)", "error", err)
			return c.Status(400).JSON(fiber.Map{"error": "invalid cluster parameter"})
		}
	}

	if cluster != "" {
		ctx, cancel := context.WithTimeout(c.Context(), installPlanPerClusterTimeout)
		defer cancel()
		resources, fetchErr := h.getOperatorFrameworkForClusterWithError(ctx, cluster)
		resp := fiber.Map{"operatorFramework": resources}
		if fetchErr != nil {
			slog.Warn("[GitOps] operator framework fetch failed for cluster", "cluster", cluster, "error", fetchErr)
			resp["clusterErrors"] = []string{fmt.Sprintf("%s: failed to fetch operator framework resources", cluster)}
		}
		return c.JSON(resp)
	}

	if h.k8sClient != nil {
		clusters, _, err := h.k8sClient.HealthyClusters(c.Context())
		if err != nil {
			slog.Warn("[GitOps] error listing healthy clusters for operator framework", "error", err)
			return c.Status(500).JSON(fiber.Map{"error": "internal server error", "operatorFramework": []OperatorFrameworkResource{}})
		}

		var wg sync.WaitGroup
		var mu sync.Mutex
		allResources := make([]OperatorFrameworkResource, 0)
		// Surface per-cluster errors so the frontend can indicate which
		// clusters failed rather than showing a silent empty state (#7545).
		clusterErrors := make([]string, 0)

		for _, cl := range clusters {
			clusterName := cl.Name
			wg.Add(1)
			safego.GoWith("gitops-operator-framework/"+clusterName, func() {
				defer wg.Done()
				subprocessSem <- struct{}{}        // acquire
				defer func() { <-subprocessSem }() // release
				ctx, cancel := context.WithTimeout(c.Context(), installPlanPerClusterTimeout)
				defer cancel()

				resources, fetchErr := h.getOperatorFrameworkForClusterWithError(ctx, clusterName)
				mu.Lock()
				if fetchErr != nil {
					slog.Warn("[GitOps] operator framework fetch failed for cluster", "cluster", clusterName, "error", fetchErr)
					clusterErrors = append(clusterErrors, fmt.Sprintf("%s: failed to fetch operator framework resources", clusterName))
				}
				if len(resources) > 0 {
					allResources = append(allResources, resources...)
				}
				mu.Unlock()
			})
		}

		wg.Wait()
		resp := fiber.Map{"operatorFramework": allResources}
		if len(clusterErrors) > 0 {
			resp["clusterErrors"] = clusterErrors
		}
		return c.JSON(resp)
	}

	ctx, cancel := context.WithTimeout(c.Context(), installPlanPerClusterTimeout)
	defer cancel()
	resources := h.getOperatorFrameworkForCluster(ctx, "")
	return c.JSON(fiber.Map{"operatorFramework": resources})
}

// StreamOperatorFramework streams operator framework resources per cluster via SSE
func (h *GitOpsHandlers) StreamOperatorFramework(c *fiber.Ctx) error {
	cluster := c.Query("cluster")

	// SECURITY: Validate cluster name before passing to kubectl CLI
	if cluster != "" {
		if err := validateK8sName(cluster, "cluster"); err != nil {
			slog.Warn("[gitops] invalid cluster parameter (stream-operator-framework)", "error", err)
			return c.Status(400).JSON(fiber.Map{"error": "invalid cluster parameter"})
		}
	}

	if httputil.IsDemoMode(c) {
		return mcp.StreamDemoSSE(c, "operatorFramework", []OperatorFrameworkResource{})
	}

	if h.k8sClient == nil {
		return httputil.ErrNoClusterAccess(c)
	}

	requestCtx := c.UserContext()

	if cluster != "" {
		c.Set("Content-Type", "text/event-stream")
		c.Set("Cache-Control", "no-cache")
		c.Set("Connection", "keep-alive")
		c.Set("X-Accel-Buffering", "no")
		c.Context().SetBodyStreamWriter(func(w *bufio.Writer) {
			mcp.WriteSSEEvent(w, "connected", fiber.Map{"status": "streaming"})
			ctx, cancel := context.WithTimeout(requestCtx, installPlanPerClusterTimeout)
			defer cancel()
			resources := h.getOperatorFrameworkForCluster(ctx, cluster)
			mcp.WriteSSEEvent(w, "cluster_data", fiber.Map{
				"cluster":           cluster,
				"operatorFramework": resources,
				"source":            "k8s",
			})
			mcp.WriteSSEEvent(w, "done", fiber.Map{"totalClusters": 1, "completedClusters": 1})
		})
		return nil
	}

	clusters, _, err := h.k8sClient.HealthyClusters(c.Context())
	if err != nil {
		return httputil.HandleK8sError(c, err)
	}

	c.Set("Content-Type", "text/event-stream")
	c.Set("Cache-Control", "no-cache")
	c.Set("Connection", "keep-alive")
	c.Set("X-Accel-Buffering", "no")

	c.Context().SetBodyStreamWriter(func(w *bufio.Writer) {
		mcp.WriteSSEEvent(w, "connected", fiber.Map{"status": "streaming"})

		var wg sync.WaitGroup
		var mu sync.Mutex
		completedClusters := 0
		totalClusters := len(clusters)

		for _, cl := range clusters {
			clusterName := cl.Name
			wg.Add(1)
			safego.GoWith("gitops-operator-framework-stream/"+clusterName, func() {
				defer wg.Done()
				subprocessSem <- struct{}{}        // acquire
				defer func() { <-subprocessSem }() // release
				ctx, cancel := context.WithTimeout(requestCtx, installPlanPerClusterTimeout)
				defer cancel()

				resources, fetchErr := h.getOperatorFrameworkForClusterWithError(ctx, clusterName)
				mu.Lock()
				completedClusters++
				// Emit cluster_error when a fetch fails so the frontend
				// can distinguish "no resources" from "query failed" (#7546).
				if fetchErr != nil {
					slog.Error("[GitOpsOperatorFramework] cluster fetch failed", "cluster", clusterName, "error", fetchErr)
					mcp.WriteSSEEvent(w, "cluster_error", fiber.Map{
						"cluster": clusterName,
						"error":   "cluster query failed",
					})
				} else {
					mcp.WriteSSEEvent(w, "cluster_data", fiber.Map{
						"cluster":           clusterName,
						"operatorFramework": resources,
						"source":            "k8s",
					})
				}
				mu.Unlock()
			})
		}

		wg.Wait()
		mcp.WriteSSEEvent(w, "done", fiber.Map{
			"totalClusters":     totalClusters,
			"completedClusters": completedClusters,
		})
	})

	return nil
}

// getOperatorFrameworkForCluster lists install plans and catalog sources on
// one cluster, logging (not returning) any error.
func (h *GitOpsHandlers) getOperatorFrameworkForCluster(ctx context.Context, cluster string) []OperatorFrameworkResource {
	resources, err := h.fetchOperatorFrameworkFromCluster(ctx, cluster)
	if err != nil {
		slog.Warn("[GitOps] operator framework fetch failed for cluster", "cluster", cluster, "error", err)
	}
	return resources
}

// getOperatorFrameworkForClusterWithError lists install plans and catalog
// sources on one cluster, returning both rows and error.
func (h *GitOpsHandlers) getOperatorFrameworkForClusterWithError(ctx context.Context, cluster string) ([]OperatorFrameworkResource, error) {
	return h.fetchOperatorFrameworkFromCluster(ctx, cluster)
}

// fetchOperatorFrameworkFromCluster runs the two kubectl jsonpath queries
// (install plans, catalog sources) and merges the parsed rows. A query
// failure on one resource kind is logged and yields an empty list for that
// kind, not a whole-cluster failure — mirroring how the two existing OLM
// cards tolerate a cluster without OLM installed.
func (h *GitOpsHandlers) fetchOperatorFrameworkFromCluster(ctx context.Context, cluster string) ([]OperatorFrameworkResource, error) {
	resources := make([]OperatorFrameworkResource, 0)

	installPlans, installPlanErr := h.queryClusterRows(ctx, cluster,
		"installplans.operators.coreos.com",
		`{range .items[*]}{.metadata.name}{"\t"}{.metadata.namespace}{"\t"}{.spec.sourceName}{"\t"}{.status.phase}{"\n"}{end}`,
		operatorFrameworkKindInstallPlan)
	if installPlanErr != nil {
		slog.Warn("[GitOps] kubectl get installplans failed", "cluster", cluster, "error", installPlanErr)
	} else {
		resources = append(resources, installPlans...)
	}

	catalogSources, catalogSourceErr := h.queryClusterRows(ctx, cluster,
		"catalogsources.operators.coreos.com",
		`{range .items[*]}{.metadata.name}{"\t"}{.metadata.namespace}{"\t"}{.spec.image}{"\t"}{.status.connectionState.lastObservedState}{"\n"}{end}`,
		operatorFrameworkKindCatalogSource)
	if catalogSourceErr != nil {
		slog.Warn("[GitOps] kubectl get catalogsources failed", "cluster", cluster, "error", catalogSourceErr)
	} else {
		resources = append(resources, catalogSources...)
	}

	// A cluster without OLM answers both queries with a not-found error, so
	// neither kind returned rows: report that as the cluster's error, matching
	// the sibling OLM cards' per-cluster error surfacing (#7545, #7546).
	if len(installPlans) == 0 && len(catalogSources) == 0 && installPlanErr != nil && catalogSourceErr != nil {
		return resources, fmt.Errorf("operator framework query failed for both resource kinds: %w", installPlanErr)
	}

	return resources, nil
}

// queryClusterRows runs one kubectl get with a tab-separated jsonpath
// expression and parses each row into an OperatorFrameworkResource. The
// third column is the source (spec.sourceName for install plans, spec.image
// for catalog sources) and the fourth is the phase (status.phase vs
// status.connectionState.lastObservedState).
func (h *GitOpsHandlers) queryClusterRows(ctx context.Context, cluster, resource, jsonpathExpr, kind string) ([]OperatorFrameworkResource, error) {
	args := []string{"get", resource, "-A", "-o", "jsonpath=" + jsonpathExpr}
	if cluster != "" {
		args = append([]string{"--context", cluster}, args...)
	}

	cmd := exec.CommandContext(ctx, "kubectl", args...)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr

	if err := cmd.Run(); err != nil {
		if ctx.Err() == nil {
			slog.Warn("[GitOps] kubectl get failed", "resource", resource, "cluster", cluster, "error", err)
		}
		return []OperatorFrameworkResource{}, err
	}

	output := strings.TrimSpace(stdout.String())
	if output == "" {
		return []OperatorFrameworkResource{}, nil
	}

	lines := strings.Split(output, "\n")
	rows := make([]OperatorFrameworkResource, 0, len(lines))
	for _, line := range lines {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		fields := strings.Split(line, "\t")
		if len(fields) < 4 {
			continue
		}
		row := OperatorFrameworkResource{
			Kind:      kind,
			Name:      fields[0],
			Namespace: fields[1],
			Source:    fields[2],
			Phase:     fields[3],
			Cluster:   cluster,
		}
		rows = append(rows, row)
	}

	return rows, nil
}
