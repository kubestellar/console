#!/bin/bash
# scripts/__tests__/lint-dashboards.test.sh
#
# Regression tests for the allow-list derivation in scripts/lint-dashboards.sh.
#
# The lint derives the set of metric names a dashboard panel or PrometheusRule
# alert may reference from the Go files that register console_* self-metrics
# on the default Prometheus registry. Until issue #25238, that derivation read
# pkg/api/metrics/metrics.go ONLY, even though seven other files register
# metrics on the same registry — so a dashboard panel for the auth
# rate-limit family (pkg/api/middleware/metrics.go, #24276), the agent
# provider family (pkg/agent/providers/metrics.go, #24249), or the Stellar
# provider family (pkg/stellar/providers/metrics.go, #24210) failed the lint
# with "references unbounded/unknown metric" even though the metrics were
# registered and served. These tests pin the multi-file derivation so it
# cannot silently regress to a single file.
#
# Runs the script in LINT_DASHBOARDS_DERIVE_ONLY mode (exits after printing
# the derived allow-list, one name per line), so no jq/yq/helm/promtool is
# needed here — the full lint still runs in dashboard-lint.yml with those
# tools installed.

set -euo pipefail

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

SCRIPT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SUT="${SCRIPT_DIR}/lint-dashboards.sh"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

echo ""
echo "lint-dashboards.sh allow-list derivation"
echo ""

derive() {
  # Prints the derived allow-list for a repo root, one metric per line.
  # The script pins its repo root via LINT_DASHBOARDS_REPO_ROOT (an override
  # added for this test; CI never sets it, so there the root is the checkout
  # the script lives in).
  local root="$1"
  LINT_DASHBOARDS_REPO_ROOT="$root" LINT_DASHBOARDS_DERIVE_ONLY=1 \
    bash "$SUT" 2>/dev/null
}

# ── Case 1: the real repo's derivation includes every registering file ──
ALLOWLIST="$(derive "$REPO_ROOT")"
if [ -n "$ALLOWLIST" ]; then
  pass "derivation produces a non-empty allow-list for the real repo"
else
  fail "non-empty derivation" "derive-only mode printed nothing"
fi

# The three families the single-file derivation barred (issue #25238): each
# must now be present, or the fix has regressed.
for m in \
  console_auth_rate_limit_failures_total \
  console_auth_rate_limit_tracked_keys \
  console_auth_rate_limit_purged_total \
  console_auth_token_revocations_total \
  console_auth_revoked_tokens_cache_size \
  console_auth_revoked_tokens_evicted_total \
  console_agent_provider_calls_total \
  console_agent_provider_call_duration_seconds \
  console_stellar_provider_calls_total \
  console_stellar_provider_call_duration_seconds \
  console_kagent_calls_total \
  console_kagenti_calls_total \
  console_mcp_tool_calls_total \
  console_watcher_backend_healthy; do
  if grep -qx "$m" <<<"$ALLOWLIST"; then
    pass "allow-list includes ${m}"
  else
    fail "allow-list includes ${m}" "not in the derived list; the derivation may have regressed to fewer files"
  fi
done

# The kc-agent process metrics must NOT be in the console dashboard's
# allow-list: they are registered by the separate kc-agent binary
# (pkg/agent/updater, pkg/agent/workers/*) and never appear on the console
# server's /metrics endpoint.
for m in kc_agent_update_check_cycles_total kc_device_tracker_scan_cycles_total kc_predictions_total; do
  if grep -qx "$m" <<<"$ALLOWLIST"; then
    fail "kc-agent metrics stay excluded (${m})" "kc_* metric leaked into the console allow-list; it is not served on the console /metrics endpoint"
  else
    pass "kc-agent metric ${m} stays excluded"
  fi
done

# ── Case 2: a synthetic repo with metrics split across files ──
# Reproduces the original bug's shape: one metric in the "main" file the
# old derivation read, two more in files it did not.
for d in pkg/api/metrics pkg/api/middleware pkg/agent/providers \
         pkg/kagent pkg/kagentiprovider pkg/mcp \
         pkg/stellar/providers pkg/watcher; do
  mkdir -p "$WORK/synth/$d"
  # Files the derivation reads but this case does not care about still need
  # to exist (a missing listed source is the Case 3 error path).
  echo "package p" > "$WORK/synth/$d/metrics.go"
done
cat > "$WORK/synth/pkg/api/metrics/metrics.go" <<'GO'
package metrics

var x = prometheus.NewCounterVec(prometheus.CounterOpts{
    Name: "console_http_requests_total",
}, []string{"route"})
GO
cat > "$WORK/synth/pkg/api/middleware/metrics.go" <<'GO'
package middleware

var y = prometheus.NewCounterVec(prometheus.CounterOpts{
    Name: "console_auth_rate_limit_failures_total",
}, []string{"tier"})
GO
cat > "$WORK/synth/pkg/stellar/providers/metrics.go" <<'GO'
package providers

var z = prometheus.NewCounterVec(prometheus.CounterOpts{
    Name: "console_stellar_provider_calls_total",
}, []string{"operation"})
GO
# The chart and dashboard glob the script references must exist for the
# derivation phase to reach completion; empty dir + empty dashboard file
# suffice because derive-only mode exits before any jq/helm use.
mkdir -p "$WORK/synth/deploy/grafana" "$WORK/synth/deploy/helm/kubestellar-console"
echo '{"title":"synth","panels":[]}' > "$WORK/synth/deploy/grafana/d.json"

SYNTH="$(derive "$WORK/synth")"
for m in console_http_requests_total console_auth_rate_limit_failures_total console_stellar_provider_calls_total; do
  if grep -qx "$m" <<<"$SYNTH"; then
    pass "synthetic repo: ${m} derived from its registering file"
  else
    fail "synthetic repo derives ${m}" "missing from derivation; output:\n$SYNTH"
  fi
done

# ── Case 3: a moved/renamed allow-list source is an error, not a silent pass ──
# The derivation must not silently skip a listed file that no longer exists:
# that is exactly how the dashboard would drift to reference metrics nothing
# registers anymore.
rm "$WORK/synth/pkg/stellar/providers/metrics.go"
set +e
MISSING_OUT="$(LINT_DASHBOARDS_REPO_ROOT="$WORK/synth" LINT_DASHBOARDS_DERIVE_ONLY=1 bash "$SUT" 2>&1)"
MISSING_EXIT=$?
set -e
if [ "$MISSING_EXIT" -ne 0 ] \
   && grep -q "pkg/stellar/providers/metrics.go" <<<"$MISSING_OUT" \
   && grep -q "::error::" <<<"$MISSING_OUT"; then
  pass "a missing allow-list source fails the lint with a ::error naming the file"
else
  fail "missing allow-list source" "exit=$MISSING_EXIT output:\n$MISSING_OUT"
fi

# ── Case 4: an empty derivation refuses to lint ──
for d in pkg/api/metrics pkg/api/middleware pkg/agent/providers \
         pkg/kagent pkg/kagentiprovider pkg/mcp \
         pkg/stellar/providers pkg/watcher; do
  mkdir -p "$WORK/empty/$d"
  echo "package p" > "$WORK/empty/$d/metrics.go"
done
mkdir -p "$WORK/empty/deploy/grafana" "$WORK/empty/deploy/helm/kubestellar-console"
echo '{"title":"empty","panels":[]}' > "$WORK/empty/deploy/grafana/d.json"
set +e
EMPTY_OUT="$(LINT_DASHBOARDS_REPO_ROOT="$WORK/empty" LINT_DASHBOARDS_DERIVE_ONLY=1 bash "$SUT" 2>&1)"
EMPTY_EXIT=$?
set -e
if [ "$EMPTY_EXIT" -ne 0 ] && grep -q "refusing to lint against an empty allow-list" <<<"$EMPTY_OUT"; then
  pass "an empty derivation refuses to lint"
else
  fail "empty derivation" "exit=$EMPTY_EXIT output:\n$EMPTY_OUT"
fi

echo ""
echo "──────────────────────────────────────────"
echo "  ${TESTS_PASSED} passed, ${TESTS_FAILED} failed (${TESTS_RUN} total)"
echo "──────────────────────────────────────────"
[ "$TESTS_FAILED" -eq 0 ]
