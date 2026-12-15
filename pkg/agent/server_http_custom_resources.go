package agent

import (
	"context"
	"log/slog"
	"net/http"
	"sync"

	"github.com/kubestellar/console/pkg/agent/kube"
	"github.com/kubestellar/console/pkg/safego"
	"github.com/kubestellar/console/pkg/sanitize"
	apierrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime/schema"
)

// customResources defaults and bounds, mirroring the backend contract
// (pkg/api/handlers/mcp/custom_resources.go GetCustomResources) so the eight
// cards that fetch CRDs through this path (karmada, failover, keda, cubefs,
// fluid, knative, openfeature, openkruise) keep working against the agent
// URL the migration swapped them to (#7993 phase 4.5, issue #25816).
const (
	// customResourcesDefaultLimit is the page size used when the caller
	// sends no `limit` parameter.
	customResourcesDefaultLimit = 500

	// customResourcesMaxLimit is the upper bound on `limit`.
	customResourcesMaxLimit = 2000

	// customResourcesFetchTimeout bounds one cluster's CRD list.
	customResourcesFetchTimeout = agentCommandTimeout

	// customResourcesConcurrency caps the fan-out goroutines across a fleet.
	customResourcesConcurrency = 10
)

// customResourceItem is the JSON shape of one custom resource instance,
// mirroring the backend's CustomResourceItem field-for-field (the frontend's
// CRItem interface pins name/namespace/cluster/status/spec/labels).
type customResourceItem struct {
	Name      string                 `json:"name"`
	Namespace string                 `json:"namespace,omitempty"`
	Kind      string                 `json:"kind,omitempty"`
	Cluster   string                 `json:"cluster"`
	Status    map[string]interface{} `json:"status,omitempty"`
	Spec      map[string]interface{} `json:"spec,omitempty"`
	Labels    map[string]string      `json:"labels,omitempty"`
}

// customResourcesResponse is the JSON response shape for /custom-resources,
// mirroring the backend's CustomResourceResponse (items plus per-cluster
// error tags; empty/missing errors means every fanned-out cluster succeeded).
type customResourcesResponse struct {
	Items        []customResourceItem `json:"items"`
	Errors       map[string]string    `json:"errors,omitempty"`
	IsDemoData   bool                 `json:"isDemoData"`
	Limit        int                  `json:"limit,omitempty"`
	NextContinue string               `json:"nextContinue,omitempty"`
}

// handleCustomResourcesHTTP queries custom resource instances across
// clusters. It is the kc-agent side of the contract the backend handler
// GetCustomResources established at /api/mcp/custom-resources (issue #25816:
// the frontend cards were migrated to ${LOCAL_AGENT_HTTP_URL}/custom-resources
// as a URL-only swap and this route never landed, so every one of them
// rendered its "not installed" empty state forever).
//
// Query parameters match the backend contract: group, version, resource are
// required together; cluster and namespace restrict the query. Kubernetes
// RBAC under the user's kubeconfig controls access — a cluster the user
// cannot list returns a "forbidden" tag in errors, and a cluster without the
// CRD installed is skipped silently (not an error), exactly as the backend
// handler classifies them (#7973).
func (s *Server) handleCustomResourcesHTTP(w http.ResponseWriter, r *http.Request) {
	s.setCORSHeaders(w, r)
	w.Header().Set("Content-Type", "application/json")

	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}

	if !s.validateToken(r) {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}

	if s.k8sClient == nil {
		writeJSON(w, customResourcesResponse{Items: []customResourceItem{}, IsDemoData: false})
		return
	}

	query := r.URL.Query()
	group := query.Get("group")
	version := query.Get("version")
	resource := query.Get("resource")
	cluster := query.Get("cluster")
	namespace := query.Get("namespace")

	limit := customResourcesDefaultLimit
	if raw := query.Get("limit"); raw != "" {
		parsed, ok := atoiBounded(raw, 1, customResourcesMaxLimit)
		if !ok {
			writeJSONError(w, http.StatusBadRequest, "invalid limit parameter")
			return
		}
		limit = parsed
	}

	// The backend contract returns an empty list — not a 400 — when the GVR
	// is incomplete: callers may query before their data context has
	// finished hydrating (e.g. on React mount).
	if group == "" || version == "" || resource == "" {
		writeJSON(w, customResourcesResponse{Items: []customResourceItem{}, IsDemoData: false})
		return
	}

	// SECURITY: validate GVR parameters against Kubernetes naming
	// conventions before they reach the API server (backend parity, #7487).
	if err := kube.ValidateCRDIdentifier("group", group); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid group parameter")
		return
	}
	if err := kube.ValidateCRDVersion(version); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid version parameter")
		return
	}
	if err := kube.ValidateCRDIdentifier("resource", resource); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid resource parameter")
		return
	}
	if cluster != "" {
		if err := kube.ValidateKubeContext(cluster); err != nil {
			writeJSONError(w, http.StatusBadRequest, "invalid cluster parameter")
			return
		}
	}
	if namespace != "" {
		if err := kube.ValidateDNS1123Label("namespace", namespace); err != nil {
			writeJSONError(w, http.StatusBadRequest, "invalid namespace parameter")
			return
		}
	}

	gvr := schema.GroupVersionResource{Group: group, Version: version, Resource: resource}

	ctx, cancel := context.WithTimeout(r.Context(), customResourcesFetchTimeout)
	defer cancel()

	// Single-cluster path (backend parity: RBAC 403 maps to HTTP 403).
	if cluster != "" {
		items, err := s.listCustomResources(ctx, cluster, namespace, gvr, limit)
		if err != nil {
			slog.Warn("custom-resources: cluster error",
				"cluster", sanitize.LogString(cluster), "error", sanitize.LogString(err.Error()))
			if apierrors.IsForbidden(err) {
				writeJSONError(w, http.StatusForbidden, "forbidden: insufficient permissions for the requested cluster")
				return
			}
			writeJSONError(w, http.StatusInternalServerError, "failed to list resources")
			return
		}
		writeJSON(w, customResourcesResponse{Items: items, IsDemoData: false, Limit: limit})
		return
	}

	// Fan-out across all healthy clusters.
	clusters, _, err := s.k8sClient.HealthyClusters(ctx)
	if err != nil {
		slog.Warn("custom-resources: HealthyClusters failed", "error", sanitize.LogString(err.Error()))
		writeJSONError(w, http.StatusInternalServerError, "failed to list clusters")
		return
	}

	var mu sync.Mutex
	items := make([]customResourceItem, 0, limit)
	clusterErrors := make(map[string]string)
	var wg sync.WaitGroup
	sem := make(chan struct{}, customResourcesConcurrency)

	for _, cl := range clusters {
		clusterName := cl.Name
		wg.Add(1)
		safego.GoWith("custom-resources/"+clusterName, func() {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()

			clusterItems, err := s.listCustomResources(ctx, clusterName, namespace, gvr, limit)
			if err != nil {
				// #7973 classification: RBAC 403 is actionable, CRD
				// not installed (NotFound) is normal on mixed fleets,
				// anything else is an infrastructure failure.
				switch {
				case apierrors.IsForbidden(err):
					mu.Lock()
					clusterErrors[clusterName] = "forbidden"
					mu.Unlock()
				case apierrors.IsNotFound(err):
					// CRD not installed on this cluster — omit.
				default:
					mu.Lock()
					clusterErrors[clusterName] = "failed to list resources"
					mu.Unlock()
				}
				return
			}
			if len(clusterItems) > 0 {
				mu.Lock()
				if len(items) < limit {
					remaining := limit - len(items)
					if len(clusterItems) > remaining {
						clusterItems = clusterItems[:remaining]
					}
					items = append(items, clusterItems...)
				}
				mu.Unlock()
			}
		})
	}
	wg.Wait()

	resp := customResourcesResponse{Items: items, IsDemoData: false, Limit: limit}
	if len(clusterErrors) > 0 {
		resp.Errors = clusterErrors
	}
	writeJSON(w, resp)
}

// listCustomResources lists custom resource instances of gvr on one cluster
// via the dynamic client, under the user's kubeconfig identity.
func (s *Server) listCustomResources(
	ctx context.Context,
	clusterName, namespace string,
	gvr schema.GroupVersionResource,
	limit int,
) ([]customResourceItem, error) {
	dynClient, err := s.k8sClient.GetDynamicClient(clusterName)
	if err != nil {
		return nil, err
	}

	listOpts := metav1.ListOptions{Limit: int64(limit)}
	var list *unstructured.UnstructuredList
	if namespace != "" {
		list, err = dynClient.Resource(gvr).Namespace(namespace).List(ctx, listOpts)
	} else {
		list, err = dynClient.Resource(gvr).List(ctx, listOpts)
	}
	if err != nil {
		return nil, err
	}

	items := make([]customResourceItem, 0, len(list.Items))
	for i := range list.Items {
		items = append(items, parseCustomResourceItem(list.Items[i].Object, clusterName))
	}
	return items, nil
}

// parseCustomResourceItem maps one unstructured object onto the response
// item shape, mirroring the backend's parseCRItem field selection.
func parseCustomResourceItem(obj map[string]interface{}, clusterName string) customResourceItem {
	item := customResourceItem{Cluster: clusterName}

	if kind, ok := obj["kind"].(string); ok {
		item.Kind = kind
	}
	if metadata, ok := obj["metadata"].(map[string]interface{}); ok {
		if name, ok := metadata["name"].(string); ok {
			item.Name = name
		}
		if namespace, ok := metadata["namespace"].(string); ok {
			item.Namespace = namespace
		}
		if labels, ok := metadata["labels"].(map[string]interface{}); ok {
			item.Labels = make(map[string]string, len(labels))
			for k, v := range labels {
				if s, ok := v.(string); ok {
					item.Labels[k] = s
				}
			}
		}
	}
	if status, ok := obj["status"].(map[string]interface{}); ok {
		item.Status = status
	}
	if spec, ok := obj["spec"].(map[string]interface{}); ok {
		item.Spec = spec
	}

	return item
}

// atoiBounded parses raw as an integer within [min, max]; ok is false when
// raw is not a number or falls outside the range.
func atoiBounded(raw string, min, max int) (value int, ok bool) {
	parsed := 0
	for _, c := range raw {
		if c < '0' || c > '9' {
			return 0, false
		}
		parsed = parsed*10 + int(c-'0')
		if parsed > max {
			return 0, false
		}
	}
	if parsed < min {
		return 0, false
	}
	return parsed, true
}
