package agent

import (
	"context"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"sync"

	"github.com/kubestellar/console/pkg/safego"
	"github.com/kubestellar/console/pkg/sanitize"
	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
)

// Notary-specific constants — no magic numbers (issue console-marketplace#1323).
const (
	// notaryPodLabel is the label selector matching Notary-related pods
	// (the Notary v2 signer/notation sidecars and the Notary v1 server).
	notaryPodLabel = "app.kubernetes.io/part-of=notary"

	// notaryLegacyPodLabel matches the legacy Notary v1 server label.
	notaryLegacyPodLabel = "app=notary"

	// notaryTUFPartOf matches TUF/the-update-framework components often
	// deployed alongside Notary.
	notaryTUFPartOf = "the-update-framework"
)

// notaryStatusResponse is the JSON response shape for /notary-status.
type notaryStatusResponse struct {
	Status      string      `json:"status"`
	Pods        []notaryPod `json:"pods"`
	SignerCount int         `json:"signerCount"`
}

// notaryPod represents one Notary-related pod.
type notaryPod struct {
	Name      string `json:"name"`
	Namespace string `json:"namespace"`
	Status    string `json:"status"`
	Ready     string `json:"ready"`
	Component string `json:"component,omitempty"`
	Cluster   string `json:"cluster,omitempty"`
}

// handleNotaryStatus aggregates Notary signing/trust-pod status across all
// deduplicated clusters. Signing and trust-policy state for images deployed
// on the clusters comes from the pods running the signer components; the
// trust policy itself is cluster-local configuration surfaced through
// component health.
// Route: GET /notary-status
func (s *Server) handleNotaryStatus(w http.ResponseWriter, r *http.Request) {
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
		writeJSON(w, notaryStatusResponse{
			Status: "NotInstalled",
			Pods:   []notaryPod{},
		})
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), agentExtendedTimeout)
	defer cancel()

	// Use DeduplicatedClusters to avoid double-counting the same physical
	// cluster reachable via multiple kubeconfig contexts.
	clusters, err := s.k8sClient.DeduplicatedClusters(ctx)
	if err != nil {
		slog.Warn("notary: failed to list clusters", "error", err)
		writeJSONError(w, http.StatusServiceUnavailable, "unable to list clusters")
		return
	}

	var mu sync.Mutex
	var wg sync.WaitGroup
	pods := make([]notaryPod, 0)

	for _, cl := range clusters {
		contextName := cl.Context
		wg.Add(1)
		safego.GoWith("notary/"+contextName, func() {
			defer wg.Done()
			clusterPods := s.queryNotaryCluster(ctx, contextName)
			mu.Lock()
			pods = append(pods, clusterPods...)
			mu.Unlock()
		})
	}
	wg.Wait()

	writeJSON(w, notaryStatusResponse{
		Status:      notaryAggregateStatus(pods),
		Pods:        pods,
		SignerCount: notarySignerCount(pods),
	})
}

// queryNotaryCluster lists Notary-related pods on one cluster. A cluster
// without Notary components yields an empty list, not an error.
func (s *Server) queryNotaryCluster(ctx context.Context, contextName string) []notaryPod {
	podsOut := make([]notaryPod, 0)

	client, err := s.k8sClient.GetClient(contextName)
	if err != nil {
		slog.Debug("notary: cannot get client", "cluster", sanitize.LogString(contextName), "error", err)
		return podsOut
	}

	list, err := client.CoreV1().Pods("").List(ctx, metav1.ListOptions{
		LabelSelector: notaryPodLabel,
	})
	if err != nil {
		slog.Debug("notary: pod query failed", "cluster", sanitize.LogString(contextName), "error", err)
		list = &corev1.PodList{}
	}

	legacyList, legacyErr := client.CoreV1().Pods("").List(ctx, metav1.ListOptions{
		LabelSelector: notaryLegacyPodLabel,
	})
	if legacyErr != nil {
		slog.Debug("notary: legacy pod query failed", "cluster", sanitize.LogString(contextName), "error", legacyErr)
		legacyList = &corev1.PodList{}
	}

	seen := make(map[string]bool)
	appendNotaryPods := func(items []corev1.Pod) {
		for i := range items {
			pod := &items[i]
			if seen[pod.Namespace+"/"+pod.Name] {
				continue
			}
			seen[pod.Namespace+"/"+pod.Name] = true
			podsOut = append(podsOut, notaryPod{
				Name:      pod.Name,
				Namespace: pod.Namespace,
				Status:    string(pod.Status.Phase),
				Ready:     notaryReadySummary(pod),
				Component: notaryComponent(pod),
				Cluster:   contextName,
			})
		}
	}
	appendNotaryPods(list.Items)
	appendNotaryPods(legacyList.Items)

	return podsOut
}

// notaryReadySummary renders the container-ready summary "n/m" for display.
// A nil pod (defensive: the caller ranges over client-go lists) reads as 0/0.
func notaryReadySummary(pod *corev1.Pod) string {
	if pod == nil {
		return "0/0"
	}
	statuses := pod.Status.ContainerStatuses
	if statuses == nil {
		return "0/0"
	}
	ready := 0
	for i := range statuses {
		if statuses[i].Ready {
			ready++
		}
	}
	return strconv.Itoa(ready) + "/" + strconv.Itoa(len(statuses))
}

// notaryComponent extracts the app.kubernetes.io/component label.
func notaryComponent(pod *corev1.Pod) string {
	if pod == nil {
		return ""
	}
	if pod.Labels == nil {
		return ""
	}
	if component := pod.Labels["app.kubernetes.io/component"]; component != "" {
		return component
	}
	if part := pod.Labels["app.kubernetes.io/part-of"]; part != "" && strings.Contains(part, notaryTUFPartOf) {
		return notaryTUFPartOf
	}
	return ""
}

// notarySignerCount counts pods that run a signer component.
func notarySignerCount(pods []notaryPod) int {
	count := 0
	for _, pod := range pods {
		if strings.Contains(strings.ToLower(pod.Component), "signer") || strings.Contains(strings.ToLower(pod.Name), "signer") {
			count++
		}
	}
	return count
}

// notaryAggregateStatus derives the card's overall status from the pods.
func notaryAggregateStatus(pods []notaryPod) string {
	if len(pods) == 0 {
		return "NotInstalled"
	}
	for _, pod := range pods {
		if pod.Status == "Failed" {
			return "Unhealthy"
		}
	}
	for _, pod := range pods {
		if pod.Status != "Running" {
			return "Degraded"
		}
	}
	return "Healthy"
}
