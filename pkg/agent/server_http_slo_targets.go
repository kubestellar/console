package agent

import (
	"net/http"
)

// sloTarget is one SLO definition served by /slo-targets, mirroring the
// SLOConfigItem shape the slo_compliance card's fetcher pins
// (name/metric/threshold/unit/window/query — the query is the PromQL the
// card then evaluates through /prometheus/query).
type sloTarget struct {
	Name      string  `json:"name"`
	Metric    string  `json:"metric"`
	Threshold float64 `json:"threshold"`
	Unit      string  `json:"unit"`
	Window    string  `json:"window"`
	Query     string  `json:"query"`
}

// sloTargetsResponse is the JSON response shape for /slo-targets:
// {"targets": [...]}.
type sloTargetsResponse struct {
	Targets []sloTarget `json:"targets"`
}

// defaultSLOTargets is the static default target set, mirroring the five
// SLOs docs/SLO.md defines for the console's own operational endpoints.
// No backend ever served this path (#25816: git log --all -S "/slo-targets"
// finds only the frontend fetcher), so the card could never show live data;
// this default set makes the endpoint answer with the documented targets
// while an operator's own Prometheus provides the compliance values. A
// user-editable config file (issue #25816's option b) can extend this later
// without changing the response shape.
var defaultSLOTargets = []sloTarget{
	{
		Name:      "API Liveness",
		Metric:    "console_api_liveness_ratio",
		Threshold: 99.5,
		Unit:      "%",
		Window:    "30d",
		Query:     "avg_over_time((probe_success{job=\"console-health\"} == bool 1)[30d:5m]) * 100",
	},
	{
		Name:      "Cluster Connectivity Health",
		Metric:    "console_cluster_connectivity_ratio",
		Threshold: 99,
		Unit:      "%",
		Window:    "30d",
		Query:     "avg_over_time((console_cluster_health{status=\"ok\"} == bool 1)[30d:5m]) * 100",
	},
	{
		Name:      "Self-Upgrade Canary Success",
		Metric:    "console_upgrade_canary_success_ratio",
		Threshold: 100,
		Unit:      "%",
		Window:    "30d",
		Query:     "avg_over_time((console_upgrade_canary_success == bool 1)[30d:1h]) * 100",
	},
	{
		Name:      "Auth Login Contract",
		Metric:    "console_auth_login_success_ratio",
		Threshold: 100,
		Unit:      "%",
		Window:    "30d",
		Query:     "avg_over_time((console_auth_login_success == bool 1)[30d:1h]) * 100",
	},
	{
		Name:      "Main Branch CI Recovery",
		Metric:    "console_ci_recovery_hours",
		Threshold: 4,
		Unit:      "h",
		Window:    "30d",
		Query:     "avg_over_time(console_ci_recovery_hours[30d])",
	},
}

// handleSLOTargetsHTTP serves the SLO target configuration set. It answers
// the frontend contract the slo_compliance card expects: a JSON body with a
// targets array the card then evaluates per-target through
// /prometheus/query (issue #25816 — the fetcher was migrated to
// ${LOCAL_AGENT_HTTP_URL}/slo-targets and no route ever existed).
func (s *Server) handleSLOTargetsHTTP(w http.ResponseWriter, r *http.Request) {
	s.setCORSHeaders(w, r)
	w.Header().Set("Content-Type", "application/json")

	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}

	if !s.validateToken(r) {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}

	writeJSON(w, sloTargetsResponse{Targets: defaultSLOTargets})
}
