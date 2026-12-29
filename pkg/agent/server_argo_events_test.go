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

// argoEventsListKinds registers the list kind for every GVR the handler
// lists, so the fake dynamic client can List both seeded and empty GVRs -
// the kubeflowListKinds shape.
var argoEventsListKinds = map[schema.GroupVersionResource]string{
	{Group: argoEventsGroup, Version: argoEventsCRDVersion, Resource: argoEventsEventSourcesResource}: "EventSourceList",
	{Group: argoEventsGroup, Version: argoEventsCRDVersion, Resource: argoEventsSensorsResource}:      "SensorList",
	{Group: argoEventsGroup, Version: argoEventsCRDVersion, Resource: argoEventsEventBusResource}:     "EventBusList",
}

func TestServer_HandleArgoEventsStatus(t *testing.T) {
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

	// Cluster 1: has Argo Events CRDs - a ready webhook EventSource, a
	// Sensor with two triggers, a ready EventBus, and one failed-Ready
	// EventSource that must read Degraded in the aggregate.
	scheme := runtime.NewScheme()
	fakeDyn1 := fake.NewSimpleDynamicClientWithCustomListKinds(scheme, argoEventsListKinds,
		&unstructured.Unstructured{
			Object: map[string]interface{}{
				"apiVersion": "argoproj.io/v1alpha1",
				"kind":       "EventSource",
				"metadata": map[string]interface{}{
					"name":      "webhook-source",
					"namespace": "argo-events",
				},
				"status": map[string]interface{}{
					"conditions": []interface{}{
						map[string]interface{}{"type": "Ready", "status": "True"},
					},
				},
			},
		},
		&unstructured.Unstructured{
			Object: map[string]interface{}{
				"apiVersion": "argoproj.io/v1alpha1",
				"kind":       "EventSource",
				"metadata": map[string]interface{}{
					"name":      "calendar-source",
					"namespace": "argo-events",
				},
				"status": map[string]interface{}{
					"conditions": []interface{}{
						map[string]interface{}{"type": "Ready", "status": "False"},
					},
				},
			},
		},
		&unstructured.Unstructured{
			Object: map[string]interface{}{
				"apiVersion": "argoproj.io/v1alpha1",
				"kind":       "Sensor",
				"metadata": map[string]interface{}{
					"name":      "deploy-sensor",
					"namespace": "argo-events",
				},
				"spec": map[string]interface{}{
					"triggers": []interface{}{
						map[string]interface{}{"name": "create-deployment"},
						map[string]interface{}{"name": "notify-slack"},
					},
				},
				"status": map[string]interface{}{
					"conditions": []interface{}{
						map[string]interface{}{"type": "Ready", "status": "True"},
					},
				},
			},
		},
		&unstructured.Unstructured{
			Object: map[string]interface{}{
				"apiVersion": "argoproj.io/v1alpha1",
				"kind":       "EventBus",
				"metadata": map[string]interface{}{
					"name":      "default",
					"namespace": "argo-events",
				},
				"status": map[string]interface{}{
					"conditions": []interface{}{
						map[string]interface{}{"type": "Ready", "status": "True"},
					},
				},
			},
		},
	)
	k8sClient.SetDynamicClient("ctx-1", fakeDyn1)
	k8sClient.SetClient("ctx-1", fakek8s.NewSimpleClientset())

	// Cluster 2: no Argo Events.
	fakeDyn2 := fake.NewSimpleDynamicClientWithCustomListKinds(scheme, argoEventsListKinds)
	k8sClient.SetDynamicClient("ctx-2", fakeDyn2)
	k8sClient.SetClient("ctx-2", fakek8s.NewSimpleClientset())

	req := httptest.NewRequest("GET", "/argo-events-status", nil)
	req.Host = "localhost"
	req.Header.Set("Authorization", "Bearer test-token")
	w := httptest.NewRecorder()

	server.handleArgoEventsStatus(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("Expected 200, got %d. Body: %s", w.Code, w.Body.String())
	}

	var resp argoEventsStatusResponse
	if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
		t.Fatalf("Failed to decode response: %v", err)
	}

	// calendar-source carries Ready: False, so the aggregate must read
	// Degraded, not Healthy.
	if resp.Status != "Degraded" {
		t.Errorf("Expected status Degraded, got %s", resp.Status)
	}
	if len(resp.EventSources) != 2 {
		t.Fatalf("Expected 2 event sources, got %d", len(resp.EventSources))
	}
	if len(resp.Sensors) != 1 {
		t.Fatalf("Expected 1 sensor, got %d", len(resp.Sensors))
	}
	if resp.Sensors[0].Triggers != 2 {
		t.Errorf("Expected sensor to carry 2 triggers, got %d", resp.Sensors[0].Triggers)
	}
	if resp.TriggersCount != 2 {
		t.Errorf("Expected triggersCount 2, got %d", resp.TriggersCount)
	}
	if len(resp.EventBuses) != 1 {
		t.Errorf("Expected 1 event bus, got %d", len(resp.EventBuses))
	}
}

func TestArgoEventsAggregateStatus(t *testing.T) {
	if got := argoEventsAggregateStatus(nil, nil, nil); got != "NotInstalled" {
		t.Errorf("empty = %s, want NotInstalled", got)
	}
	buses := []argoEventsEventBus{{Name: "bus", Namespace: "ns", Status: "False"}}
	if got := argoEventsAggregateStatus(nil, nil, buses); got != "Unhealthy" {
		t.Errorf("failed bus = %s, want Unhealthy", got)
	}
	sources := []argoEventsEventSource{{Name: "src", Namespace: "ns", Status: "True"}}
	if got := argoEventsAggregateStatus(sources, nil, nil); got != "Healthy" {
		t.Errorf("ready source = %s, want Healthy", got)
	}
}

func TestArgoEventsSensorTriggerCount(t *testing.T) {
	if got := argoEventsSensorTriggerCount(map[string]any{}); got != 0 {
		t.Errorf("no spec = %d, want 0", got)
	}
	obj := map[string]any{
		"spec": map[string]any{
			"triggers": []any{map[string]any{"name": "a"}, map[string]any{"name": "b"}, map[string]any{"name": "c"}},
		},
	}
	if got := argoEventsSensorTriggerCount(obj); got != 3 {
		t.Errorf("3 triggers = %d, want 3", got)
	}
}
