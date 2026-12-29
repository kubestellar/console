package agent

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/kubestellar/console/pkg/k8s"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime"
	"k8s.io/apimachinery/pkg/runtime/schema"
	"k8s.io/client-go/dynamic/fake"
	fakek8s "k8s.io/client-go/kubernetes/fake"
	"k8s.io/client-go/tools/clientcmd/api"
)

// argoRolloutsListKinds registers the list kind for every GVR the handler
// lists - the kubeflowListKinds shape.
var argoRolloutsListKinds = map[schema.GroupVersionResource]string{
	{Group: argoRolloutsGroup, Version: argoRolloutsCRDVersion, Resource: argoRolloutsRolloutsResource}:     "RolloutList",
	{Group: argoRolloutsGroup, Version: argoRolloutsCRDVersion, Resource: argoRolloutsAnalysisRunsResource}: "AnalysisRunList",
	{Group: argoRolloutsGroup, Version: argoRolloutsCRDVersion, Resource: argoRolloutsExperimentsResource}:  "ExperimentList",
}

func TestServer_HandleArgoRolloutsStatus(t *testing.T) {
	k8sClient, _ := k8s.NewMultiClusterClient("")
	server := &Server{
		k8sClient:      k8sClient,
		allowedOrigins: []string{"*"},
		agentToken:     "test-token",
	}

	config := &api.Config{
		Clusters: map[string]*api.Cluster{
			"c1": {Server: "https://c1.com"},
			"c2": {Server: "https://c2.com"},
		},
		Contexts: map[string]*api.Context{
			"ctx-1": {Cluster: "c1"},
			"ctx-2": {Cluster: "c2"},
		},
	}
	k8sClient.SetRawConfig(config)

	// Cluster 1: has Argo Rollouts CRDs - a canary rollout mid-progression
	// and a failed AnalysisRun that must read Unhealthy in the aggregate.
	scheme := runtime.NewScheme()
	fakeDyn1 := fake.NewSimpleDynamicClientWithCustomListKinds(scheme, argoRolloutsListKinds,
		&unstructured.Unstructured{
			Object: map[string]interface{}{
				"apiVersion": "argoproj.io/v1alpha1",
				"kind":       "Rollout",
				"metadata": map[string]interface{}{
					"name":      "web-canary",
					"namespace": "rollouts",
				},
				"spec": map[string]interface{}{
					"canary": map[string]interface{}{
						// int64, not int: the fake dynamic client deep-copies
						// fixtures and DeepCopyJSONValue panics on plain ints.
						"steps": []interface{}{
							map[string]interface{}{"setWeight": int64(20)},
							map[string]interface{}{"setWeight": int64(50)},
							map[string]interface{}{"setWeight": int64(80)},
						},
					},
				},
				"status": map[string]interface{}{
					"currentStepIndex": int64(1),
					"conditions": []interface{}{
						map[string]interface{}{"type": "Ready", "status": "True"},
					},
				},
			},
		},
		&unstructured.Unstructured{
			Object: map[string]interface{}{
				"apiVersion": "argoproj.io/v1alpha1",
				"kind":       "AnalysisRun",
				"metadata": map[string]interface{}{
					"name":      "success-rate-check",
					"namespace": "rollouts",
				},
				"status": map[string]interface{}{
					"phase": "Failed",
				},
			},
		},
		&unstructured.Unstructured{
			Object: map[string]interface{}{
				"apiVersion": "argoproj.io/v1alpha1",
				"kind":       "Experiment",
				"metadata": map[string]interface{}{
					"name":      "baseline-experiment",
					"namespace": "rollouts",
				},
			},
		},
	)
	k8sClient.SetDynamicClient("ctx-1", fakeDyn1)
	k8sClient.SetClient("ctx-1", fakek8s.NewSimpleClientset())

	// Cluster 2: no Argo Rollouts.
	fakeDyn2 := fake.NewSimpleDynamicClientWithCustomListKinds(scheme, argoRolloutsListKinds)
	k8sClient.SetDynamicClient("ctx-2", fakeDyn2)
	k8sClient.SetClient("ctx-2", fakek8s.NewSimpleClientset())

	req := httptest.NewRequest("GET", "/argo-rollouts-status", nil)
	req.Host = "localhost"
	req.Header.Set("Authorization", "Bearer test-token")
	w := httptest.NewRecorder()

	server.handleArgoRolloutsStatus(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("Expected 200, got %d. Body: %s", w.Code, w.Body.String())
	}

	var resp argoRolloutsStatusResponse
	if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
		t.Fatalf("Failed to decode response: %v", err)
	}

	// The AnalysisRun phase Failed must read Unhealthy in the aggregate.
	if resp.Status != "Unhealthy" {
		t.Errorf("Expected status Unhealthy, got %s", resp.Status)
	}
	if len(resp.Rollouts) != 1 {
		t.Fatalf("Expected 1 rollout, got %d", len(resp.Rollouts))
	}
	if resp.Rollouts[0].Strategy != "canary" {
		t.Errorf("Expected strategy canary, got %s", resp.Rollouts[0].Strategy)
	}
	if resp.Rollouts[0].CurrentStep != 1 || resp.Rollouts[0].TotalSteps != 3 {
		t.Errorf("Expected step 1 of 3, got %d of %d", resp.Rollouts[0].CurrentStep, resp.Rollouts[0].TotalSteps)
	}
	if resp.Experiments != 1 {
		t.Errorf("Expected 1 experiment, got %d", resp.Experiments)
	}
}

func TestArgoRolloutsAggregateStatus(t *testing.T) {
	if got := argoRolloutsAggregateStatus(nil, nil); got != "NotInstalled" {
		t.Errorf("empty = %s, want NotInstalled", got)
	}
	runs := []argoRolloutsAnalysis{{Name: "run", Namespace: "ns", Status: "Failed"}}
	if got := argoRolloutsAggregateStatus(nil, runs); got != "Unhealthy" {
		t.Errorf("failed analysis = %s, want Unhealthy", got)
	}
	rollouts := []argoRolloutsRollout{{Name: "r", Namespace: "ns", Status: "True"}}
	if got := argoRolloutsAggregateStatus(rollouts, nil); got != "Healthy" {
		t.Errorf("ready rollout = %s, want Healthy", got)
	}
}

func TestArgoRolloutsStrategyAndSteps(t *testing.T) {
	blueGreen := map[string]any{
		"spec": map[string]any{
			"blueGreen": map[string]any{"activeService": "web"},
		},
	}
	if got := argoRolloutsStrategy(blueGreen); got != "blueGreen" {
		t.Errorf("blueGreen spec = %s, want blueGreen", got)
	}
	if got := argoRolloutsStrategy(map[string]any{}); got != "unknown" {
		t.Errorf("no spec = %s, want unknown", got)
	}
	current, total := argoRolloutsStepCounts(map[string]any{
		"spec": map[string]any{},
	})
	if current != 0 || total != 0 {
		t.Errorf("no steps: got %d of %d, want 0 of 0", current, total)
	}
}
