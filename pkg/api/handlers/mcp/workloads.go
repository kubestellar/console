package mcp

import (
	"context"
	"log/slog"
	"sync"

	"github.com/kubestellar/console/pkg/safego"

	"github.com/gofiber/fiber/v2"

	"github.com/kubestellar/console/pkg/api/handlers/internal/httputil"

	"github.com/kubestellar/console/pkg/apis/v1alpha1"
	"github.com/kubestellar/console/pkg/k8s"
)

// GetPods returns pods for a namespace/cluster
func (h *MCPHandlers) GetPods(c *fiber.Ctx) error {
	// Demo mode: return demo data immediately
	if httputil.IsDemoMode(c) {
		return httputil.DemoResponse(c, "pods", GetDemoPods())
	}

	cluster := c.Query("cluster")
	namespace := c.Query("namespace")
	labelSelector := c.Query("labelSelector")

	if err := mcpValidateClusterAndNamespace(cluster, namespace); err != nil {
		return err
	}
	if err := mcpValidateLabelSelector(labelSelector); err != nil {
		return err
	}

	// Try MCP bridge first for its richer functionality
	if h.bridge != nil {
		ctx, cancel := h.withRequestTimeout(c, h.defaultTimeout())
		defer cancel()

		pods, err := h.bridge.GetPods(ctx, cluster, namespace, labelSelector)
		if err == nil {
			return c.JSON(fiber.Map{"pods": pods, "source": "mcp"})
		}
		slog.Error("[MCP] bridge GetPods failed, falling back", "error", err)
	}

	// Fall back to direct k8s client
	if h.k8sClient != nil {
		// If no cluster specified, query all clusters in parallel
		if cluster == "" {
			hcCtx, hcCancel := h.withRequestTimeout(c, h.defaultTimeout())
			clusters, _, err := h.k8sClient.HealthyClusters(hcCtx)
			hcCancel()
			if err != nil {
				return HandleK8sError(c, err)
			}

			allPods, errTracker := queryAllClustersWithTimeout(h.requestContext(c), clusters, mcpExtendedTimeout,
				func(ctx context.Context, clusterName string) ([]k8s.PodInfo, error) {
					return h.k8sClient.GetPods(ctx, clusterName, namespace)
				})
			return c.JSON(errTracker.annotate(fiber.Map{"pods": allPods, "source": "k8s"}))
		}

		ctx, cancel := h.withRequestTimeout(c, h.defaultTimeout())
		defer cancel()

		pods, err := h.k8sClient.GetPods(ctx, cluster, namespace)
		if err != nil {
			return HandleK8sError(c, err)
		}
		if pods == nil {
			pods = make([]k8s.PodInfo, 0)
		}
		return c.JSON(fiber.Map{"pods": pods, "source": "k8s"})
	}

	return httputil.ErrNoClusterAccess(c)
}

// FindPodIssues returns pods with issues
func (h *MCPHandlers) FindPodIssues(c *fiber.Ctx) error {
	// Demo mode: return demo data immediately
	if httputil.IsDemoMode(c) {
		return httputil.DemoResponse(c, "issues", GetDemoPodIssues())
	}

	cluster := c.Query("cluster")
	namespace := c.Query("namespace")

	if err := mcpValidateClusterAndNamespace(cluster, namespace); err != nil {
		return err
	}

	// Try MCP bridge first
	if h.bridge != nil {
		ctx, cancel := h.withRequestTimeout(c, h.defaultTimeout())
		defer cancel()

		issues, err := h.bridge.FindPodIssues(ctx, cluster, namespace)
		if err == nil {
			return c.JSON(fiber.Map{"issues": issues, "source": "mcp"})
		}
		slog.Error("[MCP] bridge FindPodIssues failed, falling back", "error", err)
	}

	// Fall back to direct k8s client
	if h.k8sClient != nil {
		// If no cluster specified, query all clusters in parallel
		if cluster == "" {
			hcCtx, hcCancel := h.withRequestTimeout(c, h.defaultTimeout())
			clusters, _, err := h.k8sClient.HealthyClusters(hcCtx)
			hcCancel()
			if err != nil {
				return HandleK8sError(c, err)
			}

			allIssues, errTracker := queryAllClustersWithTimeout(h.requestContext(c), clusters, mcpExtendedTimeout,
				func(ctx context.Context, clusterName string) ([]k8s.PodIssue, error) {
					return h.k8sClient.FindPodIssues(ctx, clusterName, namespace)
				})
			return c.JSON(errTracker.annotate(fiber.Map{"issues": allIssues, "source": "k8s"}))
		}

		ctx, cancel := h.withRequestTimeout(c, h.defaultTimeout())
		defer cancel()

		issues, err := h.k8sClient.FindPodIssues(ctx, cluster, namespace)
		if err != nil {
			return HandleK8sError(c, err)
		}
		if issues == nil {
			issues = make([]k8s.PodIssue, 0)
		}
		return c.JSON(fiber.Map{"issues": issues, "source": "k8s"})
	}

	return httputil.ErrNoClusterAccess(c)
}

// FindDeploymentIssues returns deployments with issues
func (h *MCPHandlers) FindDeploymentIssues(c *fiber.Ctx) error {
	return h.withDemoFallback(c, "issues", GetDemoDeploymentIssues(), func(client mcpClient) error {
		cluster := c.Query("cluster")
		namespace := c.Query("namespace")

		if err := mcpValidateClusterAndNamespace(cluster, namespace); err != nil {
			return err
		}

		// If no cluster specified, query all clusters in parallel
		if cluster == "" {
			timeout := h.defaultTimeout()
			hcCtx, hcCancel := h.withRequestTimeout(c, timeout)
			clusters, _, err := client.HealthyClusters(hcCtx)
			hcCancel()
			if err != nil {
				return HandleK8sError(c, err)
			}

			allIssues, errTracker := queryAllClustersWithTimeout(h.requestContext(c), clusters, timeout,
				func(ctx context.Context, clusterName string) ([]k8s.DeploymentIssue, error) {
					return client.FindDeploymentIssues(ctx, clusterName, namespace)
				})
			return c.JSON(errTracker.annotate(fiber.Map{"issues": allIssues, "source": "k8s"}))
		}

		ctx, cancel := h.withRequestTimeout(c, h.defaultTimeout())
		defer cancel()
		issues, err := client.FindDeploymentIssues(ctx, cluster, namespace)
		if err != nil {
			return HandleK8sError(c, err)
		}
		if issues == nil {
			issues = make([]k8s.DeploymentIssue, 0)
		}
		return c.JSON(fiber.Map{"issues": issues, "source": "k8s"})
	})
}

// GetDeployments returns deployments with rollout status
func (h *MCPHandlers) GetDeployments(c *fiber.Ctx) error {
	return h.withDemoFallback(c, "deployments", GetDemoDeployments(), func(client mcpClient) error {
		cluster := c.Query("cluster")
		namespace := c.Query("namespace")

		if err := mcpValidateClusterAndNamespace(cluster, namespace); err != nil {
			return err
		}

		// If no cluster specified, query all clusters in parallel
		if cluster == "" {
			timeout := h.defaultTimeout()
			hcCtx, hcCancel := h.withRequestTimeout(c, timeout)
			clusters, _, err := client.HealthyClusters(hcCtx)
			hcCancel()
			if err != nil {
				return HandleK8sError(c, err)
			}

			allDeployments, _ := queryAllClustersWithTimeout(h.requestContext(c), clusters, timeout,
				func(ctx context.Context, clusterName string) ([]k8s.Deployment, error) {
					return client.GetDeployments(ctx, clusterName, namespace)
				})
			return c.JSON(fiber.Map{"deployments": allDeployments, "source": "k8s"})
		}

		ctx, cancel := h.withRequestTimeout(c, h.defaultTimeout())
		defer cancel()
		deployments, err := client.GetDeployments(ctx, cluster, namespace)
		if err != nil {
			return HandleK8sError(c, err)
		}
		if deployments == nil {
			deployments = make([]k8s.Deployment, 0)
		}
		return c.JSON(fiber.Map{"deployments": deployments, "source": "k8s"})
	})
}

// GetServices returns services from clusters
func (h *MCPHandlers) GetServices(c *fiber.Ctx) error {
	return h.withDemoFallback(c, "services", GetDemoServices(), func(client mcpClient) error {
		cluster := c.Query("cluster")
		namespace := c.Query("namespace")

		if err := mcpValidateClusterAndNamespace(cluster, namespace); err != nil {
			return err
		}

		if cluster == "" {
			clusterTimeout := h.defaultTimeout()
			hcCtx, hcCancel := h.withRequestTimeout(c, clusterTimeout)
			clusters, _, err := client.HealthyClusters(hcCtx)
			hcCancel()
			if err != nil {
				return HandleK8sError(c, err)
			}

			var wg sync.WaitGroup
			var mu sync.Mutex
			allServices := make([]k8s.Service, 0)
			// clusterCounts represents every cluster we contacted, even
			// those that returned zero services. Issue #6154: clusters
			// with zero services used to be completely omitted from the
			// aggregation response, which caused the frontend to think
			// the cluster did not exist rather than displaying "0
			// services". We now always include the cluster with its
			// service count.
			clusterCounts := make(map[string]int, len(clusters))
			for _, cl := range clusters {
				clusterCounts[cl.Name] = 0
			}

			clusterCtx, clusterCancel := context.WithCancel(h.requestContext(c))
			defer clusterCancel()

			sem := make(chan struct{}, maxConcurrentClusterQueries)
		loop:
			for _, cl := range clusters {
				if clusterCtx.Err() != nil {
					break
				}
				select {
				case <-clusterCtx.Done():
					break loop
				case sem <- struct{}{}:
				}
				if clusterCtx.Err() != nil {
					<-sem
					break
				}
				wg.Add(1)
				clusterName := cl.Name
				safego.GoWith("mcp-workloads/"+clusterName, func() {
					defer func() { <-sem }()
					defer wg.Done()
					ctx, cancel := context.WithTimeout(clusterCtx, clusterTimeout)
					defer cancel()

					services, err := client.GetServices(ctx, clusterName, namespace)
					if err != nil {
						slog.Warn("[GetServices] failed to fetch services for cluster", "cluster", clusterName, "error", err)
						return
					}
					mu.Lock()
					// Record the per-cluster count even when zero so
					// the response always represents every cluster.
					clusterCounts[clusterName] = len(services)
					if len(services) > 0 {
						allServices = append(allServices, services...)
					}
					mu.Unlock()
				})
			}

			waitWithContextDeadline(clusterCtx, &wg, clusterCancel, MaxResponseDeadline)

			// Serialize per-cluster counts as a stable slice so the
			// frontend can iterate it without worrying about map
			// ordering.
			type clusterServiceCount struct {
				Cluster  string `json:"cluster"`
				Services int    `json:"services"`
			}
			mu.Lock()
			servicesSnapshot := make([]k8s.Service, len(allServices))
			copy(servicesSnapshot, allServices)
			counts := make([]clusterServiceCount, 0, len(clusters))
			for _, cl := range clusters {
				counts = append(counts, clusterServiceCount{
					Cluster:  cl.Name,
					Services: clusterCounts[cl.Name],
				})
			}
			mu.Unlock()
			return c.JSON(fiber.Map{
				"services":      servicesSnapshot,
				"clusterCounts": counts,
				"source":        "k8s",
			})
		}

		ctx, cancel := h.withRequestTimeout(c, h.defaultTimeout())
		defer cancel()

		services, err := client.GetServices(ctx, cluster, namespace)
		if err != nil {
			return HandleK8sError(c, err)
		}
		if services == nil {
			services = make([]k8s.Service, 0)
		}
		return c.JSON(fiber.Map{"services": services, "source": "k8s"})
	})
}

// GetJobs returns jobs from clusters
func (h *MCPHandlers) GetJobs(c *fiber.Ctx) error {
	return h.withDemoFallback(c, "jobs", GetDemoJobs(), func(client mcpClient) error {
		cluster := c.Query("cluster")
		namespace := c.Query("namespace")

		if err := mcpValidateClusterAndNamespace(cluster, namespace); err != nil {
			return err
		}

		if cluster == "" {
			timeout := h.defaultTimeout()
			hcCtx, hcCancel := h.withRequestTimeout(c, timeout)
			clusters, _, err := client.HealthyClusters(hcCtx)
			hcCancel()
			if err != nil {
				return HandleK8sError(c, err)
			}

			allJobs, _ := queryAllClustersWithTimeout(h.requestContext(c), clusters, timeout,
				func(ctx context.Context, clusterName string) ([]k8s.Job, error) {
					return client.GetJobs(ctx, clusterName, namespace)
				})
			return c.JSON(fiber.Map{"jobs": allJobs, "source": "k8s"})
		}

		ctx, cancel := h.withRequestTimeout(c, h.defaultTimeout())
		defer cancel()

		jobs, err := client.GetJobs(ctx, cluster, namespace)
		if err != nil {
			return HandleK8sError(c, err)
		}
		if jobs == nil {
			jobs = make([]k8s.Job, 0)
		}
		return c.JSON(fiber.Map{"jobs": jobs, "source": "k8s"})
	})
}

// GetHPAs returns HPAs from clusters
func (h *MCPHandlers) GetHPAs(c *fiber.Ctx) error {
	return h.withDemoFallback(c, "hpas", GetDemoHPAs(), func(client mcpClient) error {
		cluster := c.Query("cluster")
		namespace := c.Query("namespace")

		if err := mcpValidateClusterAndNamespace(cluster, namespace); err != nil {
			return err
		}

		if cluster == "" {
			timeout := h.defaultTimeout()
			hcCtx, hcCancel := h.withRequestTimeout(c, timeout)
			clusters, _, err := client.HealthyClusters(hcCtx)
			hcCancel()
			if err != nil {
				return HandleK8sError(c, err)
			}

			allHPAs, _ := queryAllClustersWithTimeout(h.requestContext(c), clusters, timeout,
				func(ctx context.Context, clusterName string) ([]k8s.HPA, error) {
					return client.GetHPAs(ctx, clusterName, namespace)
				})
			return c.JSON(fiber.Map{"hpas": allHPAs, "source": "k8s"})
		}

		ctx, cancel := h.withRequestTimeout(c, h.defaultTimeout())
		defer cancel()

		hpas, err := client.GetHPAs(ctx, cluster, namespace)
		if err != nil {
			return HandleK8sError(c, err)
		}
		if hpas == nil {
			hpas = make([]k8s.HPA, 0)
		}
		return c.JSON(fiber.Map{"hpas": hpas, "source": "k8s"})
	})
}

// GetReplicaSets returns ReplicaSets from clusters
func (h *MCPHandlers) GetReplicaSets(c *fiber.Ctx) error {
	return h.withDemoFallback(c, "replicasets", GetDemoReplicaSets(), func(client mcpClient) error {
		cluster := c.Query("cluster")
		namespace := c.Query("namespace")

		if err := mcpValidateClusterAndNamespace(cluster, namespace); err != nil {
			return err
		}

		if cluster == "" {
			timeout := h.defaultTimeout()
			hcCtx, hcCancel := h.withRequestTimeout(c, timeout)
			clusters, _, err := client.HealthyClusters(hcCtx)
			hcCancel()
			if err != nil {
				return HandleK8sError(c, err)
			}

			allItems, _ := queryAllClustersWithTimeout(h.requestContext(c), clusters, timeout,
				func(ctx context.Context, clusterName string) ([]k8s.ReplicaSet, error) {
					return client.GetReplicaSets(ctx, clusterName, namespace)
				})
			return c.JSON(fiber.Map{"replicasets": allItems, "source": "k8s"})
		}

		ctx, cancel := h.withRequestTimeout(c, h.defaultTimeout())
		defer cancel()

		items, err := client.GetReplicaSets(ctx, cluster, namespace)
		if err != nil {
			return HandleK8sError(c, err)
		}
		if items == nil {
			items = make([]k8s.ReplicaSet, 0)
		}
		return c.JSON(fiber.Map{"replicasets": items, "source": "k8s"})
	})
}

// GetStatefulSets returns StatefulSets from clusters
func (h *MCPHandlers) GetStatefulSets(c *fiber.Ctx) error {
	return h.withDemoFallback(c, "statefulsets", GetDemoStatefulSets(), func(client mcpClient) error {
		cluster := c.Query("cluster")
		namespace := c.Query("namespace")

		if err := mcpValidateClusterAndNamespace(cluster, namespace); err != nil {
			return err
		}

		if cluster == "" {
			timeout := h.defaultTimeout()
			hcCtx, hcCancel := h.withRequestTimeout(c, timeout)
			clusters, _, err := client.HealthyClusters(hcCtx)
			hcCancel()
			if err != nil {
				return HandleK8sError(c, err)
			}

			allItems, _ := queryAllClustersWithTimeout(h.requestContext(c), clusters, timeout,
				func(ctx context.Context, clusterName string) ([]k8s.StatefulSet, error) {
					return client.GetStatefulSets(ctx, clusterName, namespace)
				})
			return c.JSON(fiber.Map{"statefulsets": allItems, "source": "k8s"})
		}

		ctx, cancel := h.withRequestTimeout(c, h.defaultTimeout())
		defer cancel()

		items, err := client.GetStatefulSets(ctx, cluster, namespace)
		if err != nil {
			return HandleK8sError(c, err)
		}
		if items == nil {
			items = make([]k8s.StatefulSet, 0)
		}
		return c.JSON(fiber.Map{"statefulsets": items, "source": "k8s"})
	})
}

// GetDaemonSets returns DaemonSets from clusters
func (h *MCPHandlers) GetDaemonSets(c *fiber.Ctx) error {
	return h.withDemoFallback(c, "daemonsets", GetDemoDaemonSets(), func(client mcpClient) error {
		cluster := c.Query("cluster")
		namespace := c.Query("namespace")

		if err := mcpValidateClusterAndNamespace(cluster, namespace); err != nil {
			return err
		}

		if cluster == "" {
			timeout := h.defaultTimeout()
			hcCtx, hcCancel := h.withRequestTimeout(c, timeout)
			clusters, _, err := client.HealthyClusters(hcCtx)
			hcCancel()
			if err != nil {
				return HandleK8sError(c, err)
			}

			allItems, _ := queryAllClustersWithTimeout(h.requestContext(c), clusters, timeout,
				func(ctx context.Context, clusterName string) ([]k8s.DaemonSet, error) {
					return client.GetDaemonSets(ctx, clusterName, namespace)
				})
			return c.JSON(fiber.Map{"daemonsets": allItems, "source": "k8s"})
		}

		ctx, cancel := h.withRequestTimeout(c, h.defaultTimeout())
		defer cancel()

		items, err := client.GetDaemonSets(ctx, cluster, namespace)
		if err != nil {
			return HandleK8sError(c, err)
		}
		if items == nil {
			items = make([]k8s.DaemonSet, 0)
		}
		return c.JSON(fiber.Map{"daemonsets": items, "source": "k8s"})
	})
}

// GetCronJobs returns CronJobs from clusters
func (h *MCPHandlers) GetCronJobs(c *fiber.Ctx) error {
	return h.withDemoFallback(c, "cronjobs", GetDemoCronJobs(), func(client mcpClient) error {
		cluster := c.Query("cluster")
		namespace := c.Query("namespace")

		if err := mcpValidateClusterAndNamespace(cluster, namespace); err != nil {
			return err
		}

		if cluster == "" {
			timeout := h.defaultTimeout()
			hcCtx, hcCancel := h.withRequestTimeout(c, timeout)
			clusters, _, err := client.HealthyClusters(hcCtx)
			hcCancel()
			if err != nil {
				return HandleK8sError(c, err)
			}

			allItems, _ := queryAllClustersWithTimeout(h.requestContext(c), clusters, timeout,
				func(ctx context.Context, clusterName string) ([]k8s.CronJob, error) {
					return client.GetCronJobs(ctx, clusterName, namespace)
				})
			return c.JSON(fiber.Map{"cronjobs": allItems, "source": "k8s"})
		}

		ctx, cancel := h.withRequestTimeout(c, h.defaultTimeout())
		defer cancel()

		items, err := client.GetCronJobs(ctx, cluster, namespace)
		if err != nil {
			return HandleK8sError(c, err)
		}
		if items == nil {
			items = make([]k8s.CronJob, 0)
		}
		return c.JSON(fiber.Map{"cronjobs": items, "source": "k8s"})
	})
}

// GetWorkloads returns an aggregate view of workloads (Deployments, StatefulSets,
// DaemonSets) from clusters. This is the non-streaming counterpart of
// GetWorkloadsStream, used by the widget export system (/api/mcp/workloads).
func (h *MCPHandlers) GetWorkloads(c *fiber.Ctx) error {
	return h.withDemoFallback(c, "workloads", GetDemoWorkloads(), func(client mcpClient) error {
		cluster := c.Query("cluster")
		namespace := c.Query("namespace")
		workloadType := c.Query("type")

		if err := mcpValidateClusterAndNamespace(cluster, namespace); err != nil {
			return err
		}
		if err := mcpValidateWorkloadType(workloadType); err != nil {
			return err
		}

		ctx, cancel := h.withRequestTimeout(c, MaxResponseDeadline)
		defer cancel()

		list, err := client.ListWorkloads(ctx, cluster, namespace, workloadType)
		if err != nil {
			slog.Error("[MCP] internal error listing workloads", "error", err)
			return c.Status(500).JSON(fiber.Map{"error": "internal server error"})
		}

		workloads := make([]v1alpha1.Workload, 0)
		if list != nil && list.Items != nil {
			workloads = list.Items
		}

		return c.JSON(fiber.Map{"workloads": workloads, "source": "k8s"})
	})
}
