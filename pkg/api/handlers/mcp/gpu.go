package mcp

import (
	"context"

	"github.com/gofiber/fiber/v2"

	"github.com/kubestellar/console/pkg/api/handlers/internal/httputil"

	"github.com/kubestellar/console/pkg/k8s"
)

// GetGPUNodes returns nodes with GPU resources
func (h *MCPHandlers) GetGPUNodes(c *fiber.Ctx) error {
	// Demo mode: return demo data immediately
	if httputil.IsDemoMode(c) {
		return httputil.DemoResponse(c, "nodes", GetDemoGPUNodes())
	}

	cluster := c.Query("cluster")
	if err := mcpValidateName("cluster", cluster); err != nil {
		return err
	}

	if h.k8sClient != nil {
		// If no cluster specified, query all clusters in parallel
		if cluster == "" {
			hcCtx, hcCancel := h.withRequestTimeout(c, h.defaultTimeout())
			clusters, _, err := h.k8sClient.HealthyClusters(hcCtx)
			hcCancel()
			if err != nil {
				return HandleK8sError(c, err)
			}

			allNodes, errTracker := queryAllClustersWithTimeout(h.requestContext(c), clusters, mcpExtendedTimeout,
				func(ctx context.Context, clusterName string) ([]k8s.GPUNode, error) {
					return h.k8sClient.GetGPUNodes(ctx, clusterName)
				})
			return c.JSON(errTracker.annotate(fiber.Map{"nodes": allNodes, "source": "k8s"}))
		}

		ctx, cancel := h.withRequestTimeout(c, mcpExtendedTimeout)
		defer cancel()

		nodes, err := h.k8sClient.GetGPUNodes(ctx, cluster)
		if err != nil {
			return HandleK8sError(c, err)
		}
		if nodes == nil {
			nodes = make([]k8s.GPUNode, 0)
		}
		return c.JSON(fiber.Map{"nodes": nodes, "source": "k8s"})
	}

	return httputil.ErrNoClusterAccess(c)
}

// GetGPUNodeHealth returns proactive health check results for GPU nodes
func (h *MCPHandlers) GetGPUNodeHealth(c *fiber.Ctx) error {
	if httputil.IsDemoMode(c) {
		return httputil.DemoResponse(c, "nodes", GetDemoGPUNodeHealth())
	}

	cluster := c.Query("cluster")
	if err := mcpValidateName("cluster", cluster); err != nil {
		return err
	}

	if h.k8sClient != nil {
		if cluster == "" {
			hcCtx, hcCancel := h.withRequestTimeout(c, h.defaultTimeout())
			clusters, _, err := h.k8sClient.HealthyClusters(hcCtx)
			hcCancel()
			if err != nil {
				return HandleK8sError(c, err)
			}

			allNodes, errTracker := queryAllClustersWithTimeout(h.requestContext(c), clusters, mcpExtendedTimeout,
				func(ctx context.Context, clusterName string) ([]k8s.GPUNodeHealthStatus, error) {
					return h.k8sClient.GetGPUNodeHealth(ctx, clusterName)
				})
			return c.JSON(errTracker.annotate(fiber.Map{"nodes": allNodes, "source": "k8s"}))
		}

		ctx, cancel := h.withRequestTimeout(c, mcpExtendedTimeout)
		defer cancel()

		nodes, err := h.k8sClient.GetGPUNodeHealth(ctx, cluster)
		if err != nil {
			return HandleK8sError(c, err)
		}
		if nodes == nil {
			nodes = make([]k8s.GPUNodeHealthStatus, 0)
		}
		return c.JSON(fiber.Map{"nodes": nodes, "source": "k8s"})
	}

	return httputil.ErrNoClusterAccess(c)
}

// GetGPUHealthCronJobStatus returns the installation status of the GPU health CronJob
func (h *MCPHandlers) GetGPUHealthCronJobStatus(c *fiber.Ctx) error {
	if httputil.IsDemoMode(c) {
		return c.JSON(fiber.Map{"status": k8s.GPUHealthCronJobStatus{CanInstall: true}})
	}

	cluster := c.Query("cluster")
	if cluster == "" {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": "cluster parameter is required"})
	}
	if err := mcpValidateName("cluster", cluster); err != nil {
		return err
	}

	if h.k8sClient == nil {
		return httputil.ErrNoClusterAccess(c)
	}

	ctx, cancel := h.withRequestTimeout(c, h.defaultTimeout())
	defer cancel()

	status, err := h.k8sClient.GetGPUHealthCronJobStatus(ctx, cluster)
	if err != nil {
		return HandleK8sError(c, err)
	}
	return c.JSON(fiber.Map{"status": status})
}

// InstallGPUHealthCronJob and UninstallGPUHealthCronJob were removed in #7993
// Phase 3e — these user-initiated tooling installs now go through kc-agent at
// `/gpu-health-cronjob` (POST/DELETE), which runs under the user's own
// kubeconfig instead of the backend pod ServiceAccount. The shared
// pkg/k8s.MultiClusterClient.InstallGPUHealthCronJob /
// UninstallGPUHealthCronJob methods stay — kc-agent calls them. See
// pkg/agent/server_gpu_health.go.

// GetGPUHealthCronJobResults returns the latest health check results from the ConfigMap.
// This is the endpoint used by the AlertsContext to evaluate gpu_health_cronjob conditions.
func (h *MCPHandlers) GetGPUHealthCronJobResults(c *fiber.Ctx) error {
	if httputil.IsDemoMode(c) {
		return c.JSON(fiber.Map{"results": []k8s.GPUHealthCheckResult{}})
	}

	cluster := c.Query("cluster")
	if cluster == "" {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": "cluster parameter is required"})
	}
	if err := mcpValidateName("cluster", cluster); err != nil {
		return err
	}

	if h.k8sClient == nil {
		return httputil.ErrNoClusterAccess(c)
	}

	ctx, cancel := h.withRequestTimeout(c, h.defaultTimeout())
	defer cancel()

	status, err := h.k8sClient.GetGPUHealthCronJobStatus(ctx, cluster)
	if err != nil {
		return HandleK8sError(c, err)
	}
	return c.JSON(fiber.Map{"results": status.LastResults, "cluster": cluster})
}

// GetNVIDIAOperatorStatus returns NVIDIA GPU and Network operator status
func (h *MCPHandlers) GetNVIDIAOperatorStatus(c *fiber.Ctx) error {
	// Demo mode: return demo data immediately
	if httputil.IsDemoMode(c) {
		return httputil.DemoResponse(c, "operators", GetDemoNVIDIAOperatorStatus())
	}

	cluster := c.Query("cluster")
	if err := mcpValidateName("cluster", cluster); err != nil {
		return err
	}

	if h.k8sClient != nil {
		// If no cluster specified, query all clusters in parallel
		if cluster == "" {
			timeout := h.defaultTimeout()
			hcCtx, hcCancel := h.withRequestTimeout(c, timeout)
			clusters, _, err := h.k8sClient.HealthyClusters(hcCtx)
			hcCancel()
			if err != nil {
				return HandleK8sError(c, err)
			}

			allStatus, errTracker := queryAllClustersWithTimeout(h.requestContext(c), clusters, timeout,
				func(ctx context.Context, clusterName string) ([]*k8s.NVIDIAOperatorStatus, error) {
					status, err := h.k8sClient.GetNVIDIAOperatorStatus(ctx, clusterName)
					if err != nil {
						return nil, err
					}
					if status.GPUOperator != nil || status.NetworkOperator != nil {
						return []*k8s.NVIDIAOperatorStatus{status}, nil
					}
					return nil, nil
				})
			return c.JSON(errTracker.annotate(fiber.Map{"operators": allStatus, "source": "k8s"}))
		}

		ctx, cancel := h.withRequestTimeout(c, h.defaultTimeout())
		defer cancel()

		status, err := h.k8sClient.GetNVIDIAOperatorStatus(ctx, cluster)
		if err != nil {
			return HandleK8sError(c, err)
		}
		return c.JSON(fiber.Map{"operators": []*k8s.NVIDIAOperatorStatus{status}, "source": "k8s"})
	}

	return httputil.ErrNoClusterAccess(c)
}
