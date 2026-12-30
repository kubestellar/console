package agent

import (
	"context"
	"log/slog"
	"net/http"
	"strconv"
	"sync"

	"github.com/kubestellar/console/pkg/agent/httputil"
	"github.com/kubestellar/console/pkg/safego"
	"github.com/kubestellar/console/pkg/sanitize"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/runtime/schema"
)

// Karpenter-specific constants — no magic numbers (issue console#26707).
const (
	// karpenterGroup is the API group for the Karpenter CRDs.
	karpenterGroup = "karpenter.sh"

	// karpenterCRDVersion is the served version of the Karpenter CRDs.
	karpenterCRDVersion = "v1"

	// karpenterNodePoolsResource is the plural resource name for the
	// NodePool CRD (the provisioning spec: templates and limits).
	karpenterNodePoolsResource = "nodepools"

	// karpenterNodeClaimsResource is the plural resource name for the
	// NodeClaim CRD (one per machine Karpenter provisioned).
	karpenterNodeClaimsResource = "nodeclaims"
)

// karpenterStatusResponse is the JSON response shape for
// /karpenter-status.
type karpenterStatusResponse struct {
	Status        string           `json:"status"`
	NodePools     []karpenterPool  `json:"nodePools"`
	NodeClaims    []karpenterClaim `json:"nodeClaims"`
	PendingCount  int              `json:"pendingCount"`
	LaunchedCount int              `json:"launchedCount"`
}

// karpenterPool represents one Karpenter NodePool.
type karpenterPool struct {
	Name             string `json:"name"`
	Status           string `json:"status"`
	NodeClaims       int    `json:"nodeClaims"`
	DisruptionBudget string `json:"disruptionBudget,omitempty"`
	Cluster          string `json:"cluster,omitempty"`
}

// karpenterClaim represents one Karpenter NodeClaim in its lifecycle.
type karpenterClaim struct {
	Name     string `json:"name"`
	NodeName string `json:"nodeName,omitempty"`
	Status   string `json:"status"`
	Pool     string `json:"pool,omitempty"`
	Zone     string `json:"zone,omitempty"`
	Instance string `json:"instanceType,omitempty"`
	Cluster  string `json:"cluster,omitempty"`
}

// handleKarpenterStatus aggregates Karpenter NodePools and NodeClaims
// across all deduplicated clusters.
// Route: GET /karpenter-status
func (s *Server) handleKarpenterStatus(w http.ResponseWriter, r *http.Request) {
	if !httputil.RequireJSON(s, w, r) {
		return
	}

	if s.k8sClient == nil {
		writeJSON(w, karpenterStatusResponse{
			Status:     "NotInstalled",
			NodePools:  []karpenterPool{},
			NodeClaims: []karpenterClaim{},
		})
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), agentExtendedTimeout)
	defer cancel()

	// Use DeduplicatedClusters to avoid double-counting the same physical
	// cluster reachable via multiple kubeconfig contexts.
	clusters, err := s.k8sClient.DeduplicatedClusters(ctx)
	if err != nil {
		slog.Warn("karpenter: failed to list clusters", "error", err)
		writeJSONError(w, http.StatusServiceUnavailable, "unable to list clusters")
		return
	}

	var mu sync.Mutex
	var wg sync.WaitGroup
	pools := make([]karpenterPool, 0)
	claims := make([]karpenterClaim, 0)

	for _, cl := range clusters {
		contextName := cl.Context
		wg.Add(1)
		safego.GoWith("karpenter/"+contextName, func() {
			defer wg.Done()
			clusterPools, clusterClaims := s.queryKarpenterCluster(ctx, contextName)
			mu.Lock()
			pools = append(pools, clusterPools...)
			claims = append(claims, clusterClaims...)
			mu.Unlock()
		})
	}
	wg.Wait()

	// Attribute every NodeClaim to the NodePool whose selector matched
	// it (Karpenter records the pool name on the claim's labels).
	poolClaimCounts := make(map[string]int)
	for _, c := range claims {
		if c.Pool != "" {
			poolClaimCounts[c.Pool]++
		}
	}
	owned := make([]karpenterPool, len(pools))
	for i, p := range pools {
		p.NodeClaims = poolClaimCounts[p.Name]
		owned[i] = p
	}

	resp := karpenterStatusResponse{
		Status:     karpenterAggregateStatus(pools, claims),
		NodePools:  owned,
		NodeClaims: claims,
	}
	for _, c := range claims {
		switch c.Status {
		case "Pending", "Initialized":
			resp.PendingCount++
		case "Launched":
			resp.LaunchedCount++
		}
	}
	writeJSON(w, resp)
}

// queryKarpenterCluster queries a single cluster for Karpenter CRDs. A
// cluster without the CRDs installed yields empty lists (Karpenter not
// installed there), not an error — mirroring how the Cilium handler
// tolerates a cluster without Cilium.
func (s *Server) queryKarpenterCluster(ctx context.Context, contextName string) ([]karpenterPool, []karpenterClaim) {
	pools := make([]karpenterPool, 0)
	claims := make([]karpenterClaim, 0)

	dynClient, err := s.k8sClient.GetDynamicClient(contextName)
	if err != nil {
		slog.Debug("karpenter: cannot get client", "cluster", sanitize.LogString(contextName), "error", err)
		return pools, claims
	}

	poolsGVR := schema.GroupVersionResource{
		Group:    karpenterGroup,
		Version:  karpenterCRDVersion,
		Resource: karpenterNodePoolsResource,
	}
	poolList, err := dynClient.Resource(poolsGVR).Namespace("").List(ctx, metav1.ListOptions{})
	if err != nil {
		slog.Debug("karpenter: nodepools CRD not available", "cluster", sanitize.LogString(contextName), "error", err)
	} else {
		for _, item := range poolList.Items {
			pools = append(pools, karpenterPool{
				Name:             item.GetName(),
				Status:           karpenterPoolStatus(item.Object),
				DisruptionBudget: karpenterPoolDisruptionBudget(item.Object),
				Cluster:          contextName,
			})
		}
	}

	claimsGVR := schema.GroupVersionResource{
		Group:    karpenterGroup,
		Version:  karpenterCRDVersion,
		Resource: karpenterNodeClaimsResource,
	}
	claimList, err := dynClient.Resource(claimsGVR).Namespace("").List(ctx, metav1.ListOptions{})
	if err != nil {
		slog.Debug("karpenter: nodeclaims CRD not available", "cluster", sanitize.LogString(contextName), "error", err)
	} else {
		for _, item := range claimList.Items {
			claims = append(claims, karpenterClaim{
				Name:     item.GetName(),
				NodeName: karpenterSpecString(item.Object, "nodeName"),
				Status:   karpenterClaimStatus(item.Object),
				Pool:     karpenterLabel(item.Object, "karpenter.sh/nodepool"),
				Zone:     karpenterLabel(item.Object, "topology.kubernetes.io/zone"),
				Instance: karpenterLabel(item.Object, "node.kubernetes.io/instance-type"),
				Cluster:  contextName,
			})
		}
	}

	return pools, claims
}

// karpenterSpecString reads a spec string field (nodeName).
func karpenterSpecString(obj map[string]any, field string) string {
	specMap, _ := obj["spec"].(map[string]any)
	if specMap == nil {
		return ""
	}
	v, _ := specMap[field].(string)
	return v
}

// karpenterLabel reads a metadata label.
func karpenterLabel(obj map[string]any, key string) string {
	meta, _ := obj["metadata"].(map[string]any)
	if meta == nil {
		return ""
	}
	labels, _ := meta["labels"].(map[string]any)
	if labels == nil {
		return ""
	}
	v, _ := labels[key].(string)
	return v
}

// karpenterPoolStatus derives a NodePool's status from its Ready
// condition, falling back to "Unknown".
func karpenterPoolStatus(obj map[string]any) string {
	statusMap, _ := obj["status"].(map[string]any)
	if statusMap != nil {
		if conditions, ok := statusMap["conditions"].([]any); ok {
			for _, condAny := range conditions {
				cond, _ := condAny.(map[string]any)
				if cond == nil {
					continue
				}
				condType, _ := cond["type"].(string)
				if condType == "Ready" {
					if condStatus, _ := cond["status"].(string); condStatus != "" {
						return condStatus
					}
				}
			}
		}
	}
	return "Unknown"
}

// karpenterPoolDisruptionBudget reads the NodePool's disruption budget
// percentages (spec.disruptionBudgets), rendered as "N%/M%" pairs or
// "" when the pool declares none.
func karpenterPoolDisruptionBudget(obj map[string]any) string {
	specMap, _ := obj["spec"].(map[string]any)
	if specMap == nil {
		return ""
	}
	budgets, ok := specMap["disruptionBudgets"].([]any)
	if !ok || len(budgets) == 0 {
		return ""
	}
	out := ""
	for _, bAny := range budgets {
		b, _ := bAny.(map[string]any)
		if b == nil {
			continue
		}
		if v, ok := b["value"].(float64); ok {
			if out != "" {
				out += "/"
			}
			out += strconv.Itoa(int(v)) + "%"
		}
	}
	return out
}

// karpenterClaimStatus maps a NodeClaim's lifecycle to the card's
// vocabulary: Pending (created, not yet initialized), Initialized
// (registered with the cluster, machine not yet up), Launched (node
// ready and workload-bearing), Terminating, or the raw phase when
// Karpenter reports one we do not remap.
func karpenterClaimStatus(obj map[string]any) string {
	statusMap, _ := obj["status"].(map[string]any)
	phase := ""
	if statusMap != nil {
		phase, _ = statusMap["phase"].(string)
	}
	switch phase {
	case "Pending", "Initialized", "Launched", "Terminating":
		return phase
	case "":
		// No phase yet: the claim exists but Karpenter has not started
		// provisioning, which is the Pending lifecycle.
		return "Pending"
	default:
		return phase
	}
}

// karpenterAggregateStatus derives the card's overall status from the
// collected NodePools and NodeClaims.
func karpenterAggregateStatus(pools []karpenterPool, claims []karpenterClaim) string {
	if len(pools) == 0 && len(claims) == 0 {
		return "NotInstalled"
	}
	for _, c := range claims {
		// A Terminating claim is normal disruption, not a fault.
		if c.Status == "Pending" {
			return "Degraded"
		}
	}
	for _, p := range pools {
		if p.Status == "False" {
			return "Unhealthy"
		}
	}
	return "Healthy"
}
