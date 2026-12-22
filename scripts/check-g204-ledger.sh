#!/bin/bash
# scripts/check-g204-ledger.sh
#
# G204 exec-site ledger gate (console#25269, ruling option A on
# kubestellar/kubestellar-mcp#1399). Repo-wide written policy: any handler
# that places a user-controlled string into a subprocess argv element must
# pass it through a named validator before it reaches exec.CommandContext,
# and every such exec site is ledgered. gosec flags every exec site as G204
# (MEDIUM/HIGH) because it cannot see the validators; this ledger is what
# turns that advisory noise into an enforced invariant: the file lists every
# reviewed site, and a NEW exec site under pkg/ cmd/ internal/ that is not
# in the ledger fails CI. gosec itself runs only in the nightly suite
# (nightly-test-suite.yml), so a new exec site on a PR was not gated at
# review time before this.
#
# By default the script only reports (exit 0). Pass --strict (or set
# STRICT=1) to exit non-zero when any site is missing or drifts, so it can
# be wired into CI as a hard gate.
#
# Usage:
#   ./scripts/check-g204-ledger.sh <ledger-file> [<root-dir>...] [--strict]
#
# Defaults: roots = "pkg cmd internal" if no roots supplied. Non-test .go
# files only (*_test.go is excluded): tests stub and assert exec sites, they
# do not introduce production argv paths.
#
# Portable from kubestellar/kubestellar-mcp#1416 (the reference
# implementation of the same ruling), which itself mirrors the lint-baseline
# ratchet pattern of scripts/check-go-ratchet-completeness.sh in this repo
# (the mcp checker cites console#23279 as its model).

set -euo pipefail

# Shared markdown escaper for the $GITHUB_STEP_SUMMARY renderer below:
# MISSING/STALE entries interpolate PR-controlled file:line paths, which a
# hostile directory or file name can turn into live link syntax on the run
# Summary page (console#25337).
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib_md_escape.sh"

STRICT="${STRICT:-0}"
ARGS=()
for arg in "$@"; do
  case "$arg" in
    --strict) STRICT=1 ;;
    *) ARGS+=("$arg") ;;
  esac
done

if [ "${#ARGS[@]}" -lt 1 ]; then
  echo "Usage: $0 <ledger-file> [<root-dir>...] [--strict]" >&2
  exit 2
fi

LEDGER_FILE="${ARGS[0]}"
if [ ! -f "$LEDGER_FILE" ]; then
  echo "G204 ledger file not found: $LEDGER_FILE" >&2
  exit 2
fi

ROOTS=("${ARGS[@]:1}")
if [ "${#ROOTS[@]}" -eq 0 ]; then
  ROOTS=(pkg cmd internal)
fi

# Ledger entries: <file>:<line> <call-name> <validator-refs>. Only the
# file:line key is enforced (validators are documentation for the reviewer;
# the Go property tests in the helm/kustomize/gitops packages pin them).
TRACKED=$(awk '
  /^[[:space:]]*($|#)/ { next }
  { print $1 }
' "$LEDGER_FILE" | sort -u)

# Find every non-test exec.CommandContext / exec.Command call site under the
# roots. Comment lines (a // line mentioning exec.CommandContext) are not
# call sites: the grep pattern requires the call token, and the sed strips
# leading whitespace so only real statements with "exec.Command" at the
# start of the expression match a command call.
find_exec_sites() {
  for root in "${ROOTS[@]}"; do
    [ -d "$root" ] || continue
    find "$root" \
      -type d \
      \( -name vendor -o -name testdata -o -name node_modules -o -name .git \) -prune -o \
      -type f -name '*.go' -not -name '*_test.go' -print 2>/dev/null
  done | while read -r gofile; do
    # The braced group keeps grep's exit status from feeding the pipeline:
    # grep exits 1 on a file with no exec call, which would abort the sweep
    # under `set -o pipefail` (the `|| true` must apply to grep alone, not
    # bind to the whole pipeline the way a bare `grep ... || true | ...`
    # would, where the pipe binds tighter than ||).
    {
      grep -nE 'exec\.(CommandContext|Command)\(' "$gofile" 2>/dev/null || true
    } | while IFS=: read -r lineno rest; do
      # Skip comment lines: the grep -n output line is the raw source line;
      # strip leading whitespace and drop it when it starts with //.
      trimmed="${rest#"${rest%%[![:space:]]*}"}"
      case "$trimmed" in
        '//'*) continue ;;
      esac
      echo "${gofile}:${lineno}"
    done
  done | sort -u
}

MISSING=""
MISSING_COUNT=0

while IFS= read -r site; do
  [ -z "$site" ] && continue
  if ! grep -qxF "$site" <<< "$TRACKED"; then
    MISSING="${MISSING}${site}"$'\n'
    MISSING_COUNT=$((MISSING_COUNT + 1))
  fi
done < <(find_exec_sites)

# Stale entries: a ledger line whose file:line no longer carries an exec
# call (site moved or deleted). Stale lines make the ledger lie about what
# is enforced, so they are reported (and fail --strict) alongside missing
# sites. The site list is captured once here and reused for the total count
# below: piping find_exec_sites into grep -q per entry re-runs the find
# sweep once per ledger line (~64 full sweeps of the tree, ~38K greps, and
# the 61s CI step measured in #26307) and can SIGPIPE the producer under
# pipefail (SC2337); kubestellar/kubestellar-mcp#1431 fixed the same
# shape on the sibling copy of this gate.
SITES="$(find_exec_sites)"
STALE=""
STALE_COUNT=0
while IFS= read -r entry; do
  [ -z "$entry" ] && continue
  if ! grep -qxF "$entry" <<< "$SITES"; then
    STALE="${STALE}${entry}"$'\n'
    STALE_COUNT=$((STALE_COUNT + 1))
  fi
done < <(grep -vxF "$MISSING" <<< "$TRACKED" | grep -v '^[[:space:]]*$' || true)

TOTAL_COUNT=0
while IFS= read -r site; do
  [ -z "$site" ] && continue
  TOTAL_COUNT=$((TOTAL_COUNT + 1))
done <<< "$SITES"

echo "G204 exec-site ledger: ${TOTAL_COUNT} site(s) found, ${MISSING_COUNT} missing, ${STALE_COUNT} stale."

if [ "$MISSING_COUNT" -eq 0 ] && [ "$STALE_COUNT" -eq 0 ]; then
  echo "All exec.Command sites under ${ROOTS[*]} are listed in ${LEDGER_FILE}."
  exit 0
fi

if [ -n "$MISSING" ]; then
  echo "::error::${MISSING_COUNT} exec site(s) missing from ${LEDGER_FILE}:"
  printf '%s' "$MISSING" | sed 's/^/  - /'
fi
if [ -n "$STALE" ]; then
  echo "::warning::${STALE_COUNT} ledger entr(y/ies) no longer match an exec site (moved or deleted):"
  printf '%s' "$STALE" | sed 's/^/  - /'
fi

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "## G204 exec-site ledger"
    echo ""
    echo "**${MISSING_COUNT}** missing, **${STALE_COUNT}** stale entrie(s) in \`${LEDGER_FILE}\`:"
    echo ""
    if [ -n "$MISSING" ]; then
      # Each entry escaped at the renderer boundary (console#25337): the
      # file:line path is PR-controlled, and the backtick wrapper alone
      # does not stop a name carrying ` or [ from breaking out of it.
      while IFS= read -r entry; do
        [ -z "$entry" ] && continue
        printf '%s\n' "- missing \`$(md_escape_field "$entry")\`"
      done <<< "$MISSING"
    fi
    if [ -n "$STALE" ]; then
      while IFS= read -r entry; do
        [ -z "$entry" ] && continue
        printf '%s\n' "- stale \`$(md_escape_field "$entry")\`"
      done <<< "$STALE"
    fi
  } >> "$GITHUB_STEP_SUMMARY"
fi

if [ "$STRICT" = "1" ] && { [ "$MISSING_COUNT" -gt 0 ] || [ "$STALE_COUNT" -gt 0 ]; }; then
  echo "::error::G204 ledger is incomplete (${MISSING_COUNT} missing, ${STALE_COUNT} stale); review the new exec site and its validators, then list it in ${LEDGER_FILE}."
  exit 1
fi

exit 0
