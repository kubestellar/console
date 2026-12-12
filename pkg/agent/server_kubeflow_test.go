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

// kubeflowListKinds registers the list kind for every GVR the handler lists.
// The fake dynamic client panics on List of a GVR it has no list kind for, and
// NewSimpleDynamicClient only derives kinds from seeded objects, so both the
// seeded and the empty (Kubeflow-not-installed) cluster need the full map -
// the kagent_crds_test.go summary-test shape.
var kubeflowListKinds = map[schema.GroupVersionResource]string{
	{Group: kubeflowPipelinesGroup, Version: kubeflowCRDVersion, Resource: kubeflowPipelineRunsResource}: "RunList",
	{Group: kubeflowPipelinesGroup, Version: kubeflowCRDVersion, Resource: kubeflowExperimentsResource}:  "ExperimentList",
	{Group: kubeflowNotebooksGroup, Version: kubeflowCRDVersion, Resource: kubeflowNotebooksResource}:    "NotebookList",
}

func TestServer_HandleKubeflowStatus(t *testing.T) {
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

	// Mock cluster 1: has Kubeflow pipelines CRDs.
	scheme := runtime.NewScheme()
	fakeDyn1 := fake.NewSimpleDynamicClientWithCustomListKinds(scheme, kubeflowListKinds,
		&unstructured.Unstructured{
			Object: map[string]interface{}{
				"apiVersion": "pipelines.kubeflow.org/v1beta1",
				"kind":       "Run",
				"metadata": map[string]interface{}{
					"name":      "training-run-1",
					"namespace": "kubeflow",
				},
				"status": map[string]interface{}{
					"conditions": []interface{}{
						map[string]interface{}{"type": "Succeeded", "status": "True"},
					},
				},
			},
		},
		&unstructured.Unstructured{
			Object: map[string]interface{}{
				"apiVersion": "pipelines.kubeflow.org/v1beta1",
				"kind":       "Run",
				"metadata": map[string]interface{}{
					"name":      "training-run-2",
					"namespace": "kubeflow",
				},
				"status": map[string]interface{}{
					"conditions": []interface{}{
						map[string]interface{}{"type": "Succeeded", "status": "False"},
					},
				},
			},
		},
		&unstructured.Unstructured{
			Object: map[string]interface{}{
				"apiVersion": "pipelines.kubeflow.org/v1beta1",
				"kind":       "Experiment",
				"metadata": map[string]interface{}{
					"name":      "exp-1",
					"namespace": "kubeflow",
				},
			},
		},
	)
	k8sClient.SetDynamicClient("ctx-1", fakeDyn1)
	fakeCS1 := fakek8s.NewSimpleClientset()
	k8sClient.SetClient("ctx-1", fakeCS1)

	// Mock cluster 2: no Kubeflow.
	fakeCS2 := fakek8s.NewSimpleClientset()
	k8sClient.SetClient("ctx-2", fakeCS2)
	fakeDyn2 := fake.NewSimpleDynamicClientWithCustomListKinds(scheme, kubeflowListKinds)
	k8sClient.SetDynamicClient("ctx-2", fakeDyn2)

	req := httptest.NewRequest("GET", "/kubeflow-status", nil)
	req.Host = "localhost"
	req.Header.Set("Authorization", "Bearer test-token")
	w := httptest.NewRecorder()

	server.handleKubeflowStatus(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("Expected 200, got %d. Body: %s", w.Code, w.Body.String())
	}

	var resp kubeflowStatusResponse
	if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
		t.Fatalf("Failed to decode response: %v", err)
	}

	// training-run-2 carries a Succeeded: False condition, so the aggregate
	// must report Unhealthy, not Healthy.
	if resp.Status != "Unhealthy" {
		t.Errorf("Expected status Unhealthy, got %s", resp.Status)
	}
	if len(resp.Runs) != 2 {
		t.Fatalf("Expected 2 runs, got %d", len(resp.Runs))
	}
	if resp.Experiments != 1 {
		t.Errorf("Expected 1 experiment, got %d", resp.Experiments)
	}
	if resp.Runs[0].Status != "True" {
		t.Errorf("Expected run status True, got %s", resp.Runs[0].Status)
	}
}

func TestKubeflowAggregateStatus(t *testing.T) {
	if got := kubeflowAggregateStatus(nil, nil); got != "NotInstalled" {
		t.Errorf("empty = %s, want NotInstalled", got)
	}
	if got := kubeflowAggregateStatus([]kubeflowRun{{Status: "Failed"}}, nil); got != "Unhealthy" {
		t.Errorf("failed run = %s, want Unhealthy", got)
	}
	if got := kubeflowAggregateStatus([]kubeflowRun{{Status: "False"}}, nil); got != "Unhealthy" {
		t.Errorf("run with Succeeded: False condition = %s, want Unhealthy", got)
	}
	if got := kubeflowAggregateStatus(nil, []kubeflowNotebook{{Status: "False"}}); got != "Degraded" {
		t.Errorf("not-ready notebook = %s, want Degraded", got)
	}
	if got := kubeflowAggregateStatus([]kubeflowRun{{Status: "True"}}, nil); got != "Healthy" {
		t.Errorf("succeeded run = %s, want Healthy", got)
	}
}

func TestKubeflowItemStatus(t *testing.T) {
	withCondition := map[string]interface{}{
		"status": map[string]interface{}{
			"conditions": []interface{}{
				map[string]interface{}{"type": "Ready", "status": "True"},
			},
		},
	}
	if got := kubeflowItemStatus(withCondition); got != "True" {
		t.Errorf("condition status = %s, want True", got)
	}

	withPhase := map[string]interface{}{
		"status": map[string]interface{}{"phase": "Running"},
	}
	if got := kubeflowItemStatus(withPhase); got != "Running" {
		t.Errorf("phase status = %s, want Running", got)
	}

	if got := kubeflowItemStatus(map[string]interface{}{}); got != "Unknown" {
		t.Errorf("empty status = %s, want Unknown", got)
	}
}
