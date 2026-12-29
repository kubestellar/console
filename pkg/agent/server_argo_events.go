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

// Argo Events-specific constants — no magic numbers (issue console-marketplace#1553).
const (
	// argoEventsGroup is the API group for the Argo Events CRDs.
	argoEventsGroup = "argoproj.io"

	// argoEventsCRDVersion is the served version of the Argo Events CRDs.
	argoEventsCRDVersion = "v1alpha1"

	// argoEventsEventSourcesResource is the plural resource name for the
	// EventSource CRD (event-driven sources: calendars, git, sensors, webhooks).
	argoEventsEventSourcesResource = "eventsources"

	// argoEventsSensorsResource is the plural resource name for the Sensor CRD
	// (dependency trees that trigger actions when events arrive).
	argoEventsSensorsResource = "sensors"

	// argoEventsEventBusResource is the plural resource name for the EventBus
	// CRD (the NATS/JetStream backbone Events and Sensors communicate over).
	argoEventsEventBusResource = "eventbuses"
)

// argoEventsStatusResponse is the JSON response shape for /argo-events-status.
type argoEventsStatusResponse struct {
	Status        string                  `json:"status"`
	EventSources  []argoEventsEventSource `json:"eventSources"`
	Sensors       []argoEventsSensor      `json:"sensors"`
	EventBuses    []argoEventsEventBus    `json:"eventBuses"`
	TriggersCount int                     `json:"triggersCount"`
}

// argoEventsEventSource represents one Argo Events EventSource.
type argoEventsEventSource struct {
	Name      string `json:"name"`
	Namespace string `json:"namespace"`
	Status    string `json:"status"`
	Cluster   string `json:"cluster,omitempty"`
}

// argoEventsSensor represents one Argo Events Sensor with its trigger count.
type argoEventsSensor struct {
	Name      string `json:"name"`
	Namespace string `json:"namespace"`
	Status    string `json:"status"`
	Triggers  int    `json:"triggers"`
	Cluster   string `json:"cluster,omitempty"`
}

// argoEventsEventBus represents one Argo Events EventBus backbone.
type argoEventsEventBus struct {
	Name      string `json:"name"`
	Namespace string `json:"namespace"`
	Status    string `json:"status"`
	Cluster   string `json:"cluster,omitempty"`
}

// handleArgoEventsStatus aggregates Argo Events event sources, sensors,
// triggers, and EventBus backbones across all deduplicated clusters.
// Route: GET /argo-events-status
func (s *Server) handleArgoEventsStatus(w http.ResponseWriter, r *http.Request) {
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
		writeJSON(w, argoEventsStatusResponse{
			Status:       "NotInstalled",
			EventSources: []argoEventsEventSource{},
			Sensors:      []argoEventsSensor{},
			EventBuses:   []argoEventsEventBus{},
		})
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), agentExtendedTimeout)
	defer cancel()

	// Use DeduplicatedClusters to avoid double-counting the same physical
	// cluster reachable via multiple kubeconfig contexts.
	clusters, err := s.k8sClient.DeduplicatedClusters(ctx)
	if err != nil {
		slog.Warn("argo-events: failed to list clusters", "error", err)
		writeJSONError(w, http.StatusServiceUnavailable, "unable to list clusters")
		return
	}

	var mu sync.Mutex
	var wg sync.WaitGroup
	eventSources := make([]argoEventsEventSource, 0)
	sensors := make([]argoEventsSensor, 0)
	eventBuses := make([]argoEventsEventBus, 0)
	triggersCount := 0

	for _, cl := range clusters {
		contextName := cl.Context
		wg.Add(1)
		safego.GoWith("argo-events/"+contextName, func() {
			defer wg.Done()
			clusterSources, clusterSensors, clusterBuses := s.queryArgoEventsCluster(ctx, contextName)
			mu.Lock()
			eventSources = append(eventSources, clusterSources...)
			sensors = append(sensors, clusterSensors...)
			eventBuses = append(eventBuses, clusterBuses...)
			for _, sensor := range clusterSensors {
				triggersCount += sensor.Triggers
			}
			mu.Unlock()
		})
	}
	wg.Wait()

	status := argoEventsAggregateStatus(eventSources, sensors, eventBuses)
	writeJSON(w, argoEventsStatusResponse{
		Status:        status,
		EventSources:  eventSources,
		Sensors:       sensors,
		EventBuses:    eventBuses,
		TriggersCount: triggersCount,
	})
}

// queryArgoEventsCluster queries a single cluster for Argo Events CRDs. A
// cluster without the CRDs installed yields empty lists (Argo Events not
// installed there), not an error — mirroring how the Cilium handler
// tolerates a cluster without Cilium.
func (s *Server) queryArgoEventsCluster(ctx context.Context, contextName string) ([]argoEventsEventSource, []argoEventsSensor, []argoEventsEventBus) {
	eventSources := make([]argoEventsEventSource, 0)
	sensors := make([]argoEventsSensor, 0)
	eventBuses := make([]argoEventsEventBus, 0)

	dynClient, err := s.k8sClient.GetDynamicClient(contextName)
	if err != nil {
		slog.Debug("argo-events: cannot get client", "cluster", sanitize.LogString(contextName), "error", err)
		return eventSources, sensors, eventBuses
	}

	sourcesGVR := schema.GroupVersionResource{
		Group:    argoEventsGroup,
		Version:  argoEventsCRDVersion,
		Resource: argoEventsEventSourcesResource,
	}
	sourceList, err := dynClient.Resource(sourcesGVR).Namespace("").List(ctx, metav1.ListOptions{})
	if err != nil {
		slog.Debug("argo-events: eventsources CRD not available", "cluster", sanitize.LogString(contextName), "error", err)
	} else {
		for _, item := range sourceList.Items {
			eventSources = append(eventSources, argoEventsEventSource{
				Name:      item.GetName(),
				Namespace: item.GetNamespace(),
				Status:    argoEventsItemStatus(item.Object),
				Cluster:   contextName,
			})
		}
	}

	sensorsGVR := schema.GroupVersionResource{
		Group:    argoEventsGroup,
		Version:  argoEventsCRDVersion,
		Resource: argoEventsSensorsResource,
	}
	sensorList, err := dynClient.Resource(sensorsGVR).Namespace("").List(ctx, metav1.ListOptions{})
	if err != nil {
		slog.Debug("argo-events: sensors CRD not available", "cluster", sanitize.LogString(contextName), "error", err)
	} else {
		for _, item := range sensorList.Items {
			sensors = append(sensors, argoEventsSensor{
				Name:      item.GetName(),
				Namespace: item.GetNamespace(),
				Status:    argoEventsItemStatus(item.Object),
				Triggers:  argoEventsSensorTriggerCount(item.Object),
				Cluster:   contextName,
			})
		}
	}

	busGVR := schema.GroupVersionResource{
		Group:    argoEventsGroup,
		Version:  argoEventsCRDVersion,
		Resource: argoEventsEventBusResource,
	}
	busList, err := dynClient.Resource(busGVR).Namespace("").List(ctx, metav1.ListOptions{})
	if err != nil {
		slog.Debug("argo-events: eventbuses CRD not available", "cluster", sanitize.LogString(contextName), "error", err)
	} else {
		for _, item := range busList.Items {
			eventBuses = append(eventBuses, argoEventsEventBus{
				Name:      item.GetName(),
				Namespace: item.GetNamespace(),
				Status:    argoEventsItemStatus(item.Object),
				Cluster:   contextName,
			})
		}
	}

	return eventSources, sensors, eventBuses
}

// argoEventsItemStatus extracts a readable status from an unstructured Argo
// Events CR, preferring the Ready condition's status over the phase field.
func argoEventsItemStatus(obj map[string]any) string {
	statusMap, _ := obj["status"].(map[string]any)
	if statusMap != nil {
		if conditions, ok := statusMap["conditions"].([]any); ok {
			for _, condAny := range conditions {
				cond, _ := condAny.(map[string]any)
				if cond == nil {
					continue
				}
				condType, _ := cond["type"].(string)
				if condType == "Ready" {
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

// argoEventsSensorTriggerCount reads spec.triggers length from a Sensor CR.
func argoEventsSensorTriggerCount(obj map[string]any) int {
	specMap, _ := obj["spec"].(map[string]any)
	if specMap == nil {
		return 0
	}
	triggers, ok := specMap["triggers"].([]any)
	if !ok {
		return 0
	}
	return len(triggers)
}

// argoEventsAggregateStatus derives the card's overall status from the
// collected event sources, sensors, and event buses.
func argoEventsAggregateStatus(eventSources []argoEventsEventSource, sensors []argoEventsSensor, eventBuses []argoEventsEventBus) string {
	if len(eventSources) == 0 && len(sensors) == 0 && len(eventBuses) == 0 {
		return "NotInstalled"
	}
	for _, bus := range eventBuses {
		// A False-Ready EventBus is the backbone everything else depends
		// on, so it reads Unhealthy rather than Degraded.
		if bus.Status == "False" || bus.Status == "Failed" {
			return "Unhealthy"
		}
	}
	for _, source := range eventSources {
		if source.Status == "False" || source.Status == "Failed" {
			return "Degraded"
		}
	}
	for _, sensor := range sensors {
		if sensor.Status == "False" || sensor.Status == "Failed" {
			return "Degraded"
		}
	}
	return "Healthy"
}
