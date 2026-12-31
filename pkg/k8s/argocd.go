package k8s

import (
	"context"
	"fmt"
	"log/slog"
	"strings"
	"sync"
	"time"

	"github.com/kubestellar/console/pkg/apis/v1alpha1"
	"github.com/kubestellar/console/pkg/safego"
	apierrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
)

// isNoMatchError returns true when the error indicates that a CRD/resource type
// is not registered on the cluster (e.g., "no matches for kind X in version Y").
// This happens when ArgoCD CRDs are not installed.
func isNoMatchError(err error) bool {
	if err == nil {
		return false
	}
	msg := err.Error()
	return strings.Contains(msg, "no matches for") || strings.Contains(msg, "the server could not find the requested resource")
}

// ISO 8601 layouts used by ArgoCD for timestamp fields
var argoTimestampLayouts = []string{
	time.RFC3339,               // 2006-01-02T15:04:05Z07:00
	"2006-01-02T15:04:05Z",     // UTC explicit
	"2006-01-02T15:04:05.000Z", // millisecond precision
}

// argoAppSetNameLabel is the label the ArgoCD ApplicationSet controller
// stamps on every Application it generates, naming its owning set. It is
// the only reliable app-to-set relation ArgoCD exposes (appCount on the
// set is a count, not a membership list).
const argoAppSetNameLabel = "argocd.argoproj.io/appset-name"

// ListArgoApplications lists all ArgoCD Application resources across all clusters.
// If ArgoCD CRDs are not installed on a cluster, that cluster is silently skipped.
func (m *MultiClusterClient) ListArgoApplications(ctx context.Context) (*v1alpha1.ArgoApplicationList, error) {
	// Use DeduplicatedClusters so newly-added kubeconfig contexts (hot reload)
	// are picked up immediately, instead of snapshotting m.clients which only
	// contains contexts whose clients have already been lazily created (#6476).
	dedupClusters, err := m.DeduplicatedClusters(ctx)
	if err != nil {
		return nil, fmt.Errorf("failed to list clusters: %w", err)
	}
	clusters := make([]string, 0, len(dedupClusters))
	for _, c := range dedupClusters {
		clusters = append(clusters, c.Name)
	}

	var wg sync.WaitGroup
	var mu sync.Mutex
	apps := make([]v1alpha1.ArgoApplication, 0)

	for _, clusterName := range clusters {
		cluster := clusterName
		wg.Add(1)
		safego.GoWith("argocd/"+cluster, func() {
			defer wg.Done()

			clusterApps, err := m.ListArgoApplicationsForCluster(ctx, cluster, "")
			if err != nil {
				slog.Error("[argocd] error listing applications", "cluster", cluster, "error", err)
				return
			}

			mu.Lock()
			apps = append(apps, clusterApps...)
			mu.Unlock()
		})
	}

	wg.Wait()

	return &v1alpha1.ArgoApplicationList{
		Items:      apps,
		TotalCount: len(apps),
	}, nil
}

// ListArgoApplicationsForCluster lists ArgoCD Application resources in a specific cluster.
// Returns an empty list (not an error) if ArgoCD CRDs are not installed.
func (m *MultiClusterClient) ListArgoApplicationsForCluster(ctx context.Context, contextName, namespace string) ([]v1alpha1.ArgoApplication, error) {
	dynamicClient, err := m.GetDynamicClient(contextName)
	if err != nil {
		return nil, err
	}

	var list interface{}
	if namespace == "" {
		list, err = dynamicClient.Resource(v1alpha1.ArgoApplicationGVR).List(ctx, metav1.ListOptions{})
	} else {
		list, err = dynamicClient.Resource(v1alpha1.ArgoApplicationGVR).Namespace(namespace).List(ctx, metav1.ListOptions{})
	}

	if err != nil {
		if apierrors.IsNotFound(err) || isNoMatchError(err) {
			// ArgoCD CRDs not installed — return empty list silently
			return []v1alpha1.ArgoApplication{}, nil
		}
		// Real error (auth, network, RBAC) — log and propagate
		slog.Error("[argocd] error listing applications", "cluster", contextName, "error", err)
		return nil, err
	}

	return m.parseArgoApplicationsFromList(list, contextName)
}

// parseArgoApplicationsFromList parses ArgoCD Applications from an unstructured list
func (m *MultiClusterClient) parseArgoApplicationsFromList(list interface{}, contextName string) ([]v1alpha1.ArgoApplication, error) {
	apps := make([]v1alpha1.ArgoApplication, 0)

	uList, ok := list.(*unstructured.UnstructuredList)
	if !ok {
		return apps, nil
	}

	for i := range uList.Items {
		item := &uList.Items[i]
		content := item.UnstructuredContent()

		app := v1alpha1.ArgoApplication{
			Name:         item.GetName(),
			Namespace:    item.GetNamespace(),
			Cluster:      contextName,
			SyncStatus:   "Unknown",
			HealthStatus: "Unknown",
			AppSet:       item.GetLabels()[argoAppSetNameLabel],
		}

		// Parse spec.source or spec.sources
		if spec, found, _ := unstructuredNestedMap(content, "spec"); found {
			if source := argoAppSource(spec); source != nil {
				if repoURL, ok := source["repoURL"].(string); ok {
					app.Source.RepoURL = repoURL
				}
				if path, ok := source["path"].(string); ok {
					app.Source.Path = path
				}
				if targetRevision, ok := source["targetRevision"].(string); ok {
					app.Source.TargetRevision = targetRevision
				}
			}
		}

		// Parse status.sync.status and status.health.status
		if status, found, _ := unstructuredNestedMap(content, "status"); found {
			if syncMap, syncFound, _ := unstructuredNestedMap(status, "sync"); syncFound {
				if syncStatus, ok := syncMap["status"].(string); ok {
					app.SyncStatus = syncStatus
				}
			}

			if healthMap, healthFound, _ := unstructuredNestedMap(status, "health"); healthFound {
				if healthStatus, ok := healthMap["status"].(string); ok {
					app.HealthStatus = healthStatus
				}
			}

			// Parse status.operationState.finishedAt for lastSynced
			if opState, opFound, _ := unstructuredNestedMap(status, "operationState"); opFound {
				if finishedAt, ok := opState["finishedAt"].(string); ok {
					app.LastSynced = parseArgoTimeAgo(finishedAt)
				}
			}

			// Fallback: use reconciledAt
			if app.LastSynced == "" {
				if reconciledAt, ok := status["reconciledAt"].(string); ok {
					app.LastSynced = parseArgoTimeAgo(reconciledAt)
				}
			}
		}

		apps = append(apps, app)
	}

	return apps, nil
}

// argoAppSource returns the source of an Application spec. An Application with
// several sources is represented by the first one, as ArgoCD does itself.
func argoAppSource(spec map[string]interface{}) map[string]interface{} {
	if sources, ok := spec["sources"].([]interface{}); ok && len(sources) > 0 {
		first, _ := sources[0].(map[string]interface{})
		return first
	}
	source, _, _ := unstructuredNestedMap(spec, "source")
	return source
}

// parseArgoTimeAgo converts an ISO 8601 timestamp string to a human-readable "X ago" format
func parseArgoTimeAgo(timeStr string) string {
	if timeStr == "" {
		return ""
	}

	for _, layout := range argoTimestampLayouts {
		if parsedTime, err := time.Parse(layout, timeStr); err == nil {
			return v1alpha1.TimeSinceArgo(parsedTime)
		}
	}

	// If we can't parse the timestamp, return the raw string
	return timeStr
}

// ListArgoApplicationSets lists all ArgoCD ApplicationSet resources across all clusters.
// If ArgoCD CRDs are not installed on a cluster, that cluster is silently skipped.
func (m *MultiClusterClient) ListArgoApplicationSets(ctx context.Context) (*v1alpha1.ArgoApplicationSetList, error) {
	// Use DeduplicatedClusters so newly-added kubeconfig contexts (hot reload)
	// are picked up immediately, instead of snapshotting m.clients which only
	// contains contexts whose clients have already been lazily created (#6476).
	dedupClusters, err := m.DeduplicatedClusters(ctx)
	if err != nil {
		return nil, fmt.Errorf("failed to list clusters: %w", err)
	}
	clusters := make([]string, 0, len(dedupClusters))
	for _, c := range dedupClusters {
		clusters = append(clusters, c.Name)
	}

	var wg sync.WaitGroup
	var mu sync.Mutex
	appSets := make([]v1alpha1.ArgoApplicationSet, 0)

	for _, clusterName := range clusters {
		cluster := clusterName
		wg.Add(1)
		safego.GoWith("argocd/"+cluster, func() {
			defer wg.Done()

			clusterAppSets, err := m.ListArgoApplicationSetsForCluster(ctx, cluster)
			if err != nil {
				slog.Info("[ArgoCD] skipping cluster for ApplicationSets", "cluster", cluster, "error", err)
				return // CRD not installed or cluster unreachable — skip silently
			}

			mu.Lock()
			appSets = append(appSets, clusterAppSets...)
			mu.Unlock()
		})
	}

	wg.Wait()

	return &v1alpha1.ArgoApplicationSetList{
		Items:      appSets,
		TotalCount: len(appSets),
	}, nil
}

// ListArgoApplicationSetsForCluster lists ArgoCD ApplicationSet resources in a specific cluster.
// Returns an empty list (not an error) if ArgoCD CRDs are not installed.
func (m *MultiClusterClient) ListArgoApplicationSetsForCluster(ctx context.Context, contextName string) ([]v1alpha1.ArgoApplicationSet, error) {
	dynamicClient, err := m.GetDynamicClient(contextName)
	if err != nil {
		return nil, err
	}

	list, err := dynamicClient.Resource(v1alpha1.ArgoApplicationSetGVR).List(ctx, metav1.ListOptions{})
	if err != nil {
		if apierrors.IsNotFound(err) || isNoMatchError(err) {
			// ArgoCD CRDs not installed — return empty list silently
			return []v1alpha1.ArgoApplicationSet{}, nil
		}
		// Real error (auth, network, RBAC) — log and propagate
		return nil, fmt.Errorf("failed to list ApplicationSets on cluster %s: %w", contextName, err)
	}

	return m.parseArgoApplicationSetsFromList(list, contextName), nil
}

// parseArgoApplicationSetsFromList parses ArgoCD ApplicationSets from an unstructured list
func (m *MultiClusterClient) parseArgoApplicationSetsFromList(list interface{}, contextName string) []v1alpha1.ArgoApplicationSet {
	appSets := make([]v1alpha1.ArgoApplicationSet, 0)

	uList, ok := list.(*unstructured.UnstructuredList)
	if !ok {
		return appSets
	}

	for i := range uList.Items {
		item := &uList.Items[i]
		content := item.UnstructuredContent()

		appSet := v1alpha1.ArgoApplicationSet{
			Name:      item.GetName(),
			Namespace: item.GetNamespace(),
			Cluster:   contextName,
			Status:    "Unknown",
		}

		// Parse spec.generators — extract generator type names
		if spec, found, _ := unstructuredNestedMap(content, "spec"); found {
			if generators, ok := spec["generators"].([]interface{}); ok {
				appSet.Generators = parseGeneratorTypes(generators)
			}

			// Parse spec.template.metadata.name for the template app name
			if tmpl, tmplFound, _ := unstructuredNestedMap(spec, "template"); tmplFound {
				if meta, metaFound, _ := unstructuredNestedMap(tmpl, "metadata"); metaFound {
					if name, ok := meta["name"].(string); ok {
						appSet.Template = name
					}
				}
			}

			// Parse spec.syncPolicy logic correctly
			appSet.SyncPolicy = "Manual"
			if tmpl, tmplFound, _ := unstructuredNestedMap(spec, "template"); tmplFound {
				if tmplSpec, tsFound, _ := unstructuredNestedMap(tmpl, "spec"); tsFound {
					if sp, spFound, _ := unstructuredNestedMap(tmplSpec, "syncPolicy"); spFound {
						if _, hasAuto := sp["automated"]; hasAuto {
							appSet.SyncPolicy = "Automated"
						}
					}
				}
			}
		}

		// Parse status.conditions for overall status
		if status, found, _ := unstructuredNestedMap(content, "status"); found {
			if conditions, ok := status["conditions"].([]interface{}); ok {
				appSet.Status = parseAppSetConditionStatus(conditions)
			}
			appSet.AppCount = argoAppSetAppCount(status)
		}

		appSets = append(appSets, appSet)
	}

	return appSets
}

// argoAppSetAppCount returns how many Applications an ApplicationSet manages.
// status.resourcesCount is the full number, because status.resources is cut off
// for very large sets. status.applicationStatus is filled in only for sets with
// a progressive rollout, so it is the fallback for versions without resources.
func argoAppSetAppCount(status map[string]interface{}) int {
	switch count := status["resourcesCount"].(type) {
	case int64:
		return int(count)
	case float64:
		return int(count)
	}
	if resources, ok := status["resources"].([]interface{}); ok {
		return len(resources)
	}
	appStatuses, _ := status["applicationStatus"].([]interface{})
	return len(appStatuses)
}

// parseGeneratorTypes extracts generator type names from the generators array
func parseGeneratorTypes(generators []interface{}) []string {
	types := make([]string, 0, len(generators))
	knownTypes := []string{"list", "clusters", "cluster", "git", "matrix", "merge", "scmProvider", "pullRequest", "clusterDecisionResource", "plugin"}

	for _, gen := range generators {
		genMap, ok := gen.(map[string]interface{})
		if !ok {
			continue
		}
		for _, t := range knownTypes {
			if _, exists := genMap[t]; exists {
				types = append(types, t)
				break
			}
		}
	}

	if len(types) == 0 {
		types = append(types, "unknown")
	}
	return types
}

// parseAppSetConditionStatus returns a human-readable status from ApplicationSet conditions
func parseAppSetConditionStatus(conditions []interface{}) string {
	for _, cond := range conditions {
		condMap, ok := cond.(map[string]interface{})
		if !ok {
			continue
		}
		condType, _ := condMap["type"].(string)
		condStatus, _ := condMap["status"].(string)

		if condType == "ErrorOccurred" && condStatus == "True" {
			return "Error"
		}
		if condType == "ResourcesUpToDate" && condStatus == "True" {
			return "Healthy"
		}
	}
	return "Progressing"
}
