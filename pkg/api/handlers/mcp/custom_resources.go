package mcp

import (
	"context"
	"fmt"
	"log/slog"
	"strconv"
	"sync"

	"github.com/gofiber/fiber/v2"

	"github.com/kubestellar/console/pkg/api/handlers/auth"
	"github.com/kubestellar/console/pkg/api/handlers/internal/httputil"
	"github.com/kubestellar/console/pkg/safego"
	apierrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/runtime/schema"
)

// CustomResourceItem represents a single custom resource instance returned by the API.
type CustomResourceItem struct {
	Name      string                 `json:"name"`
	Namespace string                 `json:"namespace,omitempty"`
	Kind      string                 `json:"kind,omitempty"`
	Cluster   string                 `json:"cluster"`
	Status    map[string]interface{} `json:"status,omitempty"`
	Spec      map[string]interface{} `json:"spec,omitempty"`
	Labels    map[string]string      `json:"labels,omitempty"`
}

// CustomResourceResponse is the response for GET /api/mcp/custom-resources.
// Errors maps cluster name -> error message for per-cluster failures (#7967,
// #7973). Empty/missing when all fanned-out clusters succeeded.
type CustomResourceResponse struct {
	Items        []CustomResourceItem `json:"items"`
	Errors       map[string]string    `json:"errors,omitempty"`
	IsDemoData   bool                 `json:"isDemoData"`
	Limit        int                  `json:"limit,omitempty"`
	NextContinue string               `json:"nextContinue,omitempty"`
}

const (
	defaultCustomResourceLimit = 500
	maxCustomResourceLimit     = 2000
)

// GetCustomResources queries custom resource instances across clusters.
//
// Query parameters:
//
//	group     — API group (e.g. "keda.sh", "kafka.strimzi.io")
//	version   — API version (e.g. "v1alpha1", "v1beta2")
//	resource  — plural resource name (e.g. "scaledobjects", "kafkas")
//	cluster   — (optional) restrict to a single cluster
//	namespace — (optional) restrict to a single namespace
//
// Kubernetes RBAC controls access — if the user's kubeconfig cannot list the
// resource, the per-cluster query silently returns zero items.
func (h *MCPHandlers) GetCustomResources(c *fiber.Ctx) error {
	// SECURITY (#7487): custom resource listing can expose sensitive spec/status
	// data; require a valid console role (viewer or above).
	if err := auth.RequireViewerOrAbove(c, h.store); err != nil {
		return err
	}

	if httputil.IsDemoMode(c) {
		return c.JSON(CustomResourceResponse{Items: []CustomResourceItem{}, IsDemoData: true})
	}

	group := c.Query("group")
	version := c.Query("version")
	resource := c.Query("resource")
	cluster := c.Query("cluster")
	namespace := c.Query("namespace")
	continueToken := c.Query("continue")

	limit, err := parseCustomResourceLimit(c.Query("limit"))
	if err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": "invalid limit parameter"})
	}

	if group == "" || version == "" || resource == "" {
		// Return an empty list instead of 400 — callers may query the base URL
		// before their data context has finished hydrating (e.g. on React mount).
		return c.JSON(CustomResourceResponse{Items: []CustomResourceItem{}, IsDemoData: false})
	}

	// Validate GVR parameters against Kubernetes naming conventions
	if !httputil.IsValidK8sName(group) {
		return c.Status(400).JSON(fiber.Map{"error": "invalid group parameter — must match DNS subdomain format"})
	}
	if !httputil.IsValidK8sVersion(version) {
		return c.Status(400).JSON(fiber.Map{"error": "invalid version parameter — must be alphanumeric (e.g. v1, v1beta1)"})
	}
	if !httputil.IsValidK8sName(resource) {
		return c.Status(400).JSON(fiber.Map{"error": "invalid resource parameter — must match DNS label format"})
	}

	if h.k8sClient == nil {
		return c.Status(503).JSON(CustomResourceResponse{Items: []CustomResourceItem{}, IsDemoData: true})
	}

	gvr := schema.GroupVersionResource{Group: group, Version: version, Resource: resource}

	// Single-cluster path
	if cluster != "" {
		ctx, cancel := h.withRequestTimeout(c, h.defaultTimeout())
		defer cancel()

		items, nextContinue, err := h.listCR(ctx, cluster, namespace, gvr, int64(limit), continueToken)
		if err != nil {
			slog.Warn("custom-resources: cluster error", "cluster", cluster, "error", err)
			// #7973: distinguish RBAC 403 (caller has no permission) from
			// infrastructure 500 (apiserver unreachable, CRD not installed,
			// etc.). Previously both were collapsed into a 500, which hid
			// permission errors from the UI and made them look like server
			// bugs.
			if apierrors.IsForbidden(err) {
				return c.Status(fiber.StatusForbidden).JSON(fiber.Map{
					"error": "forbidden: insufficient permissions for the requested cluster",
				})
			}
			return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"error": "failed to list resources"})
		}
		return c.JSON(CustomResourceResponse{
			Items:        items,
			IsDemoData:   false,
			Limit:        limit,
			NextContinue: nextContinue,
		})
	}
	continueOffset, err := parseCustomResourceContinueToken(continueToken)
	if err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": "invalid continue token"})
	}

	// Fan-out across all healthy clusters
	perClusterTimeout := h.defaultTimeout()
	hcCtx, hcCancel := h.withRequestTimeout(c, perClusterTimeout)
	clusters, _, err := h.k8sClient.HealthyClusters(hcCtx)
	hcCancel()
	if err != nil {
		slog.Warn("custom-resources: HealthyClusters failed", "error", err)
		return c.Status(500).JSON(fiber.Map{"error": "internal server error"})
	}

	var wg sync.WaitGroup
	var mu sync.Mutex
	targetResultCount := continueOffset + limit + 1
	if targetResultCount > maxCustomResourceLimit+continueOffset {
		targetResultCount = maxCustomResourceLimit + continueOffset
	}

	allItems := make([]CustomResourceItem, 0, minCustomResourceInt(targetResultCount, limit))
	clusterErrors := make(map[string]string)

	clusterCtx, clusterCancel := context.WithCancel(h.requestContext(c))
	defer clusterCancel()

	// Bound concurrency to avoid spawning unbounded goroutines for large fleets.
	const crFetchConcurrency = 10
	sem := make(chan struct{}, crFetchConcurrency)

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
		clusterName := cl.Name
		wg.Add(1)
		safego.GoWith("custom-resources/"+clusterName, func() {
			defer func() { <-sem }()
			defer wg.Done()

			ctx, cancel := context.WithTimeout(clusterCtx, perClusterTimeout)
			defer cancel()

			items, _, err := h.listCR(ctx, clusterName, namespace, gvr, int64(targetResultCount), "")
			if err != nil {
				slog.Warn("custom-resources: cluster error", "cluster", clusterName, "resource", gvr.Resource, "error", err)
				// #7973: propagate per-cluster errors instead of silently
				// dropping them. Distinguish RBAC 403 from infrastructure
				// errors and CRD-not-installed (NotFound) in the error tag
				// so the UI can show something actionable.
				mu.Lock()
				switch {
				case apierrors.IsForbidden(err):
					clusterErrors[clusterName] = "forbidden"
				case apierrors.IsNotFound(err):
					// CRD not installed on this cluster — common on multi-
					// cluster fleets where only some clusters run an operator.
					// Omit from errors map: not an actionable failure.
				default:
					clusterErrors[clusterName] = "failed to list resources"
				}
				mu.Unlock()
				return
			}
			if len(items) > 0 {
				mu.Lock()
				if len(allItems) < targetResultCount {
					remaining := targetResultCount - len(allItems)
					if len(items) > remaining {
						items = items[:remaining]
					}
					allItems = append(allItems, items...)
				}
				mu.Unlock()
			}
		})
	}

	waitWithContextDeadline(clusterCtx, &wg, clusterCancel, MaxResponseDeadline)
	mu.Lock()
	itemsSnapshot := make([]CustomResourceItem, len(allItems))
	copy(itemsSnapshot, allItems)
	var errorsSnapshot map[string]string
	if len(clusterErrors) > 0 {
		errorsSnapshot = make(map[string]string, len(clusterErrors))
		for k, v := range clusterErrors {
			errorsSnapshot[k] = v
		}
	}
	mu.Unlock()
	pageItems, nextContinue := paginateCustomResourceItems(itemsSnapshot, continueOffset, limit)
	resp := CustomResourceResponse{
		Items:        pageItems,
		IsDemoData:   false,
		Limit:        limit,
		NextContinue: nextContinue,
	}
	if len(errorsSnapshot) > 0 {
		resp.Errors = errorsSnapshot
	}
	return c.JSON(resp)
}

// listCR queries a single cluster for custom resource instances using the dynamic client.
func (h *MCPHandlers) listCR(
	ctx context.Context,
	clusterName, namespace string,
	gvr schema.GroupVersionResource,
	limit int64,
	continueToken string,
) ([]CustomResourceItem, string, error) {
	dynClient, err := h.k8sClient.GetDynamicClient(clusterName)
	if err != nil {
		return nil, "", fmt.Errorf("dynamic client: %w", err)
	}

	listOpts := metav1.ListOptions{
		Limit:    limit,
		Continue: continueToken,
	}

	var uList interface{}
	if namespace != "" {
		uList, err = dynClient.Resource(gvr).Namespace(namespace).List(ctx, listOpts)
	} else {
		uList, err = dynClient.Resource(gvr).List(ctx, listOpts)
	}
	if err != nil {
		return nil, "", fmt.Errorf("list %s: %w", gvr.Resource, err)
	}

	// Dynamic client returns *unstructured.UnstructuredList
	type unstructuredList interface {
		UnstructuredContent() map[string]interface{}
	}
	ul, ok := uList.(unstructuredList)
	if !ok {
		return nil, "", fmt.Errorf("unexpected return type %T", uList)
	}

	content := ul.UnstructuredContent()
	rawItems, ok := content["items"].([]interface{})
	if !ok {
		return nil, "", fmt.Errorf("unexpected type for items field in %s response", gvr.Resource)
	}
	items := make([]CustomResourceItem, 0, len(rawItems))
	nextContinue := ""

	if metadata, ok := content["metadata"].(map[string]interface{}); ok {
		if token, ok := metadata["continue"].(string); ok {
			nextContinue = token
		}
	}

	for _, raw := range rawItems {
		obj, ok := raw.(map[string]interface{})
		if !ok {
			continue
		}
		items = append(items, parseCRItem(obj, clusterName))
	}

	return items, nextContinue, nil
}

func parseCustomResourceLimit(raw string) (int, error) {
	if raw == "" {
		return defaultCustomResourceLimit, nil
	}
	parsed, err := parsePositiveIntQuery("limit", raw, 1, maxCustomResourceLimit)
	if err != nil {
		return 0, err
	}
	return parsed, nil
}

func parseCustomResourceContinueToken(raw string) (int, error) {
	if raw == "" {
		return 0, nil
	}
	parsed, err := parsePositiveIntQuery("continue", raw, 0, 10_000)
	if err != nil {
		return 0, err
	}
	return parsed, nil
}

func parsePositiveIntQuery(name, raw string, minValue, maxValue int) (int, error) {
	parsed, err := strconv.Atoi(raw)
	if err != nil {
		return 0, fmt.Errorf("invalid %s parameter — must be an integer", name)
	}
	if parsed < minValue {
		return 0, fmt.Errorf("invalid %s parameter — must be >= %d", name, minValue)
	}
	if parsed > maxValue {
		return 0, fmt.Errorf("invalid %s parameter — must be <= %d", name, maxValue)
	}
	return parsed, nil
}

func paginateCustomResourceItems(items []CustomResourceItem, offset, limit int) ([]CustomResourceItem, string) {
	if offset >= len(items) {
		return make([]CustomResourceItem, 0), ""
	}
	end := offset + limit
	if end > len(items) {
		end = len(items)
	}
	nextContinue := ""
	if len(items) > end {
		nextContinue = fmt.Sprintf("%d", end)
	}
	return items[offset:end], nextContinue
}

func minCustomResourceInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}

// parseCRItem extracts the key fields from an unstructured custom resource.
func parseCRItem(obj map[string]interface{}, clusterName string) CustomResourceItem {
	item := CustomResourceItem{Cluster: clusterName}

	if kind, ok := obj["kind"].(string); ok {
		item.Kind = kind
	}

	if metadata, ok := obj["metadata"].(map[string]interface{}); ok {
		if name, ok := metadata["name"].(string); ok {
			item.Name = name
		} else {
			slog.Warn("custom resource metadata.name is not a string",
				slog.String("cluster", clusterName),
				slog.String("actual_type", fmt.Sprintf("%T", metadata["name"])))
		}

		if namespace, ok := metadata["namespace"].(string); ok {
			item.Namespace = namespace
		} else if metadata["namespace"] != nil {
			slog.Warn("custom resource metadata.namespace is not a string",
				slog.String("cluster", clusterName),
				slog.String("actual_type", fmt.Sprintf("%T", metadata["namespace"])))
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
