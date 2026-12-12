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

// Kubeflow-specific constants — no magic numbers (issue console-marketplace#1321).
const (
	// kubeflowPipelineRunsResource is the plural resource name for the
	// Kubeflow Pipelines Run CRD (pipelines.kubeflow.org API group).
	kubeflowPipelineRunsResource = "runs"

	// kubeflowExperimentsResource is the plural resource name for the
	// Kubeflow Pipelines Experiment CRD.
	kubeflowExperimentsResource = "experiments"

	// kubeflowNotebooksResource is the plural resource name for the
	// Kubeflow Notebooks CRD (notebooks.kubeflow.org API group).
	kubeflowNotebooksResource = "notebooks"

	// kubeflowPipelinesGroup is the API group for Kubeflow Pipelines CRDs.
	kubeflowPipelinesGroup = "pipelines.kubeflow.org"

	// kubeflowNotebooksGroup is the API group for Kubeflow Notebooks CRDs.
	kubeflowNotebooksGroup = "notebooks.kubeflow.org"

	// kubeflowCRDVersion is the served version of the Kubeflow CRDs.
	kubeflowCRDVersion = "v1beta1"
)

// kubeflowStatusResponse is the JSON response shape for /kubeflow-status.
type kubeflowStatusResponse struct {
	Status      string             `json:"status"`
	Runs        []kubeflowRun      `json:"runs"`
	Notebooks   []kubeflowNotebook `json:"notebooks"`
	Experiments int                `json:"experiments"`
}

// kubeflowRun represents one Kubeflow Pipelines run.
type kubeflowRun struct {
	Name      string `json:"name"`
	Namespace string `json:"namespace"`
	Status    string `json:"status"`
	Cluster   string `json:"cluster,omitempty"`
}

// kubeflowNotebook represents one Kubeflow notebook server.
type kubeflowNotebook struct {
	Name      string `json:"name"`
	Namespace string `json:"namespace"`
	Status    string `json:"status"`
	Cluster   string `json:"cluster,omitempty"`
}

// handleKubeflowStatus aggregates Kubeflow pipeline runs, experiments, and
// notebook servers across all deduplicated clusters.
// Route: GET /kubeflow-status
func (s *Server) handleKubeflowStatus(w http.ResponseWriter, r *http.Request) {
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
		writeJSON(w, kubeflowStatusResponse{
			Status:    "NotInstalled",
			Runs:      []kubeflowRun{},
			Notebooks: []kubeflowNotebook{},
		})
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), agentExtendedTimeout)
	defer cancel()

	// Use DeduplicatedClusters to avoid double-counting the same physical
	// cluster reachable via multiple kubeconfig contexts.
	clusters, err := s.k8sClient.DeduplicatedClusters(ctx)
	if err != nil {
		slog.Warn("kubeflow: failed to list clusters", "error", err)
		writeJSONError(w, http.StatusServiceUnavailable, "unable to list clusters")
		return
	}

	var mu sync.Mutex
	var wg sync.WaitGroup
	runs := make([]kubeflowRun, 0)
	notebooks := make([]kubeflowNotebook, 0)
	experiments := 0

	for _, cl := range clusters {
		contextName := cl.Context
		wg.Add(1)
		safego.GoWith("kubeflow/"+contextName, func() {
			defer wg.Done()
			clusterRuns, clusterNotebooks, clusterExperiments := s.queryKubeflowCluster(ctx, contextName)
			mu.Lock()
			runs = append(runs, clusterRuns...)
			notebooks = append(notebooks, clusterNotebooks...)
			experiments += clusterExperiments
			mu.Unlock()
		})
	}
	wg.Wait()

	status := kubeflowAggregateStatus(runs, notebooks)
	writeJSON(w, kubeflowStatusResponse{
		Status:      status,
		Runs:        runs,
		Notebooks:   notebooks,
		Experiments: experiments,
	})
}

// queryKubeflowCluster queries a single cluster for Kubeflow CRDs. A cluster
// without the CRDs installed yields empty lists (Kubeflow not installed
// there), not an error — mirroring how the Cilium handler tolerates a
// cluster without Cilium.
func (s *Server) queryKubeflowCluster(ctx context.Context, contextName string) ([]kubeflowRun, []kubeflowNotebook, int) {
	runs := make([]kubeflowRun, 0)
	notebooks := make([]kubeflowNotebook, 0)
	experiments := 0

	dynClient, err := s.k8sClient.GetDynamicClient(contextName)
	if err != nil {
		slog.Debug("kubeflow: cannot get client", "cluster", sanitize.LogString(contextName), "error", err)
		return runs, notebooks, experiments
	}

	pipelinesGVR := schema.GroupVersionResource{
		Group:    kubeflowPipelinesGroup,
		Version:  kubeflowCRDVersion,
		Resource: kubeflowPipelineRunsResource,
	}
	runList, err := dynClient.Resource(pipelinesGVR).Namespace("").List(ctx, metav1.ListOptions{})
	if err != nil {
		slog.Debug("kubeflow: runs CRD not available", "cluster", sanitize.LogString(contextName), "error", err)
	} else {
		for _, item := range runList.Items {
			runs = append(runs, kubeflowRun{
				Name:      item.GetName(),
				Namespace: item.GetNamespace(),
				Status:    kubeflowItemStatus(item.Object),
				Cluster:   contextName,
			})
		}
	}

	experimentsGVR := schema.GroupVersionResource{
		Group:    kubeflowPipelinesGroup,
		Version:  kubeflowCRDVersion,
		Resource: kubeflowExperimentsResource,
	}
	experimentList, err := dynClient.Resource(experimentsGVR).Namespace("").List(ctx, metav1.ListOptions{})
	if err != nil {
		slog.Debug("kubeflow: experiments CRD not available", "cluster", sanitize.LogString(contextName), "error", err)
	} else {
		experiments = len(experimentList.Items)
	}

	notebooksGVR := schema.GroupVersionResource{
		Group:    kubeflowNotebooksGroup,
		Version:  kubeflowCRDVersion,
		Resource: kubeflowNotebooksResource,
	}
	notebookList, err := dynClient.Resource(notebooksGVR).Namespace("").List(ctx, metav1.ListOptions{})
	if err != nil {
		slog.Debug("kubeflow: notebooks CRD not available", "cluster", sanitize.LogString(contextName), "error", err)
	} else {
		for _, item := range notebookList.Items {
			notebooks = append(notebooks, kubeflowNotebook{
				Name:      item.GetName(),
				Namespace: item.GetNamespace(),
				Status:    kubeflowItemStatus(item.Object),
				Cluster:   contextName,
			})
		}
	}

	return runs, notebooks, experiments
}

// kubeflowItemStatus extracts a readable status from an unstructured CR's
// status.conditions, preferring the Ready/Type condition's status over a
// raw phase field.
func kubeflowItemStatus(obj map[string]any) string {
	statusMap, _ := obj["status"].(map[string]any)
	if statusMap != nil {
		if conditions, ok := statusMap["conditions"].([]any); ok {
			for _, condAny := range conditions {
				cond, _ := condAny.(map[string]any)
				if cond == nil {
					continue
				}
				condType, _ := cond["type"].(string)
				if condType == "Ready" || condType == "Succeeded" {
					if condStatus, _ := cond["status"].(string); condStatus != "" {
						return condStatus
					}
				}
			}
		}
		if phase, _ := statusMap["phase"].(string); phase != "" {
			return phase
		}
	}
	return "Unknown"
}

// kubeflowAggregateStatus derives the card's overall status from the
// collected runs and notebooks.
func kubeflowAggregateStatus(runs []kubeflowRun, notebooks []kubeflowNotebook) string {
	if len(runs) == 0 && len(notebooks) == 0 {
		return "NotInstalled"
	}
	for _, run := range runs {
		// kubeflowItemStatus reports the Ready/Succeeded condition's status
		// string ("True"/"False") when a condition exists, and falls back to
		// the phase ("Failed"/"Error") otherwise. A "False" Succeeded
		// condition means the run finished without success, so it is a
		// failure, not in-flight.
		if run.Status == "Failed" || run.Status == "Error" || run.Status == "False" {
			return "Unhealthy"
		}
	}
	for _, notebook := range notebooks {
		if notebook.Status == "False" || notebook.Status == "Failed" {
			return "Degraded"
		}
	}
	return "Healthy"
}
