package agent

import (
	"context"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/kubestellar/console/pkg/agent/httputil"
	"github.com/kubestellar/console/pkg/safego"
	"github.com/kubestellar/console/pkg/sanitize"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/runtime/schema"
)

// Velero-specific constants — no magic numbers (issue console#26707).
const (
	// veleroGroup is the API group for the Velero CRDs.
	veleroGroup = "velero.io"

	// veleroCRDVersion is the served version of the Velero CRDs.
	veleroCRDVersion = "v1"

	// veleroBackupsResource is the plural resource name for the Backup CRD.
	veleroBackupsResource = "backups"

	// veleroBSLResource is the plural resource name for the
	// BackupStorageLocation CRD.
	veleroBSLResource = "backupstoragelocations"
)

// veleroStatusResponse is the JSON response shape for /velero-backup-status.
type veleroStatusResponse struct {
	Status          string         `json:"status"`
	Backups         []veleroBackup `json:"backups"`
	Locations       []veleroBSL    `json:"locations"`
	CompletedCount  int            `json:"completedCount"`
	FailedCount     int            `json:"failedCount"`
	LastCompletedAt string         `json:"lastCompletedAt,omitempty"`
	LastError       string         `json:"lastError,omitempty"`
}

// veleroBackup represents one Velero Backup CR.
type veleroBackup struct {
	Name        string `json:"name"`
	Namespace   string `json:"namespace"`
	Phase       string `json:"phase"`
	CompletedAt string `json:"completedAt,omitempty"`
	CreatedAt   string `json:"createdAt,omitempty"`
	Errors      int    `json:"errors"`
	Warnings    int    `json:"warnings"`
	Expiration  string `json:"expiration,omitempty"`
	Location    string `json:"location,omitempty"`
	Cluster     string `json:"cluster,omitempty"`
}

// veleroBSL represents one Velero BackupStorageLocation CR.
type veleroBSL struct {
	Name       string `json:"name"`
	Namespace  string `json:"namespace"`
	Phase      string `json:"phase"`
	LastSynced string `json:"lastSynced,omitempty"`
	Cluster    string `json:"cluster,omitempty"`
}

// handleVeleroBackupStatus aggregates Velero Backup CRs and
// BackupStorageLocations across all deduplicated clusters.
// Route: GET /velero-backup-status
func (s *Server) handleVeleroBackupStatus(w http.ResponseWriter, r *http.Request) {
	if !httputil.RequireJSON(s, w, r) {
		return
	}

	if s.k8sClient == nil {
		writeJSON(w, veleroStatusResponse{
			Status:    "NotInstalled",
			Backups:   []veleroBackup{},
			Locations: []veleroBSL{},
		})
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), agentExtendedTimeout)
	defer cancel()

	// Use DeduplicatedClusters to avoid double-counting the same physical
	// cluster reachable via multiple kubeconfig contexts.
	clusters, err := s.k8sClient.DeduplicatedClusters(ctx)
	if err != nil {
		slog.Warn("velero: failed to list clusters", "error", err)
		writeJSONError(w, http.StatusServiceUnavailable, "unable to list clusters")
		return
	}

	var mu sync.Mutex
	var wg sync.WaitGroup
	backups := make([]veleroBackup, 0)
	locations := make([]veleroBSL, 0)

	for _, cl := range clusters {
		contextName := cl.Context
		wg.Add(1)
		safego.GoWith("velero/"+contextName, func() {
			defer wg.Done()
			clusterBackups, clusterLocations := s.queryVeleroCluster(ctx, contextName)
			mu.Lock()
			backups = append(backups, clusterBackups...)
			locations = append(locations, clusterLocations...)
			mu.Unlock()
		})
	}
	wg.Wait()

	status := veleroAggregateStatus(backups, locations)
	resp := veleroStatusResponse{
		Status:    status,
		Backups:   backups,
		Locations: locations,
	}
	for _, b := range backups {
		switch b.Phase {
		case "Completed":
			resp.CompletedCount++
			if b.CompletedAt > resp.LastCompletedAt {
				resp.LastCompletedAt = b.CompletedAt
			}
		case "Failed":
			resp.FailedCount++
			if b.CompletedAt > resp.LastError {
				resp.LastError = b.CompletedAt
			}
		}
	}
	writeJSON(w, resp)
}

// queryVeleroCluster queries a single cluster for Velero CRDs. A cluster
// without the CRDs installed yields empty lists (Velero not installed
// there), not an error — mirroring how the Cilium and Argo Events
// handlers tolerate a cluster without their CRDs.
func (s *Server) queryVeleroCluster(ctx context.Context, contextName string) ([]veleroBackup, []veleroBSL) {
	backups := make([]veleroBackup, 0)
	locations := make([]veleroBSL, 0)

	dynClient, err := s.k8sClient.GetDynamicClient(contextName)
	if err != nil {
		slog.Debug("velero: cannot get client", "cluster", sanitize.LogString(contextName), "error", err)
		return backups, locations
	}

	backupsGVR := schema.GroupVersionResource{
		Group:    veleroGroup,
		Version:  veleroCRDVersion,
		Resource: veleroBackupsResource,
	}
	backupList, err := dynClient.Resource(backupsGVR).Namespace("").List(ctx, metav1.ListOptions{})
	if err != nil {
		slog.Debug("velero: backups CRD not available", "cluster", sanitize.LogString(contextName), "error", err)
	} else {
		for _, item := range backupList.Items {
			backups = append(backups, veleroBackup{
				Name:        item.GetName(),
				Namespace:   item.GetNamespace(),
				Phase:       veleroItemPhase(item.Object),
				CompletedAt: veleroItemTimestamp(item.Object, "completionTimestamp"),
				CreatedAt:   veleroItemTimestamp(item.Object, "startTimestamp"),
				Errors:      veleroItemCount(item.Object, "errors"),
				Warnings:    veleroItemCount(item.Object, "warnings"),
				Expiration:  veleroItemTimestamp(item.Object, "expiration"),
				Location:    veleroItemString(item.Object, "storageLocation"),
				Cluster:     contextName,
			})
		}
	}

	bslGVR := schema.GroupVersionResource{
		Group:    veleroGroup,
		Version:  veleroCRDVersion,
		Resource: veleroBSLResource,
	}
	bslList, err := dynClient.Resource(bslGVR).Namespace("").List(ctx, metav1.ListOptions{})
	if err != nil {
		slog.Debug("velero: backupstoragelocations CRD not available", "cluster", sanitize.LogString(contextName), "error", err)
	} else {
		for _, item := range bslList.Items {
			locations = append(locations, veleroBSL{
				Name:       item.GetName(),
				Namespace:  item.GetNamespace(),
				Phase:      veleroItemPhase(item.Object),
				LastSynced: veleroItemTimestamp(item.Object, "lastSyncedTime"),
				Cluster:    contextName,
			})
		}
	}

	return backups, locations
}

// veleroItemPhase extracts the status.phase string from an unstructured
// Velero CR, defaulting to "New" (the phase Velero assigns before its
// controller first processes the CR) when absent.
func veleroItemPhase(obj map[string]any) string {
	statusMap, _ := obj["status"].(map[string]any)
	if statusMap != nil {
		if phase, _ := statusMap["phase"].(string); phase != "" {
			return phase
		}
	}
	return "New"
}

// veleroItemTimestamp reads a status timestamp field, normalizing it to
// RFC3339 so the frontend can sort and render it without parsing
// variants.
func veleroItemTimestamp(obj map[string]any, field string) string {
	statusMap, _ := obj["status"].(map[string]any)
	if statusMap == nil {
		return ""
	}
	raw, _ := statusMap[field].(string)
	if raw == "" {
		return ""
	}
	if ts, err := time.Parse(time.RFC3339, raw); err == nil {
		return ts.UTC().Format(time.RFC3339)
	}
	return raw
}

// veleroItemCount reads a status integer field (errors/warnings counts).
func veleroItemCount(obj map[string]any, field string) int {
	statusMap, _ := obj["status"].(map[string]any)
	if statusMap == nil {
		return 0
	}
	switch v := statusMap[field].(type) {
	case int:
		return v
	case int64:
		return int(v)
	case float64:
		return int(v)
	default:
		return 0
	}
}

// veleroItemString reads a spec string field (storageLocation).
func veleroItemString(obj map[string]any, field string) string {
	specMap, _ := obj["spec"].(map[string]any)
	if specMap == nil {
		return ""
	}
	v, _ := specMap[field].(string)
	return v
}

// veleroAggregateStatus derives the card's overall status from the
// collected backups and backup storage locations.
func veleroAggregateStatus(backups []veleroBackup, locations []veleroBSL) string {
	if len(backups) == 0 && len(locations) == 0 {
		return "NotInstalled"
	}
	// An unavailable BackupStorageLocation is the substrate every backup
	// depends on, so it reads Unhealthy rather than Degraded.
	for _, loc := range locations {
		if loc.Phase == "Unavailable" {
			return "Unhealthy"
		}
	}
	for _, b := range backups {
		if b.Phase == "Failed" {
			return "Unhealthy"
		}
	}
	for _, b := range backups {
		if b.Phase == "PartiallyFailed" || b.Phase == "Deleting" {
			return "Degraded"
		}
	}
	for _, loc := range locations {
		// A BSL that has never synced or is still syncing reads Degraded:
		// backups may be running but the copy destination is not proven.
		if loc.Phase != "Available" {
			return "Degraded"
		}
	}
	return "Healthy"
}
