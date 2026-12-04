#!/bin/bash
# scripts/__tests__/dashboard-alert-coverage-drift.test.sh
#
# Drift tests pinning dashboard/alert coverage of every console_* self-metric
# the backend registers on the default Prometheus registry.
#
# Why: metrics PRs repeatedly shipped families with no dashboard panel and no
# alert rule, and nothing failed. #24210 (Stellar provider calls), #24249
# (agent provider calls), #24276 (auth rate-limit/revocation), #23990
# (auto-update poller, kc-agent, out of scope here), #24040 (Stellar
# observer), and the kagent/kagenti/mcp/watcher families each landed metrics
# that stayed invisible to operators until #25238 fixed the lint's allow-list
# and #25239 added the first six panels back. The allow-list fix removed the
# barrier but added no obligation: after #25239, 18 registered metric names
# still had no panel and no alert. These tests close that loop by failing the
# PR that registers a metric the dashboard and PrometheusRule never mention,
# and the PR that drops a reference to a metric that is still registered.
#
# The coverage rule is "referenced by name, exact token, somewhere in the
# dashboard JSON or the PrometheusRule template". A family counts as covered
# when its base name appears (histogram _bucket/_sum/_count suffixes are the
# same family). This deliberately does NOT require one panel per metric: a
# combined panel covering two series satisfies the rule, because the failure
# mode these tests guard is invisibility, not layout.
#
# The exempt list below names metrics deliberately left uncovered, each with
# the reason a panel or alert would be wrong or premature. Keep it short; an
# entry without a verifiable reason is how this suite rots.
#
# Usage:
#   bash scripts/__tests__/dashboard-alert-coverage-drift.test.sh
#
# Requirements: bash 4+, grep, python3 with jq-free JSON parsing (uses
# python3's json module). No network, no test framework — same minimal
# built-in harness as the neighboring *.test.sh suites.

set -uo pipefail

TESTS_RUN=0
TESTS_PASSED=0
TESTS_FAILED=0
FAILURES=""

pass() {
  TESTS_RUN=$((TESTS_RUN + 1))
  TESTS_PASSED=$((TESTS_PASSED + 1))
  echo "  ✓ $1"
}

fail() {
  TESTS_RUN=$((TESTS_RUN + 1))
  TESTS_FAILED=$((TESTS_FAILED + 1))
  FAILURES="${FAILURES}\n  ✗ $1: $2"
  echo "  ✗ $1"
  echo "    → $2"
}

summary() {
  echo ""
  echo "──────────────────────────────────────────"
  echo "  ${TESTS_PASSED} passed, ${TESTS_FAILED} failed (${TESTS_RUN} total)"
  if [ "$TESTS_FAILED" -gt 0 ]; then
    echo ""
    echo "  Failed tests:"
    echo -e "$FAILURES"
  fi
  echo "──────────────────────────────────────────"
  [ "$TESTS_FAILED" -eq 0 ]
}

SCRIPT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
DASHBOARD="${REPO_ROOT}/deploy/grafana/console-self-metrics-dashboard.json"
RULES="${REPO_ROOT}/deploy/helm/kubestellar-console/templates/prometheusrule.yaml"
LINT="${REPO_ROOT}/scripts/lint-dashboards.sh"

# The same fixed registering-file set the lint's allow-list derives from
# (scripts/lint-dashboards.sh METRICS_GO_FILES). Derived here independently so
# a file dropped from the lint's list is caught by these tests too, not
# silently inherited.
METRICS_GO_FILES=(
  "pkg/api/metrics/metrics.go"
  "pkg/api/middleware/metrics.go"
  "pkg/agent/providers/metrics.go"
  "pkg/kagent/metrics.go"
  "pkg/kagentiprovider/metrics.go"
  "pkg/mcp/metrics.go"
  "pkg/stellar/providers/metrics.go"
  "pkg/watcher/metrics.go"
)

# Deliberately uncovered metrics, with the reason each entry exists. An entry
# is "name|reason" so the suite can fail entries that carry no reason text.
EXEMPT=(
  # (empty: every registered metric is currently covered)
)

echo ""
echo "dashboard/alert coverage of registered console_* self-metrics"
echo ""

# ── Case 1: every registering file exists ──
for f in "${METRICS_GO_FILES[@]}"; do
  if [ -f "${REPO_ROOT}/${f}" ]; then
    pass "registering file exists: ${f}"
  else
    fail "registering file exists: ${f}" \
      "file moved or renamed; update both this test and METRICS_GO_FILES in scripts/lint-dashboards.sh"
  fi
done

# ── Case 2: registered metrics are collected ──
REGISTERED="$(grep -hoP 'Name:\s*"\Kconsole_[a-zA-Z0-9_]+' \
  "${METRICS_GO_FILES[@]/#/${REPO_ROOT}/}" | sort -u)"
if [ -n "$REGISTERED" ] && grep -qx "console_http_requests_total" <<<"$REGISTERED"; then
  pass "registered metric set is non-empty and includes the HTTP family"
else
  fail "registered metric set" "derivation produced nothing or lost console_http_requests_total"
fi

# The kc-agent process metrics must not be in scope: they register on a
# separate binary's registry, not the /metrics endpoint this dashboard serves.
if grep -qx "kc_agent_update_check_cycles_total" <<<"$REGISTERED"; then
  fail "kc-agent metrics stay out of scope" "kc_* leaked into the registered set; the registering-file list is wrong"
else
  pass "kc-agent process metrics stay out of scope"
fi

# ── Case 3: every registered metric is referenced by the dashboard or rules ──
DASHBOARD_TEXT="$(python3 -c "
import json,sys
d=json.load(open('${DASHBOARD}'))
exprs=[t['expr'] for p in d.get('panels',[]) for t in p.get('targets',[])]
print('\n'.join(exprs))
" 2>/dev/null)"
if [ -n "$DASHBOARD_TEXT" ]; then
  pass "dashboard panel exprs extracted"
else
  fail "dashboard panel exprs extracted" "could not read panels/targets from ${DASHBOARD}"
fi
COVERED_TEXT="${DASHBOARD_TEXT}
$(cat "${RULES}")"

UNCOVERED=""
while IFS= read -r m; do
  [ -z "$m" ] && continue
  exempt=""
  for e in "${EXEMPT[@]}"; do
    [ "${e%%|*}" = "$m" ] && exempt="$e"
  done
  if [ -n "$exempt" ]; then
    reason="${exempt#*|}"
    if [ -n "$reason" ] && [ "$reason" != "$exempt" ]; then
      pass "exempt entry carries a reason: ${m}"
    else
      fail "exempt entry carries a reason: ${m}" "entry has no reason text; an exemption without a verifiable reason rots the suite"
    fi
    continue
  fi
  if ! grep -q "$m" <<<"$COVERED_TEXT"; then
    UNCOVERED="${UNCOVERED} ${m}"
  fi
done <<<"$REGISTERED"

if [ -n "$UNCOVERED" ]; then
  fail "every registered metric has a dashboard panel or alert rule" \
    "invisible metrics (registered but never referenced):${UNCOVERED}
       add a panel to deploy/grafana/console-self-metrics-dashboard.json, an alert to
       deploy/helm/kubestellar-console/templates/prometheusrule.yaml, or a reasoned
       EXEMPT entry in this test"
else
  pass "every registered metric has a dashboard panel or alert rule ($(wc -l <<<"$REGISTERED") names)"
fi

# ── Case 4: nothing references an unregistered metric ──
# This half is owned by scripts/lint-dashboards.sh in CI (jq/yq/helm/promtool
# required); here it is a cheap grep echo of the same rule so a local run
# catches both directions. Histogram suffixes expand the registered set.
ALLOW="$(LINT_DASHBOARDS_DERIVE_ONLY=1 bash "$LINT" 2>/dev/null)"
STALE=""
while IFS= read -r m; do
  [ -z "$m" ] && continue
  if ! grep -qx "$m" <<<"$ALLOW" \
     && ! grep -qx "${m%_bucket}" <<<"$ALLOW" \
     && ! grep -qx "${m%_sum}" <<<"$ALLOW" \
     && ! grep -qx "${m%_count}" <<<"$ALLOW"; then
    STALE="${STALE} ${m}"
  fi
done < <(grep -oP 'console_[a-zA-Z0-9_]+' <<<"$COVERED_TEXT" | sort -u)
if [ -n "$STALE" ]; then
  fail "no dashboard/alert reference is stale" \
    "referenced but unregistered:${STALE}
       the metric was renamed or removed; update the dashboard/alert or restore the registration"
else
  pass "no dashboard/alert reference is stale"
fi

# ── Case 5: the stall alerts this suite anchors exist in the rendered shape ──
# The three stall/down alerts cover the four background loops with no other
# signal (scheduler already had one; watcher, observer, and the watchdog
# reverse-proxy backend-health gauge did not). Pin their metric + knob names
# so a rename cannot silently drop the alert's subject.
for pair in \
  "ConsoleWatcherBackendDown|console_watcher_backend_healthy|watcherBackendDownFor" \
  "ConsoleStellarWatcherStalled|console_stellar_watcher_poll_cycles_total|watcherStallFor" \
  "ConsoleStellarObserverStalled|console_stellar_observer_cycles_total|observerStallFor" \
  "ConsoleSelfUpgradeFailing|console_self_upgrade_trigger_total|selfUpgradeFailureFor"; do
  alert="${pair%%|*}"; rest="${pair#*|}"
  metric="${rest%%|*}"; knob="${rest#*|}"
  if grep -q "alert: ${alert}" "${RULES}" && grep -q "$metric" "${RULES}" && grep -q "$knob" "${RULES}"; then
    pass "alert ${alert} pins metric ${metric} and knob ${knob}"
  else
    fail "alert ${alert} present" "the alert, its metric (${metric}) or its values knob (${knob}) is missing from ${RULES}"
  fi
done

# Every alert's for/severity knobs must exist in values.yaml, or helm template
# fails at install time rather than lint time.
while IFS= read -r knob; do
  [ -z "$knob" ] && continue
  if grep -q "^\s*${knob}:" "${REPO_ROOT}/deploy/helm/kubestellar-console/values.yaml"; then
    pass "values.yaml defines knob ${knob}"
  else
    fail "values.yaml defines knob ${knob}" \
      "prometheusrule.yaml references .Values.metrics.prometheusRule.${knob} but values.yaml does not define it"
  fi
done < <(grep -oP '\.Values\.metrics\.prometheusRule\.\K[A-Za-z0-9]+(?:For|Severity|Threshold|Seconds)' "${RULES}" | sort -u)

summary
