#!/bin/bash
# scripts/__tests__/backend-health-runbook-drift.test.sh
#
# Drift tests pining docs/runbooks/backend-health-degraded.md (and its
# docs/README.md index row) to the live tree it tells an on-call to run
# commands against: the deploy manifests' pod labels and container names,
# classifyError's ErrorType vocabulary, the cluster-detail UI surface, the
# current watchdog stage string, and /healthz's drain contract.
#
# Why: the runbook landed with #23064 (2026-09-02) and was never touched
# again. Issue #26714 (operations pass, 2026-12-30) found four steps a
# responder would run mid-incident that failed or misled: a pod selector
# no install path sets (`app=kubestellar-console`), a container name
# that exists on no path (`-c console`), a UI panel that never renders
# ErrorType (the Provider Health card), a quoted screen string that no
# longer exists ("Compiling Backend..."), and an ErrorType list that
# dropped `certificate` and `not_found`. These tests fail on the PR that
# changes the tree without the runbook, instead of shipping stale
# operator guidance.
#
# These tests verify:
#   1. The runbook's kubectl commands use a selector the chart actually
#      sets (app.kubernetes.io/name=kubestellar-console), not the dead
#      `app=kubestellar-console` form, and name the -n namespace.
#   2. The runbook's logs command names the container both install
#      paths create (kubestellar-console), not `-c console`.
#   3. The runbook does not point at the Provider Health card for
#      per-cluster ErrorType (the card never renders errorType); the
#      cluster detail modal is the surface that does.
#   4. The runbook's ErrorType list matches classifyError's full
#      vocabulary (auth, config, timeout, network, certificate,
#      not_found, unknown).
#   5. The runbook quotes the current stage string ("Compiling
#      backend…") and never teaches the retired "Compiling Backend..."
#      spelling as the live screen text.
#   6. The runbook's /healthz line states the 503-while-draining
#      contract (post-#23086), not just "process shutdown state".
#   7. The kubectl selector and container name the runbook teaches
#      still exist in the manifests (the drift direction that matters:
#      a chart relabel or container rename must update the runbook).
#   8. The docs/README.md index row still describes this runbook's
#      surface (the /health degraded triage).
#
# Usage:
#   bash scripts/__tests__/backend-health-runbook-drift.test.sh
#
# Requirements: bash 4+ (grep). No network, no test framework - same
# minimal built-in harness as the neighboring *.test.sh suites.

set -uo pipefail

# ============================================================================
# Test harness (same shape as console-live-promote-runbook-drift.test.sh)
# ============================================================================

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

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
RUNBOOK="${REPO_ROOT}/docs/runbooks/backend-health-degraded.md"
HELM_HELPERS="${REPO_ROOT}/deploy/helm/kubestellar-console/templates/_helpers.tpl"
HELM_DEPLOYMENT="${REPO_ROOT}/deploy/helm/kubestellar-console/templates/deployment.yaml"
KUSTOMIZE_DEPLOYMENT="${REPO_ROOT}/deploy/kustomize/base/deployment.yaml"
KUSTOMIZE_KUSTOMIZATION="${REPO_ROOT}/deploy/kustomize/base/kustomization.yaml"
CLIENT_HEALTH="${REPO_ROOT}/pkg/k8s/client_health.go"
ROUTES_HEALTH="${REPO_ROOT}/pkg/api/routes_health.go"
LOCALES_EN="${REPO_ROOT}/web/src/locales/en/common.json"
PROVIDER_HEALTH_CARD="${REPO_ROOT}/web/src/components/cards/ProviderHealth.tsx"
CLUSTER_STATUS_DETAILS="${REPO_ROOT}/web/src/components/clusters/ClusterStatusDetails.tsx"
DOCS_INDEX="${REPO_ROOT}/docs/README.md"

for f in "$RUNBOOK" "$HELM_HELPERS" "$HELM_DEPLOYMENT" "$KUSTOMIZE_DEPLOYMENT" \
         "$KUSTOMIZE_KUSTOMIZATION" "$CLIENT_HEALTH" "$ROUTES_HEALTH" \
         "$LOCALES_EN" "$PROVIDER_HEALTH_CARD" "$CLUSTER_STATUS_DETAILS" \
         "$DOCS_INDEX"; do
  if [ ! -f "$f" ]; then
    echo "backend-health-runbook-drift: missing file under test: $f" >&2
    exit 1
  fi
done

# ============================================================================
# Tests
# ============================================================================

# --- 1. kubectl selector: working form, not the dead app= label -------------
# The kubectl COMMAND must carry the working selector; an explanatory
# mention of the dead form ("a bare `app=...` matches no pod") is fine.
# Test the command form itself: the selector used in a get pods command.

if ! grep -q -- "app\.kubernetes\.io/name=kubestellar-console" "$RUNBOOK"; then
  fail "runbook pod selector uses a label the manifests set" \
    "the runbook names no app.kubernetes.io/name=kubestellar-console selector at all - restore the working kubectl command"
elif grep -q -- "\-l app=kubestellar-console" "$RUNBOOK"; then
  fail "runbook pod selector uses a label the manifests set" \
    "a kubectl command still uses the dead \`-l app=kubestellar-console\` selector - no install path sets that label (helm selectorLabels and the kustomize commonLabels both use app.kubernetes.io/name)"
else
  pass "runbook pod selector uses a label the manifests set"
fi

if grep -q -- "kubectl -n kubestellar-console get pods" "$RUNBOOK"; then
  pass "runbook kubectl get pods names the -n namespace"
else
  fail "runbook kubectl get pods names the -n namespace" \
    "both install paths create the kubestellar-console namespace; a bare kubectl get pods reads the operator's default namespace"
fi

# --- 2. logs command: the container name both paths create -----------------

if grep -q -- "-c console\b" "$RUNBOOK" 2>/dev/null || grep -q -- "c console " "$RUNBOOK"; then
  fail "runbook logs command names the real container" \
    "\`-c console\` names a container no install path creates - the container is kubestellar-console on both paths"
elif grep -q -- "-c kubestellar-console" "$RUNBOOK"; then
  pass "runbook logs command names the real container"
else
  fail "runbook logs command names the real container" \
    "the runbook's kubectl logs command names no container - name kubestellar-console explicitly, pod-init containers share the pod"
fi

# --- 3. Provider Health card is not the ErrorType surface -------------------

# The retired recommendation named the Providers panel; grep its exact
# backticked form so an explanatory mention of the card elsewhere is fine.
if grep -q 'the `Providers` panel' "$RUNBOOK"; then
  fail "runbook does not recommend the Provider Health card for ErrorType" \
    "the Provider Health card (web/src/components/cards/ProviderHealth.tsx) never renders errorType - the cluster detail modal (ClusterStatusDetails.tsx) is the surface that does"
else
  pass "runbook does not recommend the Provider Health card for ErrorType"
fi

if grep -q "ClusterStatusDetails" "$RUNBOOK"; then
  pass "runbook names the cluster detail modal as the ErrorType surface"
else
  fail "runbook names the cluster detail modal as the ErrorType surface" \
    "name web/src/components/clusters/ClusterStatusDetails.tsx so a future rename of that surface is caught here"
fi

if grep -q "errorType" "$CLUSTER_STATUS_DETAILS"; then
  pass "ClusterStatusDetails still renders errorType (surface pin)"
else
  fail "ClusterStatusDetails still renders errorType (surface pin)" \
    "web/src/components/clusters/ClusterStatusDetails.tsx no longer references errorType - if the per-cluster detail surface moved, update the runbook's pointer in the same change"
fi

if ! grep -q "errorType" "$PROVIDER_HEALTH_CARD"; then
  pass "Provider Health card still never renders errorType (negative pin)"
else
  fail "Provider Health card still never renders errorType (negative pin)" \
    "ProviderHealth.tsx now references errorType - if the card became a per-cluster ErrorType surface, the runbook's do-not-use note is stale; update both together"
fi

# --- 4. ErrorType vocabulary matches classifyError ---------------------------

vocabulary_missing=""
for word in auth config timeout network certificate not_found unknown; do
  if ! grep -q "$word" "$RUNBOOK"; then
    vocabulary_missing="$vocabulary_missing $word"
  fi
done
if [ -n "$vocabulary_missing" ]; then
  fail "runbook lists classifyError's full ErrorType vocabulary" \
    "missing:$vocabulary_missing - classifyError (pkg/k8s/client_health.go) emits all seven classes; not_found is the likely first value on a fresh install whose kubeconfig lacks the context (#4907)"
else
  pass "runbook lists classifyError's full ErrorType vocabulary"
fi

# The vocabulary must not claim to be exhaustive of a smaller set: the
# old list stopped at four. Pin classifyError's live set directly.
for word in certificate not_found; do
  if grep -q "return \"$word\"" "$CLIENT_HEALTH"; then
    if grep -q "$word" "$RUNBOOK"; then
      pass "classifyError still emits '$word' and the runbook lists it"
    else
      fail "classifyError still emits '$word' and the runbook lists it" \
        "pkg/k8s/client_health.go still returns '$word' but the runbook dropped it from its ErrorType list"
    fi
  else
    if grep -q "$word" "$RUNBOOK"; then
      fail "classifyError still emits '$word' and the runbook lists it" \
        "classifyError no longer returns '$word' - drop it from the runbook's list in the same change"
    else
      pass "classifyError no longer emits '$word' and the runbook agrees"
    fi
  fi
done

# --- 5. The stage string is the current one ---------------------------------

if grep -q "Compiling backend…" "$RUNBOOK"; then
  pass "runbook quotes the current stage string (Compiling backend…)"
else
  fail "runbook quotes the current stage string (Compiling backend…)" \
    "the live screen text is \"Compiling backend…\" (watchdogStageBackendCompiling, web/src/locales/en/common.json) - a responder grepping or asking a user about the old spelling matches nothing"
fi

# The retired spelling may appear ONLY in the prior-incidents list
# (historical incident titles). Outside that section it must not be
# presented as the live screen text. Incidents section starts at
# "## Prior incidents"; strip it and everything below before checking.
RUNBOOK_ABOVE_INCIDENTS="$(sed '/^## Prior incidents/,$d' "$RUNBOOK")"

if grep -q "Compiling Backend\.\.\." <<<"$RUNBOOK_ABOVE_INCIDENTS"; then
  fail "runbook never teaches the retired spelling as current" \
    "the capitalized dotted spelling survives only in the prior-incidents list (#5804, #5837 titles) - quote the current string as the current string"
else
  pass "runbook never teaches the retired spelling as current"
fi

if grep -q '"watchdogStageBackendCompiling": "Compiling backend…"' "$LOCALES_EN"; then
  pass "locale still maps watchdogStageBackendCompiling to the quoted string"
elif grep -q "watchdogStageBackendCompiling" "$LOCALES_EN"; then
  current_string="$(grep "watchdogStageBackendCompiling" "$LOCALES_EN" | sed 's/.*: *"//;s/".*//')"
  fail "locale still maps watchdogStageBackendCompiling to the quoted string" \
    "the live string is now \"$current_string\" - update the runbook's quoted stage string in the same change"
else
  fail "locale still maps watchdogStageBackendCompiling to the quoted string" \
    "web/src/locales/en/common.json no longer carries watchdogStageBackendCompiling - if the stage key moved, update the runbook's stage-string citation in the same change"
fi

# --- 6. /healthz drain contract ----------------------------------------------

if grep -q "503" "$RUNBOOK" && grep -q "draining\|shutting_down" "$RUNBOOK"; then
  pass "runbook states /healthz's 503-while-draining contract"
else
  fail "runbook states /healthz's 503-while-draining contract" \
    "/healthz returns HTTP 503 while draining (post-#23086, pkg/api/routes_health.go) - the contract k8s probes and load balancers key on; the old 'only reflects process shutdown state' line understates the endpoint"
fi

if grep -q "StatusServiceUnavailable\|shuttingDown" "$ROUTES_HEALTH"; then
  pass "/healthz still implements the drain 503 (code pin)"
else
  fail "/healthz still implements the drain 503 (code pin)" \
    "pkg/api/routes_health.go no longer returns 503 while draining - if the drain contract changed, update the runbook's /healthz line in the same change"
fi

# --- 7. Manifest pins: the taught selector and container still exist ---------

if grep -q 'app.kubernetes.io/name: {{ include "kubestellar-console.name"' "$HELM_HELPERS"; then
  pass "chart selectorLabels still set app.kubernetes.io/name (manifest pin)"
elif grep -q "app.kubernetes.io/name" "$HELM_HELPERS"; then
  fail "chart selectorLabels still set app.kubernetes.io/name (manifest pin)" \
    "the chart's selector labels changed - recheck the runbook's kubectl selector in the same change"
else
  fail "chart selectorLabels still set app.kubernetes.io/name (manifest pin)" \
    "deploy/helm/kubestellar-console/templates/_helpers.tpl no longer sets app.kubernetes.io/name - if the relabel landed, update the runbook's kubectl commands in the same change"
fi

if grep -q -- "- name: kubestellar-console" "$KUSTOMIZE_DEPLOYMENT" || \
   grep -q -- "- name: {{ .Chart.Name }}" "$HELM_DEPLOYMENT"; then
  pass "manifests still create the kubestellar-console container (manifest pin)"
else
  fail "manifests still create the kubestellar-console container (manifest pin)" \
    "neither deploy path names a kubestellar-console container - if the container was renamed, update the runbook's logs command in the same change"
fi

if grep -q "app.kubernetes.io/name: kubestellar-console" "$KUSTOMIZE_KUSTOMIZATION"; then
  pass "kustomize commonLabels still set app.kubernetes.io/name (manifest pin)"
else
  fail "kustomize commonLabels still set app.kubernetes.io/name (manifest pin)" \
    "deploy/kustomize/base/kustomization.yaml no longer sets app.kubernetes.io/name - if the relabel landed, update the runbook's kubectl commands in the same change"
fi

# --- 8. docs index row -------------------------------------------------------

if grep -q "backend-health-degraded" "$DOCS_INDEX"; then
  pass "docs/README.md still indexes the runbook"
else
  fail "docs/README.md still indexes the runbook" \
    "the runbook is not listed in docs/README.md - an unindexed runbook is undiscoverable mid-incident"
fi

summary
