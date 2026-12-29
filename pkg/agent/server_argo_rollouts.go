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

// Argo Rollouts-specific constants — no magic numbers (issue console-marketplace#1552).
const (
	// argoRolloutsGroup is the API group for the Argo Rollouts CRDs.
	argoRolloutsGroup = "argoproj.io"

	// argoRolloutsCRDVersion is the served version of the Argo Rollouts CRDs.
	argoRolloutsCRDVersion = "v1alpha1"

	// argoRolloutsRolloutsResource is the plural resource name for the
	// Rollout CRD (progressive delivery: canary and blue-green strategies).
	argoRolloutsRolloutsResource = "rollouts"

	// argoRolloutsAnalysisRunsResource is the plural resource name for the
	// AnalysisRun CRD (metric verdicts that gate rollout progression).
	argoRolloutsAnalysisRunsResource = "analysisruns"

	// argoRolloutsExperimentsResource is the plural resource name for the
	// Experiment CRD (temporary template runs used by canary analysis).
	argoRolloutsExperimentsResource = "experiments"
)

// argoRolloutsStatusResponse is the JSON response shape for /argo-rollouts-status.
type argoRolloutsStatusResponse struct {
	Status       string                 `json:"status"`
	Rollouts     []argoRolloutsRollout  `json:"rollouts"`
	AnalysisRuns []argoRolloutsAnalysis `json:"analysisRuns"`
	Experiments  int                    `json:"experiments"`
}

// argoRolloutsRollout represents one Argo Rollouts Rollout.
type argoRolloutsRollout struct {
	Name            string `json:"name"`
	Namespace       string `json:"namespace"`
	Status          string `json:"status"`
	Strategy        string `json:"strategy"`
	CurrentStep     int    `json:"currentStep"`
	TotalSteps      int    `json:"totalSteps"`
	Cluster         string `json:"cluster,omitempty"`
}

// argoRolloutsAnalysis represents one AnalysisRun verdict.
type argoRolloutsAnalysis struct {
	Name      string `json:"name"`
	Namespace string `json:"namespace"`
	Status    string `json:"status"`
	Cluster   string `json:"cluster,omitempty"`
}

// handleArgoRolloutsStatus aggregates Argo Rollouts rollout phases, analysis
// run verdicts, and experiments across all deduplicated clusters.
// Route: GET /argo-rollouts-status
func (s *Server) handleArgoRolloutsStatus(w http.ResponseWriter, r *http.Request) {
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
		writeJSON(w, argoRolloutsStatusResponse{
			Status:       "NotInstalled",
			Rollouts:     []argoRolloutsRollout{},
			AnalysisRuns: []argoRolloutsAnalysis{},
		})
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), agentExtendedTimeout)
	defer cancel()

	// Use DeduplicatedClusters to avoid double-counting the same physical
	// cluster reachable via multiple kubeconfig contexts.
	clusters, err := s.k8sClient.DeduplicatedClusters(ctx)
	if err != nil {
		slog.Warn("argo-rollouts: failed to list clusters", "error", err)
		writeJSONError(w, http.StatusServiceUnavailable, "unable to list clusters")
		return
	}

	var mu sync.Mutex
	var wg sync.WaitGroup
	rollouts := make([]argoRolloutsRollout, 0)
	analysisRuns := make([]argoRolloutsAnalysis, 0)
	experiments := 0

	for _, cl := range clusters {
		contextName := cl.Context
		wg.Add(1)
		safego.GoWith("argo-rollouts/"+contextName, func() {
			defer wg.Done()
			clusterRollouts, clusterAnalysis, clusterExperiments := s.queryArgoRolloutsCluster(ctx, contextName)
			mu.Lock()
			rollouts = append(rollouts, clusterRollouts...)
			analysisRuns = append(analysisRuns, clusterAnalysis...)
			experiments += clusterExperiments
			mu.Unlock()
		})
	}
	wg.Wait()

	status := argoRolloutsAggregateStatus(rollouts, analysisRuns)
	writeJSON(w, argoRolloutsStatusResponse{
		Status:       status,
		Rollouts:     rollouts,
		AnalysisRuns: analysisRuns,
		Experiments:  experiments,
	})
}

// queryArgoRolloutsCluster queries a single cluster for Argo Rollouts CRDs.
// A cluster without the CRDs installed yields empty lists (Argo Rollouts not
// installed there), not an error — mirroring how the Cilium handler
// tolerates a cluster without Cilium.
func (s *Server) queryArgoRolloutsCluster(ctx context.Context, contextName string) ([]argoRolloutsRollout, []argoRolloutsAnalysis, int) {
	rollouts := make([]argoRolloutsRollout, 0)
	analysisRuns := make([]argoRolloutsAnalysis, 0)
	experiments := 0

	dynClient, err := s.k8sClient.GetDynamicClient(contextName)
	if err != nil {
		slog.Debug("argo-rollouts: cannot get client", "cluster", sanitize.LogString(contextName), "error", err)
		return rollouts, analysisRuns, experiments
	}

	rolloutsGVR := schema.GroupVersionResource{
		Group:    argoRolloutsGroup,
		Version:  argoRolloutsCRDVersion,
		Resource: argoRolloutsRolloutsResource,
	}
	rolloutList, err := dynClient.Resource(rolloutsGVR).Namespace("").List(ctx, metav1.ListOptions{})
	if err != nil {
		slog.Debug("argo-rollouts: rollouts CRD not available", "cluster", sanitize.LogString(contextName), "error", err)
	} else {
		for _, item := range rolloutList.Items {
			currentStep, totalSteps := argoRolloutsStepCounts(item.Object)
			rollouts = append(rollouts, argoRolloutsRollout{
				Name:        item.GetName(),
				Namespace:   item.GetNamespace(),
				Status:      argoEventsItemStatus(item.Object),
				Strategy:    argoRolloutsStrategy(item.Object),
				CurrentStep: currentStep,
				TotalSteps:  totalSteps,
				Cluster:     contextName,
			})
		}
	}

	analysisGVR := schema.GroupVersionResource{
		Group:    argoRolloutsGroup,
		Version:  argoRolloutsCRDVersion,
		Resource: argoRolloutsAnalysisRunsResource,
	}
	analysisList, err := dynClient.Resource(analysisGVR).Namespace("").List(ctx, metav1.ListOptions{})
	if err != nil {
		slog.Debug("argo-rollouts: analysisruns CRD not available", "cluster", sanitize.LogString(contextName), "error", err)
	} else {
		for _, item := range analysisList.Items {
			analysisRuns = append(analysisRuns, argoRolloutsAnalysis{
				Name:      item.GetName(),
				Namespace: item.GetNamespace(),
				Status:    argoEventsItemStatus(item.Object),
				Cluster:   contextName,
			})
		}
	}

	experimentsGVR := schema.GroupVersionResource{
		Group:    argoRolloutsGroup,
		Version:  argoRolloutsCRDVersion,
		Resource: argoRolloutsExperimentsResource,
	}
	experimentList, err := dynClient.Resource(experimentsGVR).Namespace("").List(ctx, metav1.ListOptions{})
	if err != nil {
		slog.Debug("argo-rollouts: experiments CRD not available", "cluster", sanitize.LogString(contextName), "error", err)
	} else {
		experiments = len(experimentList.Items)
	}

	return rollouts, analysisRuns, experiments
}

// argoRolloutsStrategy reads the rollout's strategy name from spec
// (canary or blueGreen).
func argoRolloutsStrategy(obj map[string]any) string {
	specMap, _ := obj["spec"].(map[string]any)
	if specMap == nil {
		return "unknown"
	}
	if _, ok := specMap["canary"]; ok {
		return "canary"
	}
	if _, ok := specMap["blueGreen"]; ok {
		return "blueGreen"
	}
	return "unknown"
}

// argoRolloutsStepCounts reads status.currentStepIndex and the strategy's
// steps length for the rollout progress indicator.
func argoRolloutsStepCounts(obj map[string]any) (int, int) {
	totalSteps := 0
	specMap, _ := obj["spec"].(map[string]any)
	if specMap != nil {
		if canary, ok := specMap["canary"].(map[string]any); ok {
			if steps, ok := canary["steps"].([]any); ok {
				totalSteps = len(steps)
			}
		} else if blueGreen, ok := specMap["blueGreen"].(map[string]any); ok {
			// blueGreen has no step list; the phase alone carries progress.
			_ = blueGreen
			totalSteps = 0
		}
	}
	currentStep := 0
	statusMap, _ := obj["status"].(map[string]any)
	if statusMap != nil {
		if idx, ok := statusMap["currentStepIndex"].(int64); ok {
			currentStep = int(idx)
		} else if idxFloat, ok := statusMap["currentStepIndex"].(float64); ok {
			currentStep = int(idxFloat)
		}
	}
	return currentStep, totalSteps
}

// argoRolloutsAggregateStatus derives the card's overall status from the
// collected rollouts and analysis runs.
func argoRolloutsAggregateStatus(rollouts []argoRolloutsRollout, analysisRuns []argoRolloutsAnalysis) string {
	if len(rollouts) == 0 && len(analysisRuns) == 0 {
		return "NotInstalled"
	}
	for _, run := range analysisRuns {
		// A Failed or Error AnalysisRun verdict halts its rollout, so it
		// reads Unhealthy.
		if run.Status == "Failed" || run.Status == "Error" || run.Status == "False" || run.Status == "Unsuccessful" {
			return "Unhealthy"
		}
	}
	for _, rollout := range rollouts {
		if rollout.Status == "Degraded" || rollout.Status == "Error" || rollout.Status == "False" {
			return "Degraded"
		}
	}
	return "Healthy"
}
