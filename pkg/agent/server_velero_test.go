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
	"k8s.io/client-go/tools/clientcmd/api"
)

// veleroListKinds registers the list kind for every GVR the handler
// lists, so the fake dynamic client can List both seeded and empty GVRs -
// the argoEventsListKinds shape.
var veleroListKinds = map[schema.GroupVersionResource]string{
	{Group: veleroGroup, Version: veleroCRDVersion, Resource: veleroBackupsResource}: "BackupList",
	{Group: veleroGroup, Version: veleroCRDVersion, Resource: veleroBSLResource}:     "BackupStorageLocationList",
}

func TestServer_HandleVeleroBackupStatus(t *testing.T) {
	k8sClient, _ := k8s.NewMultiClusterClient("")
	server := &Server{
		k8sClient:      k8sClient,
		allowedOrigins: []string{"*"},
		agentToken:     "test-token",
	}

	config := &api.Config{
		Clusters: map[string]*api.Cluster{
			"c1": {Server: "https://c1.com"},
		},
		Contexts: map[string]*api.Context{
			"ctx-1": {Cluster: "c1"},
		},
	}
	k8sClient.SetRawConfig(config)

	// Cluster 1: has Velero CRDs - one completed backup, one failed
	// backup (Unhealthy aggregate), and an available BSL.
	scheme := runtime.NewScheme()
	fakeDyn1 := fake.NewSimpleDynamicClientWithCustomListKinds(scheme, veleroListKinds,
		&unstructured.Unstructured{
			Object: map[string]interface{}{
				"apiVersion": "velero.io/v1",
				"kind":       "Backup",
				"metadata": map[string]interface{}{
					"name":      "daily-20261229",
					"namespace": "velero",
				},
				"spec": map[string]interface{}{
					"storageLocation": "default",
				},
				"status": map[string]interface{}{
					"phase":               "Completed",
					"completionTimestamp": "2026-12-29T02:15:30Z",
					"startTimestamp":      "2026-12-29T02:00:00Z",
					"errors":              float64(0),
					"warnings":            float64(2),
				},
			},
		},
		&unstructured.Unstructured{
			Object: map[string]interface{}{
				"apiVersion": "velero.io/v1",
				"kind":       "Backup",
				"metadata": map[string]interface{}{
					"name":      "daily-20261230",
					"namespace": "velero",
				},
				"spec": map[string]interface{}{
					"storageLocation": "default",
				},
				"status": map[string]interface{}{
					"phase":               "Failed",
					"completionTimestamp": "2026-12-30T02:10:00Z",
					"startTimestamp":      "2026-12-30T02:00:00Z",
					"errors":              float64(3),
				},
			},
		},
		&unstructured.Unstructured{
			Object: map[string]interface{}{
				"apiVersion": "velero.io/v1",
				"kind":       "BackupStorageLocation",
				"metadata": map[string]interface{}{
					"name":      "default",
					"namespace": "velero",
				},
				"status": map[string]interface{}{
					"phase":          "Available",
					"lastSyncedTime": "2026-12-30T02:09:00Z",
				},
			},
		},
	)
	k8sClient.SetDynamicClient("ctx-1", fakeDyn1)

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/velero-backup-status", nil)
	req.Header.Set("Authorization", "Bearer test-token")
	server.handleVeleroBackupStatus(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	var resp veleroStatusResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("bad json: %v", err)
	}
	if resp.Status != "Unhealthy" {
		t.Errorf("expected Unhealthy (failed backup present), got %s", resp.Status)
	}
	if len(resp.Backups) != 2 {
		t.Errorf("expected 2 backups, got %d", len(resp.Backups))
	}
	if len(resp.Locations) != 1 {
		t.Errorf("expected 1 location, got %d", len(resp.Locations))
	}
	if resp.CompletedCount != 1 || resp.FailedCount != 1 {
		t.Errorf("expected 1 completed / 1 failed, got %d/%d", resp.CompletedCount, resp.FailedCount)
	}
	if resp.LastCompletedAt != "2026-12-29T02:15:30Z" {
		t.Errorf("expected last completed 2026-12-29T02:15:30Z, got %q", resp.LastCompletedAt)
	}
}

func TestServer_HandleVeleroBackupStatusNotInstalled(t *testing.T) {
	k8sClient, _ := k8s.NewMultiClusterClient("")
	server := &Server{
		k8sClient:      k8sClient,
		allowedOrigins: []string{"*"},
		agentToken:     "test-token",
	}

	config := &api.Config{
		Clusters: map[string]*api.Cluster{
			"c1": {Server: "https://c1.com"},
		},
		Contexts: map[string]*api.Context{
			"ctx-1": {Cluster: "c1"},
		},
	}
	k8sClient.SetRawConfig(config)

	// Empty dynamic client: no Velero CRDs anywhere.
	scheme := runtime.NewScheme()
	fakeDyn1 := fake.NewSimpleDynamicClientWithCustomListKinds(scheme, veleroListKinds)
	k8sClient.SetDynamicClient("ctx-1", fakeDyn1)

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/velero-backup-status", nil)
	req.Header.Set("Authorization", "Bearer test-token")
	server.handleVeleroBackupStatus(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	var resp veleroStatusResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("bad json: %v", err)
	}
	if resp.Status != "NotInstalled" {
		t.Errorf("expected NotInstalled, got %s", resp.Status)
	}
}

func TestVeleroAggregateStatus(t *testing.T) {
	cases := []struct {
		name      string
		backups   []veleroBackup
		locations []veleroBSL
		want      string
	}{
		{"empty", nil, nil, "NotInstalled"},
		{"failed backup", []veleroBackup{{Phase: "Failed"}}, nil, "Unhealthy"},
		{"unavailable bsl", nil, []veleroBSL{{Phase: "Unavailable"}}, "Unhealthy"},
		{"partially failed", []veleroBackup{{Phase: "Completed"}, {Phase: "PartiallyFailed"}}, nil, "Degraded"},
		{"bsl syncing", nil, []veleroBSL{{Phase: "Syncing"}}, "Degraded"},
		{"healthy", []veleroBackup{{Phase: "Completed"}}, []veleroBSL{{Phase: "Available"}}, "Healthy"},
	}
	for _, tc := range cases {
		if got := veleroAggregateStatus(tc.backups, tc.locations); got != tc.want {
			t.Errorf("%s: expected %s, got %s", tc.name, tc.want, got)
		}
	}
}
