package agent

import (
	"context"
	"log/slog"
	"net/http"
	"sync"

	"github.com/kubestellar/console/pkg/safego"
	"github.com/kubestellar/console/pkg/sanitize"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/runtime/schema"
)

// Metal3-specific constants — no magic numbers (issue console-marketplace#1322).
const (
	// metal3HostResource is the plural resource name for the BareMetalHost
	// CRD (metal3.io API group).
	metal3HostResource = "baremetalhosts"

	// metal3Group is the API group for Metal3 CRDs.
	metal3Group = "metal3.io"

	// metal3CRDVersion is the served version of the BareMetalHost CRD.
	metal3CRDVersion = "v1alpha1"
)

// metal3StatusResponse is the JSON response shape for /metal3-status.
type metal3StatusResponse struct {
	Status string       `json:"status"`
	Hosts  []metal3Host `json:"hosts"`
}

// metal3Host represents one BareMetalHost.
type metal3Host struct {
	Name      string `json:"name"`
	Namespace string `json:"namespace"`
	// ProvisioningState is the BareMetalHost status.provisioning.state
	// (available / provisioning / provisioned / deprovisioning / error).
	ProvisioningState string `json:"provisioningState"`
	// BMCPowered reports the BMC power state when known.
	BMCPowered string `json:"bmcPowered"`
	// Online is the spec.online desired-power flag.
	Online  bool   `json:"online"`
	Cluster string `json:"cluster,omitempty"`
}

// handleMetal3Status aggregates BareMetalHost provisioning and BMC status
// across all deduplicated clusters.
// Route: GET /metal3-status
func (s *Server) handleMetal3Status(w http.ResponseWriter, r *http.Request) {
	s.setCORSHeaders(w, r)
	w.Header().Set("Content-Type", "application/json")

	if r.Method == "OPTIONS" {
		w.WriteHeader(http.StatusNoContent)
		return
	}

	// SECURITY: Validate token when configured (#7000)
	if !s.validateToken(r) {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}

	if s.k8sClient == nil {
		writeJSON(w, metal3StatusResponse{
			Status: "NotInstalled",
			Hosts:  []metal3Host{},
		})
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), agentExtendedTimeout)
	defer cancel()

	// Use DeduplicatedClusters to avoid double-counting the same physical
	// cluster reachable via multiple kubeconfig contexts.
	clusters, err := s.k8sClient.DeduplicatedClusters(ctx)
	if err != nil {
		slog.Warn("metal3: failed to list clusters", "error", err)
		writeJSONError(w, http.StatusServiceUnavailable, "unable to list clusters")
		return
	}

	var mu sync.Mutex
	var wg sync.WaitGroup
	hosts := make([]metal3Host, 0)

	for _, cl := range clusters {
		contextName := cl.Context
		wg.Add(1)
		safego.GoWith("metal3/"+contextName, func() {
			defer wg.Done()
			clusterHosts := s.queryMetal3Cluster(ctx, contextName)
			mu.Lock()
			hosts = append(hosts, clusterHosts...)
			mu.Unlock()
		})
	}
	wg.Wait()

	writeJSON(w, metal3StatusResponse{
		Status: metal3AggregateStatus(hosts),
		Hosts:  hosts,
	})
}

// queryMetal3Cluster lists BareMetalHost CRDs on one cluster. A cluster
// without the CRD installed yields an empty list (Metal3 not installed
// there), not an error.
func (s *Server) queryMetal3Cluster(ctx context.Context, contextName string) []metal3Host {
	hosts := make([]metal3Host, 0)

	dynClient, err := s.k8sClient.GetDynamicClient(contextName)
	if err != nil {
		slog.Debug("metal3: cannot get client", "cluster", sanitize.LogString(contextName), "error", err)
		return hosts
	}

	gvr := schema.GroupVersionResource{
		Group:    metal3Group,
		Version:  metal3CRDVersion,
		Resource: metal3HostResource,
	}
	list, err := dynClient.Resource(gvr).Namespace("").List(ctx, metav1.ListOptions{})
	if err != nil {
		slog.Debug("metal3: BareMetalHost CRD not available", "cluster", sanitize.LogString(contextName), "error", err)
		return hosts
	}

	for _, item := range list.Items {
		host := metal3Host{
			Name:      item.GetName(),
			Namespace: item.GetNamespace(),
			Cluster:   contextName,
		}

		if spec, ok := item.Object["spec"].(map[string]any); ok {
			if online, ok := spec["online"].(bool); ok {
				host.Online = online
			}
		}

		if status, ok := item.Object["status"].(map[string]any); ok {
			if provisioning, ok := status["provisioning"].(map[string]any); ok {
				if state, ok := provisioning["state"].(string); ok {
					host.ProvisioningState = state
				}
			}
			if powered, ok := status["poweredOn"].(bool); ok {
				if powered {
					host.BMCPowered = "true"
				} else {
					host.BMCPowered = "false"
				}
			}
		}

		hosts = append(hosts, host)
	}

	return hosts
}

// metal3AggregateStatus derives the card's overall status from the host
// provisioning states.
func metal3AggregateStatus(hosts []metal3Host) string {
	if len(hosts) == 0 {
		return "NotInstalled"
	}
	for _, host := range hosts {
		if host.ProvisioningState == "error" {
			return "Unhealthy"
		}
	}
	for _, host := range hosts {
		if host.ProvisioningState == "provisioning" || host.ProvisioningState == "deprovisioning" || host.ProvisioningState == "inspecting" || host.ProvisioningState == "registering" {
			return "Degraded"
		}
	}
	return "Healthy"
}
