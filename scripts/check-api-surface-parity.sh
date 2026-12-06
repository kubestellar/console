#!/bin/bash
# scripts/check-api-surface-parity.sh
#
# Fails when the API surface splits between the two backends the console
# runs on: the Go server (local dev, `start-dev.sh` - vite proxies /api to
# it) and Netlify Functions (production, console.kubestellar.io - the
# netlify.toml redirect table routes /api paths to .mts handlers).
# AGENTS.md states the rule ("Netlify Functions must be updated alongside
# Go API handlers, since production runs on Netlify, not the Go backend")
# but nothing compared the two surfaces, so the rule drifted in one
# direction at scale: 7 route families (24 endpoints) shipped as Netlify
# functions with no Go handler at all, and the nine Enterprise dashboards
# that call them hard-error in local dev while rendering in production
# (console#25347).
#
# What the check compares (all statically, no server started):
#
#   GO surface      - every /path string literal in non-test .go files
#                     under pkg/ and cmd/, plus the one-level composition
#                     of two literals where one is a prefix of the target
#                     (the .Group("/x") + .Get("/y") registration idiom;
#                     pkg/agent's net/http mux.HandleFunc("/path", ...)
#                     literals are covered by the same extraction).
#   NETLIFY surface - every [[redirects]] pair in netlify.toml whose
#                     `from` starts with /api.
#   FRONT surface   - every /api string literal in non-test, non-mocks
#                     web/src files (authFetch('...'), useSummaryData('...')
#                     and friends all pass literal endpoints today).
#
# Failure classes:
#
#   B (hard): a netlify.toml redirect points at a function file that does
#             not exist under web/netlify/functions/ (config rot).
#   A (hard): a netlify-served /api path is referenced by frontend code,
#             has no Go counterpart, and has no allowlist entry - the
#             local-dev split-brain class.
#   C (hard): a netlify-served /api path has no Go counterpart and no
#             allowlist entry even though no frontend file names it (an
#             aggregator or external-consumer endpoint) - one-sided
#             additions still need a deliberate, reviewable reason.
#   S (hard): an allowlist entry whose path is no longer netlify-served,
#             or now HAS a Go counterpart - the ratchet only tightens.
#
# Usage:
#   ./scripts/check-api-surface-parity.sh
#
# Requirements: bash 4+, grep, awk, python3 (for the redirect-block
# parsing and set arithmetic the way netlify.toml is shaped). Runs from
# the repo root (or any subdir - paths resolve from the script's own
# location).

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NETLIFY_TOML="$REPO_ROOT/netlify.toml"
FUNCTIONS_DIR="$REPO_ROOT/web/netlify/functions"
FRONTEND_DIR="$REPO_ROOT/web/src"
ALLOWLIST="$REPO_ROOT/.github/api-surface-parity-allowlist.txt"
ALLOWLIST_DISPLAY=".github/api-surface-parity-allowlist.txt"

[ -f "$NETLIFY_TOML" ] || { echo "netlify.toml not found at $NETLIFY_TOML" >&2; exit 2; }
[ -d "$FUNCTIONS_DIR" ] || { echo "No web/netlify/functions at $FUNCTIONS_DIR" >&2; exit 2; }
[ -d "$FRONTEND_DIR" ] || { echo "No web/src at $FRONTEND_DIR" >&2; exit 2; }
[ -f "$ALLOWLIST" ] || { echo "Allowlist not found: $ALLOWLIST" >&2; exit 2; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# --- GO surface: route-path literals from REGISTRATION LINES only
# (.Get/.Post/.Put/.Delete/.Patch/.All/.Group on fiber, HandleFunc on
# net/http muxes). A plain string literal that merely mentions a path
# (pkg/api/middleware/auth.go's public-path skip list, upstream URLs in
# proxy clients) is not a route; counting it would hide real drift.
# GO_SOURCE_DIRS tolerates a tree without cmd/ (the sandbox suites run
# against minimal repo shapes); grep's non-zero exit on a missing dir is
# suppressed per invocation so `set -e -o pipefail` does not kill the run.
GO_SOURCE_DIRS=("$REPO_ROOT/pkg")
[ -d "$REPO_ROOT/cmd" ] && GO_SOURCE_DIRS+=("$REPO_ROOT/cmd")
{
  grep -rhoE '\.(Get|Post|Put|Delete|Patch|All)\("[^"]*"' \
    --include='*.go' --exclude='*_test.go' \
    "${GO_SOURCE_DIRS[@]}" 2>/dev/null \
    | sed -E 's/^[^(]*\("//; s/"$//' || true
  grep -rhoE '\.Group\("[^"]*"' \
    --include='*.go' --exclude='*_test.go' \
    "${GO_SOURCE_DIRS[@]}" 2>/dev/null \
    | sed -E 's/^[^(]*\("//; s/"$//' || true
  grep -rhoE 'HandleFunc\("[^"]*"' \
    --include='*.go' --exclude='*_test.go' \
    "${GO_SOURCE_DIRS[@]}" 2>/dev/null \
    | sed -E 's/^[^(]*\("//; s/"$//' || true
} | sort -u > "$WORK/go-literals.txt" || true

# --- FRONT surface: every /api literal in non-test, non-mocks frontend files.
# The per-file greps are guarded (`|| true`): a file with no /api literal is
# the normal case, and an unguarded non-zero grep would exit the script
# under `set -e -o pipefail`.
: > "$WORK/front-literals.txt"
while IFS= read -r -d '' file; do
  case "$file" in
    *test*|*mock*|*__tests__*) continue ;;
  esac
  grep -hoE "['\"]/api/[a-zA-Z0-9/_:.-]*['\"]" "$file" 2>/dev/null \
    | tr -d "'\"" | sed 's|?.*||' >> "$WORK/front-literals.txt" || true
  grep -hoE '\`/api/[a-zA-Z0-9/_:.-]*' "$file" 2>/dev/null \
    | sed 's|?.*||' >> "$WORK/front-literals.txt" || true
done < <(find "$FRONTEND_DIR" -type f \( -name '*.ts' -o -name '*.tsx' \) -print0)
sort -u "$WORK/front-literals.txt" -o "$WORK/front-literals.txt" || true

# --- NETLIFY surface + class B, via python (TOML blocks, param tails).
python3 - "$NETLIFY_TOML" "$FUNCTIONS_DIR" "$WORK" <<'PY'
import os, re, sys

toml_path, functions_dir, work = sys.argv[1], sys.argv[2], sys.argv[3]
toml = open(toml_path, encoding="utf-8").read()

pairs = []
for m in re.finditer(
    r'from\s*=\s*"([^"]+)"\s*\n\s*to\s*=\s*"([^"]+)"', toml
):
    pairs.append((m.group(1), m.group(2)))

api_pairs = sorted({p for p in pairs if p[0].startswith("/api")})
with open(os.path.join(work, "netlify-from.txt"), "w") as fh:
    for frm, _ in api_pairs:
        fh.write(frm + "\n")

missing_fn = []
for frm, to in api_pairs:
    m = re.search(r"\.netlify/functions/([a-zA-Z0-9_-]+)", to)
    if not m:
        continue
    fn = m.group(1)
    if not any(
        os.path.exists(os.path.join(functions_dir, fn + ext))
        for ext in (".mts", ".js", ".mjs")
    ):
        missing_fn.append(f"{frm} -> {to} (no {fn}.mts under web/netlify/functions/)")
with open(os.path.join(work, "class-b.txt"), "w") as fh:
    fh.write("\n".join(missing_fn))
PY

# --- Go-served membership test (direct literal or two-literal composition).
go_serves() {
  # $1: target path WITHOUT the leading /api (Go groups are /api-relative;
  # absolute app.Get("/api/...") registrations are not).
  # Tries the group-relative form first, then the absolute /api form,
  # then the tail-stripped wildcard forms, then the prefix + residual
  # two-literal composition (.Group("/x") + .Get("/y")).
  local target="$1" stripped residual lit
  if grep -qxF -- "$target" "$WORK/go-literals.txt"; then return 0; fi
  if grep -qxF -- "/api$target" "$WORK/go-literals.txt"; then return 0; fi
  # Strip a trailing /* or /:param tail and retry both spellings.
  stripped="${target%/\*}"
  stripped="${stripped%%/:*}"
  if [ "$stripped" != "$target" ]; then
    grep -qxF -- "$stripped" "$WORK/go-literals.txt" && return 0
    grep -qxF -- "/api$stripped" "$WORK/go-literals.txt" && return 0
  fi
  while IFS= read -r lit; do
    [ -z "$lit" ] && continue
    [ "${#lit}" -le 1 ] && continue
    case "$target" in
      "$lit"/*)
        residual="${target#"$lit"}"
        # A wildcard Go prefix (/quantum/*) covers any target under it.
        case "$lit" in
          */\*) [ "${target#${lit%/\*}}" != "$target" ] && return 0 ;;
        esac
        grep -qxF -- "$residual" "$WORK/go-literals.txt" && return 0
        ;;
    esac
  done < "$WORK/go-literals.txt"
  return 1
}

# --- Allowlist entries (first field = path; rest = reason).
ALLOWED="$(awk '/^[[:space:]]*($|#)/ { next } { print $1 }' "$ALLOWLIST" | sort -u)"

RC=0

# Class B: redirect to a missing function file.
if [ -s "$WORK/class-b.txt" ]; then
  RC=1
  echo "api-surface-parity: netlify.toml redirects pointing at missing functions:" >&2
  sed 's|^|  - |' "$WORK/class-b.txt" >&2
fi

# Classes A and C + stale allowlist, in one pass over the netlify surface.
# Accumulators hold one path per line (newline-separated).
CLASS_A=""
CLASS_C=""
STALE=""
while IFS= read -r from; do
  [ -z "$from" ] && continue
  rel="${from#/api}"
  if go_serves "$rel"; then
    # Go twin exists. An allowlist entry for it is stale now.
    if printf '%s\n' "$ALLOWED" | grep -qxF -- "$from"; then
      STALE="${STALE}${from} (now served by Go)
"
    fi
    continue
  fi
  if printf '%s\n' "$ALLOWED" | grep -qxF -- "$from"; then
    continue
  fi
  # No Go twin and not allowlisted. Frontend-referenced = class A.
  # Exact match only: /api/m must not be counted as a reference to
  # /api/mcp/... (a shorter path is never "referenced" by a longer one).
  if grep -qxF -- "$from" "$WORK/front-literals.txt"; then
    CLASS_A="${CLASS_A}${from}
"
  else
    CLASS_C="${CLASS_C}${from}
"
  fi
done < "$WORK/netlify-from.txt"

# Stale allowlist entries whose path vanished from the netlify table.
while IFS= read -r entry; do
  [ -z "$entry" ] && continue
  grep -qxF -- "$entry" "$WORK/netlify-from.txt" \
    || STALE="${STALE}${entry} (not a netlify redirect anymore)
"
done <<< "$ALLOWED"

if [ -n "$CLASS_A" ]; then
  RC=1
  echo "api-surface-parity: frontend-referenced /api paths served ONLY by Netlify (local dev 404s):" >&2
  printf '%s' "$CLASS_A" | sed 's|^|  - |' >&2
fi
if [ -n "$CLASS_C" ]; then
  RC=1
  echo "api-surface-parity: Netlify-served /api paths with no Go twin and no allowlist entry:" >&2
  printf '%s' "$CLASS_C" | sed 's|^|  - |' >&2
fi
if [ -n "$STALE" ]; then
  RC=1
  echo "api-surface-parity: stale $ALLOWLIST_DISPLAY entries:" >&2
  printf '%s' "$STALE" | sed 's|^|  - |' >&2
fi

if [ "$RC" -ne 0 ]; then
  cat >&2 <<EOF

  The console runs on two backends: the Go server in local dev (vite
  proxies /api to it) and Netlify Functions in production. AGENTS.md
  requires Netlify functions and Go handlers to move together. For each
  path above: add the missing Go handler (or Netlify twin) in the same
  PR, or - if the split is deliberate - add the path to
  $ALLOWLIST_DISPLAY with a reason.
EOF
  exit 1
fi

echo "api-surface-parity: every netlify-served /api path is Go-served or allowlisted; every redirect resolves to a function file"
