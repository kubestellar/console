# Grafana dashboards (recommendation-only)

These dashboard JSON files are **not** wired into any deployment, Helm chart,
or CI step. No observability backend is confirmed for this deployment, so
telemetry auditing here is limited to producing importable artifacts rather
than provisioning a data source or exporter.

To use one:

1. Confirm your cluster already runs a Prometheus that scrapes this
   console's `/metrics` endpoint (see `pkg/api/metrics` and
   `deploy/helm/kubestellar-console/templates/servicemonitor.yaml`).
2. In Grafana, import the JSON file and point the `datasource` template
   variable at that Prometheus instance.

The `/metrics` endpoint serves metrics registered from several Go files, not
just `pkg/api/metrics/metrics.go`: `pkg/api/middleware/metrics.go` (auth
rate-limit and token-revocation), `pkg/agent/providers/metrics.go` (AI agent
provider calls), `pkg/kagent/metrics.go` and `pkg/kagentiprovider/metrics.go`
(kagent / kagenti calls), `pkg/mcp/metrics.go` (MCP client and tool calls),
`pkg/stellar/providers/metrics.go` (Stellar LLM provider calls), and
`pkg/watcher/metrics.go` (served on `/watchdog/metrics`, which the
ServiceMonitor also scrapes). `scripts/lint-dashboards.sh` derives its
allow-list from that same set of files, so a dashboard or alert rule may
reference any metric they register (issue #25238). The `kc_*` metrics of the
separate kc-agent process (`pkg/agent/updater`, `pkg/agent/workers/*`) are
not on this endpoint and stay out of scope here.

| File | Covers |
| --- | --- |
| `console-self-metrics-dashboard.json` | `console_http_requests_total`, `console_http_request_duration_seconds`, `console_k8s_client_requests_total`, `console_k8s_client_request_duration_seconds` bounded self-metrics (HTTP request rate, error ratio, latency percentiles, top routes, plus outbound Kubernetes API call rate and p95 latency per cluster); the background-loop metrics `console_stellar_*`, `console_gpu_util_*`, `console_notification_*` (Stellar sweep/digest/scheduler cycle rates and action outcomes/latency, GPU utilization worker cycle rate and DCGM/alert errors, and notification delivery rate/latency by channel); the auth and AI-provider metrics `console_auth_*`, `console_agent_provider_*`, `console_stellar_provider_*` (login brute-force failure tiers and tracked-key/revocation-cache pressure, agent provider call rate by provider and outcome with p95 latency, and Stellar LLM provider call rate/latency by operation); and the remaining registering-file families `console_kagent_*`, `console_kagenti_*`, `console_mcp_*`, `console_watcher_*`, `console_self_upgrade_trigger_total` (kagent controller and kagenti direct-agent call rate/latency by operation, MCP bridge client availability and tool-call rate by client and outcome, watchdog reverse-proxy backend health with fallback pages served and proxy errors by reason, Stellar watcher-poll and observer cycle rates/errors/latency with auto-watch and nudge creation rates, self-upgrade trigger attempts by outcome, and CSP violation reports received at /api/csp-report by outcome). It also carries the SQLite store layer families `console_store_sql_*`, `console_store_pool_*`, `console_store_migration_*`, and `console_store_kb_gap_sweep_*` (statement duration by operation and errors classified from the SQLite result code, connection-pool gauges and wait counters, boot-migration applied/failed counters and duration, and the 24h KB query-gap retention sweep; issue #26729). Pairs with the alert rules in `deploy/helm/kubestellar-console/templates/prometheusrule.yaml` (opt-in via `metrics.prometheusRule.enabled`). |
