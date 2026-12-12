package agent

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/kubestellar/console/pkg/k8s"
	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	fakek8s "k8s.io/client-go/kubernetes/fake"
	"k8s.io/client-go/tools/clientcmd/api"
)

func TestServer_HandleNotaryStatus(t *testing.T) {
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

	readyStatus := []corev1.ContainerStatus{
		{Ready: true},
		{Ready: true},
	}

	// Cluster 1: has Notary signer pods.
	fakeCS1 := fakek8s.NewSimpleClientset(
		&corev1.Pod{
			ObjectMeta: metav1.ObjectMeta{
				Name:      "notary-signer-abc",
				Namespace: "notary",
				Labels: map[string]string{
					"app.kubernetes.io/part-of":   "notary",
					"app.kubernetes.io/component": "signer",
				},
			},
			Status: corev1.PodStatus{
				Phase:             corev1.PodRunning,
				ContainerStatuses: readyStatus,
			},
		},
		&corev1.Pod{
			ObjectMeta: metav1.ObjectMeta{
				Name:      "notary-server-xyz",
				Namespace: "notary",
				Labels:    map[string]string{"app": "notary"},
			},
			Status: corev1.PodStatus{
				Phase:             corev1.PodRunning,
				ContainerStatuses: readyStatus,
			},
		},
	)
	k8sClient.SetClient("ctx-1", fakeCS1)

	// Cluster 2: no Notary.
	k8sClient.SetClient("ctx-2", fakek8s.NewSimpleClientset())

	req := httptest.NewRequest("GET", "/notary-status", nil)
	req.Host = "localhost"
	req.Header.Set("Authorization", "Bearer test-token")
	w := httptest.NewRecorder()

	server.handleNotaryStatus(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("Expected 200, got %d. Body: %s", w.Code, w.Body.String())
	}

	var resp notaryStatusResponse
	if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
		t.Fatalf("Failed to decode response: %v", err)
	}

	if resp.Status != "Healthy" {
		t.Errorf("Expected status Healthy, got %s", resp.Status)
	}
	if len(resp.Pods) != 2 {
		t.Fatalf("Expected 2 pods, got %d", len(resp.Pods))
	}
	if resp.SignerCount != 1 {
		t.Errorf("Expected 1 signer pod, got %d", resp.SignerCount)
	}
}

func TestNotaryAggregateStatus(t *testing.T) {
	if got := notaryAggregateStatus(nil); got != "NotInstalled" {
		t.Errorf("empty = %s, want NotInstalled", got)
	}
	if got := notaryAggregateStatus([]notaryPod{{Status: "Failed"}}); got != "Unhealthy" {
		t.Errorf("failed pod = %s, want Unhealthy", got)
	}
	if got := notaryAggregateStatus([]notaryPod{{Status: "Pending"}}); got != "Degraded" {
		t.Errorf("pending pod = %s, want Degraded", got)
	}
	if got := notaryAggregateStatus([]notaryPod{{Status: "Running"}}); got != "Healthy" {
		t.Errorf("running pod = %s, want Healthy", got)
	}
}

func TestNotaryReadySummary(t *testing.T) {
	pod := &corev1.Pod{
		Status: corev1.PodStatus{
			ContainerStatuses: []corev1.ContainerStatus{
				{Ready: true}, {Ready: false},
			},
		},
	}
	if got := notaryReadySummary(pod); got != "1/2" {
		t.Errorf("ready summary = %s, want 1/2", got)
	}
}
