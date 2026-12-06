#!/bin/bash
# scripts/__tests__/api-surface-parity.test.sh
#
# Regression suite for scripts/check-api-surface-parity.sh (console#25347):
# the AGENTS.md rule that Netlify Functions and Go API handlers move
# together, enforced as a static comparison of three surfaces (Go route
# registrations, netlify.toml redirects, frontend /api literals) instead
# of review discipline alone.
#
# The finding this guards: 7 route families (24 endpoints) shipped as
# Netlify functions with no Go handler, so the nine Enterprise
# dashboards render in production and hard-error in local dev, where
# vite proxies /api to the Go server that has no such route. Nothing
# failed when the one-sided functions landed; this suite fails instead.
#
# Tests (against a sandbox copy, so the real tree is never mutated):
#   1.  The real repo passes its own check today.
#   2.  Sandbox clean state (Go twin + allowlisted demo path) exits 0.
#   3.  Class A: a netlify-only path the frontend references fails and
#       is named (the split-brain class).
#   4.  Class A resolution: adding the Go twin (a registration line)
#       makes it pass.
#   5.  Class A resolution: allowlisting the path makes it pass.
#   6.  Class B: a redirect pointing at a missing function file fails.
#   7.  Class C: a netlify-only path nothing in the frontend references
#       still fails without an allowlist entry (one-sided additions
#       always need a deliberate reason).
#   8.  Stale allowlist: an entry whose path gained a Go twin fails
#       (the ratchet only tightens).
#   9.  Stale allowlist: an entry whose path is no longer a netlify
#       redirect fails.
#   10. A path only MENTIONED in Go middleware (not registered) does
#       not count as Go-served: the middleware-mention false-positive
#       that would hide real drift.
#   11. Absolute-form Go registration (app.Get("/api/x")) counts.
#   12. Group-relative composition (.Group("/x") + .Get("/y")) counts.
#   13. Wildcard splats match verbatim (api.Get("/quantum/*")).
#   14. A frontend reference to a LONGER path never counts as a
#       reference to a shorter one (/api/mcp/... does not cover /api/m).
#
# Usage:
#   bash scripts/__tests__/api-surface-parity.test.sh
#
# Requirements: bash 4+, grep, sed, find, mktemp, python3. No network,
# no server started - same minimal built-in harness as the neighboring
# *.test.sh suites.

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

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
CHECKER="${REPO_ROOT}/scripts/check-api-surface-parity.sh"
REAL_NETLIFY_TOML="${REPO_ROOT}/netlify.toml"
REAL_ALLOWLIST="${REPO_ROOT}/.github/api-surface-parity-allowlist.txt"

for f in "$CHECKER" "$REAL_NETLIFY_TOML" "$REAL_ALLOWLIST"; do
  if [ ! -f "$f" ]; then
    echo "api-surface-parity: missing file under test: $f" >&2
    exit 1
  fi
done

# ============================================================================
# Sandbox: minimal repo shape the checker expects (Go sources, netlify
# functions dir + toml, frontend src). The checker resolves paths from
# its own location, so the sandbox gets a copy of the checker itself.
# ============================================================================

fresh_sandbox() {
  SANDBOX="$(mktemp -d)"
  mkdir -p "$SANDBOX/scripts" "$SANDBOX/pkg/api" "$SANDBOX/.github" \
           "$SANDBOX/web/netlify/functions" "$SANDBOX/web/src/hooks"

  cp "$CHECKER" "$SANDBOX/scripts/check-api-surface-parity.sh"

  # netlify.toml: one Go-twin path, one allowlisted demo path, one
  # frontend-referenced netlify-only path (the class-A shape).
  cat > "$SANDBOX/netlify.toml" << 'INNER'
[[redirects]]
  from = "/api/go-twin/summary"
  to = "/.netlify/functions/go-twin"
  status = 200

[[redirects]]
  from = "/api/demo/only"
  to = "/.netlify/functions/demo-only"
  status = 200

[[redirects]]
  from = "/api/split/brain"
  to = "/.netlify/functions/split-brain"
  status = 200
INNER

  for fn in go-twin demo-only split-brain; do
    printf 'export default async () => new Response("{}")\n' \
      > "$SANDBOX/web/netlify/functions/${fn}.mts"
  done

  # Go: one handler registered under a group (composition form) for the
  # twin; a middleware MENTION of a path that is not registered (the
  # false-positive guard).
  cat > "$SANDBOX/pkg/api/routes.go" << 'INNER'
package api

func Register(r interface{ Group(string) interface{ Get(string) } }) {
	g := r.Group("/go-twin")
	g.Get("/summary")
	// mentioned but never registered:
	_ = "/api/mentioned/only"
}
INNER

  # Frontend: references the split-brain path (class A trigger) and a
  # longer path sharing a shorter one's prefix (test 14).
  cat > "$SANDBOX/web/src/hooks/useData.ts" << 'INNER'
const SPLIT = '/api/split/brain'
const LONGER = '/api/mcp/custom-resources'
INNER

  # Allowlist: the demo path.
  cat > "$SANDBOX/.github/api-surface-parity-allowlist.txt" << 'INNER'
# sandbox allowlist
/api/demo/only sandbox deliberate demo-only endpoint
INNER
}

run_checker() {
  ( cd "$SANDBOX" && bash "$SANDBOX/scripts/check-api-surface-parity.sh" 2>&1 )
}

cleanup_sandbox() {
  [ -n "${SANDBOX:-}" ] && rm -rf "$SANDBOX"
}
trap cleanup_sandbox EXIT

# ============================================================================
# Tests
# ============================================================================

echo ""
echo "api-surface-parity guard (console#25347)"
echo ""

# --- 1. The REAL repo passes its own check today ------------------------------

REAL_OUT="$( cd "$REPO_ROOT" && bash "$CHECKER" 2>&1 )"; REAL_RC=$?
if [ "$REAL_RC" -eq 0 ]; then
  pass "the real repo passes its own check (every netlify path Go-served or allowlisted)"
else
  fail "the real repo passes its own check" "rc=$REAL_RC; output: $(echo "$REAL_OUT" | head -8 | tr '\n' ' ')"
fi

# --- 2. Sandbox clean-ish state: only the class-A path should fail -------------

fresh_sandbox
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q '/api/split/brain' \
   && echo "$OUT" | grep -q 'frontend-referenced'; then
  pass "sandbox: the netlify-only frontend-referenced path fails (class A), others clean"
else
  fail "sandbox: class A fails" "rc=$RC; output: $(echo "$OUT" | head -6 | tr '\n' ' ')"
fi

# --- 3. Class A resolution: adding the Go twin (registration line) --------------

cat >> "$SANDBOX/pkg/api/routes.go" << 'INNER'

func RegisterSplit(r interface{ Get(string) }) {
	r.Get("/split/brain")
}
INNER
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 0 ]; then
  pass "sandbox: registering the Go twin resolves class A"
else
  fail "sandbox: registering the Go twin resolves class A" "rc=$RC; output: $(echo "$OUT" | head -6 | tr '\n' ' ')"
fi

# --- 4. Class A resolution: allowlisting instead --------------------------------

fresh_sandbox
printf '/api/split/brain sandbox deliberate split\n' \
  >> "$SANDBOX/.github/api-surface-parity-allowlist.txt"
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 0 ]; then
  pass "sandbox: allowlisting the path resolves class A"
else
  fail "sandbox: allowlisting resolves class A" "rc=$RC; output: $(echo "$OUT" | head -6 | tr '\n' ' ')"
fi

# --- 5. Class B: redirect to a missing function file ------------------------------

fresh_sandbox
rm "$SANDBOX/web/netlify/functions/demo-only.mts"
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'missing functions' \
   && echo "$OUT" | grep -q '/api/demo/only'; then
  pass "sandbox: redirect to a missing function file fails (class B)"
else
  fail "sandbox: class B fails" "rc=$RC; output: $(echo "$OUT" | head -6 | tr '\n' ' ')"
fi

# --- 6. Class C: netlify-only, NOT frontend-referenced, unallowlisted ------------

fresh_sandbox
cat >> "$SANDBOX/netlify.toml" << 'INNER'

[[redirects]]
  from = "/api/external/thing"
  to = "/.netlify/functions/external-thing"
  status = 200
INNER
printf 'export default async () => new Response("{}")\n' \
  > "$SANDBOX/web/netlify/functions/external-thing.mts"
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'no Go twin and no allowlist' \
   && echo "$OUT" | grep -q '/api/external/thing'; then
  pass "sandbox: netlify-only external path fails without an allowlist entry (class C)"
else
  fail "sandbox: class C fails" "rc=$RC; output: $(echo "$OUT" | head -8 | tr '\n' ' ')"
fi

# --- 7. Stale allowlist: entry whose path gained a Go twin ------------------------

fresh_sandbox
cat >> "$SANDBOX/pkg/api/routes.go" << 'INNER'

func RegisterDemo(r interface{ Get(string) }) {
	r.Get("/demo/only")
}
INNER
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'stale' \
   && echo "$OUT" | grep -q '/api/demo/only (now served by Go)'; then
  pass "sandbox: allowlist entry whose path gained a Go twin fails as stale"
else
  fail "sandbox: stale-on-go-twin fails" "rc=$RC; output: $(echo "$OUT" | head -6 | tr '\n' ' ')"
fi

# --- 8. Stale allowlist: entry whose path is no longer a redirect ------------------

fresh_sandbox
printf '/api/vanished/path sandbox entry with no redirect\n' \
  >> "$SANDBOX/.github/api-surface-parity-allowlist.txt"
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'stale' \
   && echo "$OUT" | grep -q '/api/vanished/path (not a netlify redirect anymore)'; then
  pass "sandbox: allowlist entry with no redirect fails as stale"
else
  fail "sandbox: stale-on-vanished-redirect fails" "rc=$RC; output: $(echo "$OUT" | head -6 | tr '\n' ' ')"
fi

# --- 9. Middleware mention is not a registration -----------------------------------

fresh_sandbox
cat >> "$SANDBOX/netlify.toml" << 'INNER'

[[redirects]]
  from = "/api/mentioned/only"
  to = "/.netlify/functions/mentioned-only"
  status = 200
INNER
printf 'export default async () => new Response("{}")\n' \
  > "$SANDBOX/web/netlify/functions/mentioned-only.mts"
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q '/api/mentioned/only'; then
  pass "sandbox: a path only MENTIONED in Go code is not Go-served"
else
  fail "sandbox: mention-not-registration" "rc=$RC; output: $(echo "$OUT" | head -8 | tr '\n' ' ')"
fi

# --- 10. Absolute-form registration counts -----------------------------------------

fresh_sandbox
# resolve class A first so the only variable is the demo path
printf '/api/split/brain sandbox deliberate split\n' \
  >> "$SANDBOX/.github/api-surface-parity-allowlist.txt"
# remove the group-form twin, add absolute form
cat > "$SANDBOX/pkg/api/routes.go" << 'INNER'
package api

type App struct{ routes []string }

func (a *App) Get(p string) { a.routes = append(a.routes, p) }

func Register(a *App) {
	a.Get("/api/go-twin/summary")
	// mentioned but never registered:
	_ = "/api/mentioned/only"
}
INNER
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 0 ]; then
  pass "sandbox: absolute app.Get(\"/api/...\") registration counts as Go-served"
else
  fail "sandbox: absolute registration counts" "rc=$RC; output: $(echo "$OUT" | head -6 | tr '\n' ' ')"
fi

# --- 11. Wildcard splat matches verbatim -------------------------------------------

fresh_sandbox
printf '/api/split/brain sandbox deliberate split\n' \
  >> "$SANDBOX/.github/api-surface-parity-allowlist.txt"
cat >> "$SANDBOX/netlify.toml" << 'INNER'

[[redirects]]
  from = "/api/wild/*"
  to = "/.netlify/functions/wild"
  status = 200
INNER
printf 'export default async () => new Response("{}")\n' \
  > "$SANDBOX/web/netlify/functions/wild.mts"
cat >> "$SANDBOX/pkg/api/routes.go" << 'INNER'

func RegisterWild(r interface{ Get(string) }) {
	r.Get("/wild/*")
}
INNER
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 0 ]; then
  pass "sandbox: wildcard splat registration covers the netlify wildcard path"
else
  fail "sandbox: wildcard splat counts" "rc=$RC; output: $(echo "$OUT" | head -6 | tr '\n' ' ')"
fi

# --- 12. Longer frontend path never covers a shorter netlify path ------------------

fresh_sandbox
# /api/mcp/custom-resources is referenced; add a netlify /api/mcp redirect
# with NO Go twin and NO allowlist entry: it must fail (the shorter path
# is not "referenced" by the longer literal).
cat >> "$SANDBOX/netlify.toml" << 'INNER'

[[redirects]]
  from = "/api/mcp"
  to = "/.netlify/functions/mcp"
  status = 200
INNER
printf 'export default async () => new Response("{}")\n' \
  > "$SANDBOX/web/netlify/functions/mcp.mts"
# resolve the standing class-A path so the verdict isolates /api/mcp
printf '/api/split/brain sandbox deliberate split\n' \
  >> "$SANDBOX/.github/api-surface-parity-allowlist.txt"
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q '/api/mcp$'; then
  pass "sandbox: a longer frontend literal does not reference a shorter netlify path"
else
  fail "sandbox: prefix non-reference" "rc=$RC; output: $(echo "$OUT" | head -8 | tr '\n' ' ')"
fi

cleanup_sandbox
summary
