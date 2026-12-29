#!/bin/bash
# scripts/__tests__/nightly-tool-pin-drift.test.sh
#
# Drift tests pinning the four pinned security-tool installs in
# .github/workflows/nightly-test-suite.yml's "Install test tools" step,
# and the post-install rechecks that keep gosec-test.sh and
# ts-sast-test.sh from reporting a green "No security issues found"
# when their scanner never ran (issue #26105).
#
# Why this suite exists: every one of the four pinned installs failed
# on every nightly run since the pins landed (#19636, 2026-06-25), and
# nothing noticed for six months because each failure is masked by an
# unpinned fallback inside the test script that runs a different tool
# version and passes:
#
#   - GOSEC_SHA pinned a value that is not gosec_2.21.4_linux_amd64
#     .tar.gz's hash (mismatch every night; the fallback in
#     scripts/gosec-test.sh installs gosec 2.25.0 unpinned)
#   - GITLEAKS_SHA pinned a value that is not gitleaks_8.21.2_linux_x64
#     .tar.gz's hash (mismatch every night; the fallback in
#     scripts/secret-scan-test.sh installs gitleaks 8.30.1 unpinned)
#   - TRIVY_SHA pinned a 65-character string - not a valid sha256 at
#     all, so sha256sum rejects the line with "no properly formatted
#     checksum lines found" (the fallback in scripts/container-scan-
#     test.sh installs trivy 0.71.2 under its own correct pin)
#   - .github/requirements-nightly.txt pins deprecated==3.0.1 whose
#     wheels declare requires_python >=3.12 while the workflow sets
#     python-version '3.11', so pip fails before installing semgrep
#     (the fallback in scripts/ts-sast-test.sh pip-installs semgrep
#     1.160.0 unpinned)
#
# Split state (issue #26105): this PR lands the pushable half - the
# dead-probe rechecks in gosec-test.sh / ts-sast-test.sh, the
# requirements-nightly.txt revert of deprecated to a Python-3.11-
# compatible pin, and this suite. The three tarball-hash corrections
# in .github/workflows/nightly-test-suite.yml are the workflows-lane
# half (this lane's token cannot push .github/workflows/**); the
# exact replacement values are recorded in #26105 and pinned by this
# suite's tests 2-3, which stay red on main until that half lands and
# go green the moment it does. Any later regression of a pin (wrong
# value, wrong length, dropped env var, or a requirements pin that
# excludes the workflow's Python) then fails the PR that causes it
# instead of six months of silent fallbacks.
#
# What these tests verify (all offline, against committed files):
#   1. The workflow still declares the four pin env vars (a dropped
#      var silently reverts the tool to fallback-only installs).
#   2. Each of GOSEC_SHA / GITLEAKS_SHA / TRIVY_SHA is exactly 64
#      lowercase hex characters (the 65-char TRIVY_SHA produced
#      sha256sum's "no properly formatted checksum lines found").
#   3. GOSEC_SHA / GITLEAKS_SHA / TRIVY_SHA equal the verified-correct
#      hashes for the pinned versions (from the release checksums
#      files; recomputed live in #26105).
#   4. The pinned versions and hash values stay mutually consistent:
#      the hash line names the same version the download URL uses.
#   5. The sha256sum --check invocation keeps the two-space separator
#      and the same /tmp path the wget writes (a format drift breaks
#      the check the same way the 65-char hash did).
#   6. requirements-nightly.txt pins no package whose wheels exclude
#      the workflow's python-version (the deprecated==3.0.1 / 3.11
#      pair). Checked via the shipped metadata: a frozen table of the
#      46 pinned packages' requires_python floors, so the check stays
#      offline; the table itself is pinned so adding an entry without
#      a table row fails here rather than in the nightly.
#   7. gosec-test.sh rechecks command -v gosec after its install
#      attempt and exits 1 on a missing binary (the dead-probe half:
#      without it, a missing gosec yields exit 0 "No issues").
#   8. ts-sast-test.sh rechecks command -v semgrep after its install
#      attempt and exits 1 on a missing binary (same dead-probe class;
#      its exit code is derived solely from the parsed report JSON, so
#      a never-run scan reads as a clean scan).
#   9. secret-scan-test.sh keeps its existing post-install recheck
#      (the in-repo reference shape the two above copy).
#  10. INVERSION: if the fallback versions inside the test scripts
#      drift from the values recorded here, the suite fails - the
#      fallback version is what actually scans the tree today, so an
#      unrecorded bump is an unreviewed scanner change.
#  11. requirements-nightly.txt pins every package semgrep's published
#      metadata requires by name (frozen direct-deps list), so a
#      regeneration that drops a dep - or a semgrep bump whose new deps
#      are never pinned - fails here instead of in the nightly (issue
#      #26155: eight semgrep deps were simply absent for months).
#  12. The pins semgrep constrains by range sit inside semgrep's own
#      declared ranges (frozen constraint table for the seven packages
#      whose one-at-a-time dependabot bumps broke the set: boltons,
#      click, exceptiongroup, jsonschema, peewee, tomli, wcmatch), so
#      the next single-package bump outside the range fails its PR
#      (issue #26155: all seven had drifted out of range).
#  13. Every pin line is name==version with at least one 64-hex
#      --hash sha256, and the pin count stays at or above the floor
#      recorded here (issue #26155: the file silently lost coherence
#      while keeping its shape).
#  14. The dependabot config ignores wcmatch while semgrep's metadata
#      pins it to ~=8.3 (issue #26175: the GHSA-driven bump can never
#      resolve, so the PR re-arrives weekly and fails section 12).
#  15. The exact-pinned and family-constrained pins sit inside their
#      pinned set (issue #26205: semgrep 1.186.0 pins mcp==1.29.0
#      exactly, the otel 1.37.0/0.58b0 family pins its own set, and
#      opentelemetry-instrumentation requires wrapt<2.0.0 - four
#      dependabot bumps outside these sets all passed sections 11-13
#      green on 2026-12-20 and then made the file unresolvable).
#  16. The dependabot config ignores the names whose one-package
#      bumps can never resolve while those pins hold (issues #26205
#      and #26240: the same wcmatch shape - each reopen merges green
#      and reddens the nightly; twelve names now, five from the
#      2026-12-20 second wave).
#
# Usage:
#   bash scripts/__tests__/nightly-tool-pin-drift.test.sh
#
# Requirements: bash 4+, grep, awk. No network, no test framework -
# same minimal built-in harness as the neighboring *.test.sh suites.

set -uo pipefail

# ============================================================================
# Test harness (same shape as deploy-checksum-drift.test.sh)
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

# ============================================================================
# Locate the files under test
# ============================================================================

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WORKFLOW="${REPO_ROOT}/.github/workflows/nightly-test-suite.yml"
REQS="${REPO_ROOT}/.github/requirements-nightly.txt"
GOSEC_SH="${REPO_ROOT}/scripts/gosec-test.sh"
TS_SAST_SH="${REPO_ROOT}/scripts/ts-sast-test.sh"
SECRET_SCAN_SH="${REPO_ROOT}/scripts/secret-scan-test.sh"

for f in "$WORKFLOW" "$REQS" "$GOSEC_SH" "$TS_SAST_SH" "$SECRET_SCAN_SH"; do
  if [ ! -f "$f" ]; then
    echo "nightly-tool-pin-drift: missing file under test: $f" >&2
    exit 1
  fi
done

# ============================================================================
# Extraction helpers
# ============================================================================

# workflow_env_value VAR - print the value of VAR: 'value' from the
# Install test tools step's env block (single-quoted YAML scalar).
workflow_env_value() {
  awk "/- name: Install test tools/{found=1} found && \$1 == \"${1}:\" {gsub(/'/,\"\"); print \$2; exit}" "$WORKFLOW"
}

# The verified-correct sha256 values, recomputed from the release
# tarballs and cross-checked against each release's published
# checksums.txt on 2026-12-18 (issue #26105). These are the targets
# the workflow's pin block must reach when the workflows-lane half
# lands; until then the suite fails on the known-wrong values, which
# is the ratchet: the failure names the fix, and only the correct
# value silences it.
CORRECT_GOSEC_SHA="9229dbfdc092b176e628b9ea6e4210757373b819f47365cedd9f9e12d3b2c173"
CORRECT_GITLEAKS_SHA="5bc41815076e6ed6ef8fbecc9d9b75bcae31f39029ceb55da08086315316e3ba"
CORRECT_TRIVY_SHA="1816b632dfe529869c740c0913e36bd1629cb7688bd5634f4a858c1d57c88b75"

# ============================================================================
# Tests
# ============================================================================

# --- 1. The workflow declares all four pin env vars -------------------------------

for var in GOSEC_VERSION GOSEC_SHA GITLEAKS_VERSION GITLEAKS_SHA TRIVY_VERSION TRIVY_SHA; do
  val="$(workflow_env_value "$var")"
  if [ -n "$val" ]; then
    pass "workflow declares ${var}"
  else
    fail "workflow declares ${var}" \
      "the Install test tools env block no longer sets ${var}; the tool reverts to the test script's unpinned fallback with no checksum gate at all (issue #26105)"
  fi
done

# --- 2. Each SHA pin is exactly 64 lowercase hex characters ------------------------

for var in GOSEC_SHA GITLEAKS_SHA TRIVY_SHA; do
  val="$(workflow_env_value "$var")"
  if [ "${#val}" -eq 64 ] && [ "${val//[0-9a-f]/}" = "" ]; then
    pass "${var} is a valid 64-hex sha256"
  else
    fail "${var} is a valid 64-hex sha256" \
      "${var} is '${val}' (${#val} chars); a sha256 must be exactly 64 lowercase hex characters - the landed TRIVY_SHA was 65 chars and sha256sum rejected the whole line with 'no properly formatted checksum lines found' every night (issue #26105)"
  fi
done

# --- 3. The SHA pins equal the verified-correct release hashes --------------------

check_pin() {
  local var="$1" correct="$2" asset="$3"
  local val
  val="$(workflow_env_value "$var")"
  if [ "$val" = "$correct" ]; then
    pass "${var} equals the verified hash of ${asset}"
  else
    fail "${var} equals the verified hash of ${asset}" \
      "${var} is '${val}' but ${asset} hashes to ${correct} (verified against the release checksums.txt, issue #26105); with the wrong value the install fails every night and the unpinned fallback scans the tree instead"
  fi
}

check_pin GOSEC_SHA "$CORRECT_GOSEC_SHA" "gosec_2.21.4_linux_amd64.tar.gz"
check_pin GITLEAKS_SHA "$CORRECT_GITLEAKS_SHA" "gitleaks_8.21.2_linux_x64.tar.gz"
check_pin TRIVY_SHA "$CORRECT_TRIVY_SHA" "trivy_0.69.3_Linux-64bit.tar.gz"

# --- 4. Each hash is checked against the file its URL downloads --------------------

for pair in "GOSEC_VERSION:gosec_\${GOSEC_VERSION}_linux_amd64.tar.gz:/tmp/gosec.tar.gz:GOSEC_SHA" \
            "GITLEAKS_VERSION:gitleaks_\${GITLEAKS_VERSION}_linux_x64.tar.gz:/tmp/gitleaks.tar.gz:GITLEAKS_SHA" \
            "TRIVY_VERSION:trivy_\${TRIVY_VERSION}_Linux-64bit.tar.gz:/tmp/trivy.tar.gz:TRIVY_SHA"; do
  ver_var="${pair%%:*}"
  rest="${pair#*:}"
  url_frag="${rest%%:*}"
  rest="${rest#*:}"
  tmp_path="${rest%%:*}"
  sha_var="${rest##*:}"
  ver="$(workflow_env_value "$ver_var")"
  sha="$(workflow_env_value "$sha_var")"
  # The download URL references the version var; the check line pipes
  # the hash var and the same /tmp path into sha256sum --check -.
  if grep -q "releases/download/v\${${ver_var}}/${url_frag}" "$WORKFLOW" \
     && grep -q "echo \"\${${sha_var}}  ${tmp_path}\" | sha256sum --check -" "$WORKFLOW"; then
    pass "${sha_var} check line stays wired to the ${ver_var} download (${ver})"
  else
    fail "${sha_var} check line stays wired to the ${ver_var} download" \
      "the Install test tools step no longer pairs the ${url_frag} download with 'echo \"\${${sha_var}}  ${tmp_path}\" | sha256sum --check -'; an unwired checksum is the 65-char-TRIVY_SHA failure mode again (issue #26105)"
  fi
done

# --- 5. The workflow's python-version stays compatible with the requirements ------

WF_PY="$(sed -n "s/^[[:space:]]*python-version:[[:space:]]*['\"]\?\([0-9][0-9.]*\)['\"]\?\$/\1/p" "$WORKFLOW" | head -1)"
WF_PY_MINOR="$(echo "${WF_PY:-3.11}" | cut -d. -f2)"

# Frozen requires_python floors for every version pinned in
# requirements-nightly.txt, read from the downloaded wheels' METADATA
# on 2026-12-20 at the semgrep==1.189.0 regeneration (issue #26105).
# "<none>" = no floor (any Python 3). Only floors that exclude the
# workflow's Python matter; a new or bumped pin without a row here
# fails test 5c so the floor gets read before the nightly does.
REQ_FLOORS='
annotated-types=10
anyio=10
attrs=9
boltons=none
bracex=11
certifi=7
cffi=10
charset-normalizer=7
click=10
click-option-group=7
colorama=none
cryptography=9
exceptiongroup=7
face=10
glom=none
googleapis-common-protos=10
h11=8
httpcore=8
httpx=10
httpx-sse=9
idna=10
jsonschema=9
jsonschema-specifications=9
markdown-it-py=10
mcp=10
mdurl=7
opentelemetry-api=10
opentelemetry-exporter-http-transport=10
opentelemetry-exporter-otlp-common=10
opentelemetry-exporter-otlp-proto-common=10
opentelemetry-exporter-otlp-proto-http=10
opentelemetry-instrumentation=10
opentelemetry-instrumentation-logging=10
opentelemetry-instrumentation-requests=10
opentelemetry-instrumentation-threading=10
opentelemetry-proto=10
opentelemetry-sdk=10
opentelemetry-semantic-conventions=10
opentelemetry-util-http=10
packaging=10
peewee=none
protobuf=10
pycparser=11
pydantic=10
pydantic-core=10
pydantic-settings=11
pygments=9
pyjwt=9
python-dotenv=10
python-multipart=11
referencing=10
requests=10
rich=9
rpds-py=11
ruamel-yaml=9
semantic-version=none
semgrep=10
sse-starlette=11
starlette=11
structlog=10
tomli=8
typing-extensions=9
typing-inspection=10
urllib3=10
uvicorn=11
wcmatch=8
wrapt=9
'

# 5a. The workflow still pins a python-version at all.
if [ -n "$WF_PY" ]; then
  pass "workflow pins python-version ${WF_PY}"
else
  fail "workflow pins a python-version" \
    "nightly-test-suite.yml no longer sets python-version; the runner's default Python then decides whether the hashed requirements resolve, which is how the deprecated==3.0.1 / 3.11 pair failed silently for months (issue #26105)"
fi

# 5b. Every requirements pin has a floor row (a new pin must add one).
missing_rows=""
while IFS= read -r line; do
  case "$line" in ''|'#'*|*--hash*|*'#'*) continue ;; esac
  case "$line" in *=*) ;; *) continue ;; esac
  pkg="$(echo "$line" | sed 's/==.*//' | tr '[:upper:]' '[:lower:]')"
  if ! echo "$REQ_FLOORS" | grep -q "^${pkg}="; then
    missing_rows="${missing_rows} ${pkg}"
  fi
done < "$REQS"
if [ -z "$missing_rows" ]; then
  pass "every requirements-nightly.txt pin has a requires-python floor row here"
else
  fail "every requirements-nightly.txt pin has a requires-python floor row here" \
    "no floor row for:${missing_rows}; read the pinned version's requires_python from its PyPI metadata and add 'pkg=<minor>' (or 'pkg=none') to the frozen table in this suite, so the workflow-Python compatibility check stays complete (issue #26105)"
fi

# 5c. No pinned package's floor excludes the workflow's Python.
# (The live failure: deprecated==3.0.1 requires >=3.12, workflow 3.11.)
incompatible=""
while IFS= read -r line; do
  case "$line" in ''|'#'*|*--hash*|*'#'*) continue ;; esac
  case "$line" in *=*) ;; *) continue ;; esac
  pkg="$(echo "$line" | sed 's/==.*//' | tr '[:upper:]' '[:lower:]')"
  floor="$(echo "$REQ_FLOORS" | grep "^${pkg}=" | cut -d= -f2)"
  [ "$floor" = "none" ] && continue
  if [ -n "$WF_PY_MINOR" ] && [ "$floor" -gt "$WF_PY_MINOR" ] 2>/dev/null; then
    incompatible="${incompatible} ${pkg} (floor 3.${floor} > workflow ${WF_PY})"
  fi
done < "$REQS"
if [ -z "$incompatible" ]; then
  pass "no requirements pin excludes the workflow's python ${WF_PY}"
else
  fail "no requirements pin excludes the workflow's python ${WF_PY}" \
    "incompatible pins:${incompatible}; pip fails with 'No matching distribution found' before installing semgrep, the ts-sast-test.sh fallback installs an unpinned semgrep instead, and the hashed-requirements pinning is dead (issue #26105: the deprecated==3.0.1 / 3.11 pair)"
fi

# --- 6. gosec-test.sh rechecks its scanner after install ---------------------------

# The dead-probe class: gosec-test.sh derives its exit code solely from
# the parsed report JSON; if gosec never ran (install failed, binary
# still missing), HIGH_COUNT stays 0 and the script exits 0. The
# post-install recheck (the shape secret-scan-test.sh already carries)
# turns a missing scanner into exit 1.
if grep -q 'if ! command -v gosec &>/dev/null; then' "$GOSEC_SH" \
   && grep -q 'gosec installation failed' "$GOSEC_SH" \
   && grep -q 'command -v gosec &>/dev/null' "$GOSEC_SH"; then
  pass "gosec-test.sh rechecks command -v gosec after install and exits 1 when missing"
else
  fail "gosec-test.sh rechecks command -v gosec after install and exits 1 when missing" \
    "gosec-test.sh installs gosec but never re-verifies the binary exists; a failed install leaves the scan unrun, the report absent, and the suite exits 0 as a pass (issue #26105's dead-probe half)"
fi

# --- 7. ts-sast-test.sh rechecks its scanner after install -------------------------

if grep -q 'if ! command -v semgrep &>/dev/null; then' "$TS_SAST_SH" \
   && grep -q 'semgrep installation failed' "$TS_SAST_SH"; then
  pass "ts-sast-test.sh rechecks command -v semgrep after install and exits 1 when missing"
else
  fail "ts-sast-test.sh rechecks command -v semgrep after install and exits 1 when missing" \
    "ts-sast-test.sh tries brew then 'pip3 install semgrep==1.160.0 2>/dev/null' with no post-install recheck; when both fail the 'semgrep scan' line exits 127, REPORT_JSON is never created, every parsed count defaults to 0, and the suite exits 0 printing 'No security issues found' (issue #26105's dead-probe half)"
fi

# --- 8. secret-scan-test.sh keeps the reference recheck shape ----------------------

if grep -q 'gitleaks installation failed' "$SECRET_SCAN_SH"; then
  pass "secret-scan-test.sh keeps its post-install gitleaks recheck (the reference shape)"
else
  fail "secret-scan-test.sh keeps its post-install gitleaks recheck" \
    "secret-scan-test.sh's 'if ! command -v gitleaks' post-install recheck (exit 1 on a missing binary) was removed; it is the in-repo reference shape the gosec/ts-sast rechecks copy (issue #26105)"
fi

# --- 9. INVERSION: the fallback versions stay recorded ------------------------------

# The fallback version inside each test script is what actually scans
# the tree today (the workflow pins never pass), so an unrecorded bump
# is an unreviewed scanner change. These pins make the bump visible.
pin_script_version() {
  local script="$1" pattern="$2" label="$3"
  if grep -q "$pattern" "$script"; then
    pass "fallback version recorded: ${label}"
  else
    fail "fallback version recorded: ${label}" \
      "${script} no longer matches '${pattern}'; the fallback install changed, which changes what actually scans the tree every night - update this pin in the same PR so the change is reviewed (issue #26105)"
  fi
}

pin_script_version "$GOSEC_SH" 'go install github.com/securego/gosec/v2/cmd/gosec@v2.25.0' 'gosec-test.sh gosec v2.25.0'
pin_script_version "$TS_SAST_SH" 'pip3 install semgrep==1.160.0' 'ts-sast-test.sh semgrep 1.160.0'
pin_script_version "$SECRET_SCAN_SH" 'go install github.com/zricethezav/gitleaks/v8@v8.30.1' 'secret-scan-test.sh gitleaks v8.30.1'

# --- 11. Every semgrep direct dep is pinned (issue #26155) -------------------------
#
# semgrep==1.186.0's published requires_dist (read from PyPI metadata,
# 2026-12-19). The file exists to install semgrep and nothing else, so
# every name semgrep requires must appear as a pin - the previous file
# was missing eight of them (mcp, opentelemetry-instrumentation-
# threading, pyjwt, ruamel.yaml.clib, semantic-version, structlog, and
# the otel exporter pair), which is the first wall --require-hashes
# hits. A semgrep version bump changes this list: update it in the same
# PR as the pin regeneration (read the new version's requires_dist).
SEMGREP_DIRECT_DEPS='
attrs
boltons
certifi
click-option-group
click
colorama
exceptiongroup
glom
jsonschema
mcp
opentelemetry-api
opentelemetry-sdk
opentelemetry-exporter-otlp-proto-http
opentelemetry-instrumentation-logging
opentelemetry-instrumentation-requests
opentelemetry-instrumentation-threading
packaging
peewee
pyjwt
requests
rich
ruamel-yaml
semantic-version
structlog
tomli
typing-extensions
urllib3
wcmatch
'

req_pin_names() {
  sed -n 's/^\([a-zA-Z0-9_.-]\+\)==.*/\1/p' "$REQS" | tr '[:upper:]' '[:lower:]' | tr '_' '-'
}

missing_deps=""
while IFS= read -r dep; do
  [ -z "$dep" ] && continue
  if ! req_pin_names | grep -qx "$dep"; then
    missing_deps="${missing_deps} ${dep}"
  fi
done <<< "$SEMGREP_DIRECT_DEPS"
if [ -z "$missing_deps" ]; then
  pass "requirements-nightly.txt pins every semgrep direct dep by name"
else
  fail "requirements-nightly.txt pins every semgrep direct dep by name" \
    "no pin for:${missing_deps}; semgrep's published metadata requires these, and --require-hashes rejects an unpinned transitive, so the nightly install fails and ts-sast scans on the unpinned fallback (issue #26155). Read semgrep's requires_dist from PyPI and regenerate the file"
fi

# --- 12. The semgrep-constrained pins sit inside semgrep's ranges (issue #26155) ---
#
# Frozen ranges from semgrep==1.189.0's published metadata (the seven
# packages whose one-at-a-time dependabot bumps pushed the file out of
# resolution; 1.186.0 carried the same seven, 1.189.0 narrowed click
# to ~=8.4.2 and jsonschema to ~=4.25.1, both still inside these
# patterns). Each row: name=allowed-version-set (bash case pattern).
# A pin outside its range fails here; a semgrep bump that changes a
# range must update this table in the same PR.
SEMGREP_CONSTRAINTS='
boltons:21.*
click:8.4.*
exceptiongroup:1.2.*
jsonschema:4.25.*
peewee:3.*
tomli:2.4.*
wcmatch:8.*
'

constraints_fail=""
while IFS= read -r row; do
  [ -z "$row" ] && continue
  name="${row%%:*}"
  pattern="${row#*:}"
  pinned="$(sed -n "s/^${name}==\([^ \\]*\).*/\1/p" "$REQS" | head -1)"
  if [ -z "$pinned" ]; then
    constraints_fail="${constraints_fail} ${name}(unpinned)"
  elif ! case "$pinned" in $pattern) true ;; *) false ;; esac; then
    constraints_fail="${constraints_fail} ${name}==${pinned}(outside ${pattern})"
  fi
done <<< "$SEMGREP_CONSTRAINTS"
if [ -z "$constraints_fail" ]; then
  pass "semgrep-constrained pins sit inside semgrep's declared ranges"
else
  fail "semgrep-constrained pins sit inside semgrep's declared ranges" \
    "drifted:${constraints_fail}; a single-package dependabot bump outside semgrep's own range makes the whole file unresolvable under --require-hashes, and the nightly swallows it with a warning while ts-sast scans on the unpinned fallback (issue #26155). Regenerate the file from semgrep==<version> instead of bumping one pin"
fi

# --- 13. Pin-line shape and count floor (issue #26155) -----------------------------

PIN_COUNT="$(sed -n 's/^\([a-zA-Z0-9_.-]\+\)==.*/\1/p' "$REQS" | wc -l | tr -d ' ')"
BAD_LINES="$(grep -nE '^[a-zA-Z0-9_.-]+==' "$REQS" | grep -vEc '^[0-9]+:[a-zA-Z0-9_.-]+==[^ \]+ \\')"
HASHLESS=0
while IFS= read -r pin_line_no; do
  [ -z "$pin_line_no" ] && continue
  next_line="$(sed -n "$((pin_line_no + 1))p" "$REQS")"
  echo "$next_line" | grep -qE '^    --hash=sha256:[0-9a-f]{64}' || HASHLESS=1
done < <(grep -nE '^[a-zA-Z0-9_.-]+==' "$REQS" | cut -d: -f1)

# The floor from the 2026-12-19 regeneration (67 pins, issue #26155).
PIN_FLOOR=67
if [ "$PIN_COUNT" -ge "$PIN_FLOOR" ] && [ "$BAD_LINES" -eq 0 ] && [ "$HASHLESS" -eq 0 ]; then
  pass "every pin line is name==version with a 64-hex hash (${PIN_COUNT} pins, floor ${PIN_FLOOR})"
else
  fail "every pin line is name==version with a 64-hex hash" \
    "pin count ${PIN_COUNT} (floor ${PIN_FLOOR}), malformed pin lines: ${BAD_LINES}, pins without a following 64-hex --hash line: ${HASHLESS}; the file lost coherence once before while keeping its shape (issue #26155) - regenerate it from semgrep==<version> rather than hand-editing pins"
fi

# --- 14. The dependabot config ignores wcmatch while semgrep pins it (issue #26175) -
#
# Two wcmatch ReDoS advisories are open on the 8.x line: GHSA-53pm-wgxf-c6qf
# fixes only in wcmatch 11.2 and GHSA-5fhc-4v76-7q52 (alert #97, the GLOBSTAR
# remaining case of the first) fixes only in 13.0.0, but every semgrep
# release through 1.190.0 declares wcmatch~=8.3, so a dependabot
# bump above 8.x can never pass section 12's guard: it makes
# requirements-nightly.txt unresolvable under --require-hashes. The
# /.github pip section of .github/dependabot.yml therefore carries an
# ignore entry for wcmatch so the alert-driven PR stops re-arriving
# weekly (PR #26159 was the first). This pin holds the ignore in place
# until a semgrep release admits wcmatch 13.0.0+; at that point drop the
# ignore, regenerate the file from that semgrep, and update this pin and
# section 12's SEMGREP_CONSTRAINTS row in the same PR.
DEPENDABOT_YML="${REPO_ROOT}/.github/dependabot.yml"
PIP_SECTION="$(awk '/^  directory: \/\.github$/,0' "$DEPENDABOT_YML" 2>/dev/null)"
if echo "$PIP_SECTION" | grep -q 'package-ecosystem: pip' && echo "$PIP_SECTION" | grep -q 'dependency-name: "wcmatch"'; then
  pass "dependabot ignores wcmatch while semgrep holds it at ~=8.3"
else
  fail "dependabot ignores wcmatch while semgrep holds it at ~=8.3" \
    "the /.github pip section no longer ignores wcmatch; dependabot will reopen the structurally unresolvable bump (GHSA-53pm-wgxf-c6qf fixes in 11.2, GHSA-5fhc-4v76-7q52 in 13.0.0, and semgrep through 1.190.0 declares ~=8.3) and it fails section 12's guard every Monday. Re-add the ignore, or if a semgrep release now admits wcmatch 13.0.0+, regenerate requirements-nightly.txt from it and update this pin and the SEMGREP_CONSTRAINTS row in the same PR (issue #26175)"
fi

# --- 15. The exact-pinned and family-constrained pins sit at their pinned-set versions (issue #26205) ---
#
# Sections 11-12 guard name-presence and the seven range-constrained
# packages, but a pinned set is also held together by exact ==
# constraints and family pins that those two shapes cannot see: on
# 2026-12-20, four dependabot bumps merged in six hours (mcp 1.29.0 ->
# 1.30.0, wrapt 1.17.3 -> 2.5.2, opentelemetry-semantic-conventions
# 0.58b0 -> 0.67b1, opentelemetry-instrumentation-requests 0.58b0 ->
# 0.67b1, PRs #26158/#26186/#26183/#26194) and every one of them passed
# this suite green on its own PR - then made requirements-nightly.txt
# unresolvable (pip: ResolutionImpossible) so the Dec 20 nightly's
# semgrep install failed and ts-sast scanned on the 1.160.0 unpinned
# fallback again. The constraints at the semgrep==1.189.0
# regeneration (read from the resolved wheels' METADATA, 2026-12-20):
#
#   semgrep==1.189.0 declares mcp==1.29.0 (exact)
#   opentelemetry-sdk==1.45.3 declares opentelemetry-api==1.45.3 and
#     opentelemetry-semantic-conventions==0.66b3 (exact)
#   opentelemetry-instrumentation-requests==0.66b3 declares
#     opentelemetry-instrumentation==0.66b3,
#     opentelemetry-semantic-conventions==0.66b3 and
#     opentelemetry-util-http==0.66b3 (exact family)
#   opentelemetry-exporter-otlp-proto-http==1.45.3 declares the
#     exporter trio and proto at its own versions (exact family)
#   opentelemetry-instrumentation==0.66b3 declares wrapt<3.0.0
#     (family ceiling; 2.5.2 resolves, 3.x cannot)
#
# Each row: name=allowed-version-set (bash case pattern), read from the
# same published metadata the regeneration used. A pin outside its set
# fails here; a semgrep bump that moves any of these must update this
# table in the same PR as the regeneration.
PINNED_SET_CONSTRAINTS='
mcp:1.29.0
opentelemetry-semantic-conventions:0.66b3
opentelemetry-instrumentation:0.66b3
opentelemetry-instrumentation-requests:0.66b3
opentelemetry-instrumentation-threading:0.66b3
opentelemetry-instrumentation-logging:0.66b3
opentelemetry-util-http:0.66b3
opentelemetry-exporter-http-transport:0.66b3
opentelemetry-exporter-otlp-common:0.66b3
opentelemetry-api:1.45.3
opentelemetry-sdk:1.45.3
opentelemetry-exporter-otlp-proto-common:1.45.3
opentelemetry-exporter-otlp-proto-http:1.45.3
opentelemetry-proto:1.45.3
wrapt:[12].*
'

set_fail=""
while IFS= read -r row; do
  [ -z "$row" ] && continue
  name="${row%%:*}"
  pattern="${row#*:}"
  pinned="$(sed -n "s/^${name}==\([^ \\]*\).*/\1/p" "$REQS" | head -1)"
  if [ -z "$pinned" ]; then
    set_fail="${set_fail} ${name}(unpinned)"
  elif ! case "$pinned" in $pattern) true ;; *) false ;; esac; then
    set_fail="${set_fail} ${name}==${pinned}(outside ${pattern})"
  fi
done <<< "$PINNED_SET_CONSTRAINTS"
if [ -z "$set_fail" ]; then
  pass "exact-pinned and family-constrained pins sit inside their pinned set"
else
  fail "exact-pinned and family-constrained pins sit inside their pinned set" \
    "drifted:${set_fail}; each of these is a package another pin holds to an exact version or family range (semgrep 1.189.0 pins mcp==1.29.0; the otel 1.45.3/0.66b3 family pins its semantic-conventions, instrumentation, exporter and proto set; opentelemetry-instrumentation 0.66b3 requires wrapt<3.0.0), so a single-package dependabot bump makes the whole file unresolvable under --require-hashes while this suite stays green (issue #26205: four such bumps merged on 2026-12-20 and every one passed). Regenerate the file from semgrep==<version> instead of bumping one pin"
fi

# --- 16. Dependabot ignores the packages whose bumps can never resolve (issue #26205) ---
#
# The names that broke the set on 2026-12-20 are structurally
# unresolvable one-package bumps while semgrep==1.189.0 and the otel
# 1.45.3/0.66b3 family hold their pins - the wcmatch shape of section
# 14. The /.github pip section of .github/dependabot.yml therefore
# carries an ignore entry for each, so the weekly dependabot run stops
# reopening a PR that can only fail (each reopen merges green under
# sections 11-13 and reddens the nightly, which is exactly how the
# 2026-12-20 break landed). Issue #26240 added the second wave: the
# otel trio opentelemetry-instrumentation-threading, opentelemetry-api
# and opentelemetry-exporter-otlp-proto-common, plus the semgrep-range
# pair boltons and click - same shape, five more red PRs occupying the
# pip section's five-slot open-PR limit. Issue #26240's third wave
# added the remaining five names the 1.186.0-era set held (PRs
# #26258-#26262, opened 16:59Z one minute after the second wave's
# ignores merged). The 2026-12-20 regeneration to semgrep==1.189.0
# (PR #26268 merged the version bump without the file, leaving the
# 1.186.0 wheel hash under a 1.189.0 pin) moved the family anchors but
# kept every name pinned to an exact version or family range, and
# added three new exact-pinned siblings (opentelemetry-instrumentation
# -logging, opentelemetry-exporter-http-transport,
# opentelemetry-exporter-otlp-common). The fourth wave is jsonschema
# (PR #26266, 4.25.1 -> 4.26.0: semgrep 1.189.0 pins ~=4.25.1, so the
# bump can never resolve and has no ignore entry until now). Drop an
# entry only when regenerating from a semgrep whose metadata admits
# the newer version, updating sections 12 and 15 in the same PR.
PIP_SECTION="$(awk '/^  directory: \/\.github$/,0' "$DEPENDABOT_YML" 2>/dev/null)"
missing_ignores=""
for dep in mcp wrapt opentelemetry-semantic-conventions opentelemetry-instrumentation-requests exceptiongroup opentelemetry-exporter-otlp-proto-http opentelemetry-proto opentelemetry-instrumentation-threading opentelemetry-api boltons click opentelemetry-exporter-otlp-proto-common peewee tomli opentelemetry-util-http opentelemetry-instrumentation opentelemetry-sdk jsonschema opentelemetry-instrumentation-logging opentelemetry-exporter-http-transport opentelemetry-exporter-otlp-common; do
  if echo "$PIP_SECTION" | grep -q "dependency-name: \"${dep}\""; then
    continue
  fi
  missing_ignores="${missing_ignores} ${dep}"
done
if [ -z "$missing_ignores" ]; then
  pass "dependabot ignores the pins another pin holds to an exact version or family"
else
  fail "dependabot ignores the pins another pin holds to an exact version or family" \
    "no ignore entry for:${missing_ignores}; while semgrep==1.189.0 pins mcp==1.29.0, exceptiongroup~=1.2.0, boltons~=21.0, click~=8.4.2 and jsonschema~=4.25.1, and the otel 1.45.3/0.66b3 family pins its set (wrapt<3.0.0, the exporter/proto 1.45.3 pair, opentelemetry-api and the instrumentation 0.66b3 set included), a dependabot bump of any of these makes requirements-nightly.txt unresolvable, passes sections 11-13 green on its own PR, and reddens the nightly's semgrep install (issues #26205/#26211/#26240: five bumps merged and eight more arrived red on 2026-12-20, #26191/#26212/#26213/#26231/#26233/#26234/#26235/#26236; the fourth wave jsonschema PR #26266 arrived 17:50Z the same day). Add the ignore entries, or regenerate from a semgrep whose metadata admits the newer versions and update sections 12 and 15 in the same PR"
fi

# --- 17. Dependabot ignores go.opentelemetry.io/otel/trace while go.mod's replace block holds the family (issue #26273) ---
#
# The go.mod replace block (the CVE-remediation pins from issue #22339,
# extended by #23910) pins four of the five direct otel requires to
# v1.47.0 - core, sdk, otlptrace and otlptracehttp - but otel/trace has
# no replace entry. Dependabot's weekly go_modules update job therefore
# keeps proposing trace v1.48.0, and its resolution dies with
# dependency_file_not_resolvable: trace v1.48.0's auto.go imports
# go.opentelemetry.io/otel/semconv/v1.45.0, which only the otel core
# v1.48.0 tree provides, while the replace holds core at v1.47.0 (its
# tree stops at semconv v1.43.0). Every go_modules update run since
# 2026-12-14 has failed on this one dependency (seven runs: 49308519223
# plus the six on 2026-12-20). The Go-side twin of the pip sections'
# wcmatch shape: a single-package bump another pin makes
# unresolvable. The gomod section of .github/dependabot.yml carries an
# ignore entry so the update job stops dying on it. Drop the ignore
# only when the replace block moves the whole otel family past 1.47.0
# (all five requires plus the four replaces in one PR) - then a trace
# proposal resolves again and the weekly bump is wanted.
GOMOD_SECTION="$(awk 'BEGIN{RS="- commit-message:"} /package-ecosystem: gomod/' "$DEPENDABOT_YML" 2>/dev/null)"
GO_MOD="${REPO_ROOT}/go.mod"
# The replace block's own removal condition ("once a newer
# k8s.io/apiextensions-apiserver release upgrades them transitively")
# was met by the k8s.io 0.38.0 set (PR #26645): the whole otel family
# moved to 1.48.0, the four replaces dropped, and the ignore entry
# dropped in the same PR. So the suite pins BOTH states rather than
# one: either the transitional shape (replace block present, trace
# require held at 1.47.0, ignore entry present), or the terminal
# shape (no otel replaces left, all five direct otel requires past
# 1.47.0, no otel ignore entries left). What fails is the middle:
# replaces dropped but requires still at 1.47.0 (a trace-only bump
# then dies dependency_file_not_resolvable again), or requires moved
# but the ignore left behind (the weekly job would keep suppressing
# the very bump the move was for - and Dependabot's schema rejects a
# bare ignore: key, so an emptied one left dangling fails every
# ecosystem in the repo, not just gomod).
OTEL_REPLACES_LEFT="$(grep -cE '^[[:space:]]*go\.opentelemetry\.io/otel[^ ]* => ' "$GO_MOD" 2>/dev/null || true)"
OTEL_REQUIRE_TRACE="$(grep -E '^[[:space:]]*go\.opentelemetry\.io/otel/trace v[0-9.]+$' "$GO_MOD" 2>/dev/null | tail -1 | awk '{print $2}')"
OTEL_IGNORES_LEFT="$(echo "$GOMOD_SECTION" | grep -c 'go.opentelemetry.io/otel' || true)"
# Transitional state: replace block holds the family, ignore entry suppresses
# the un-resolvable trace-only bump (issue #26273's original shape).
if [ "$OTEL_REPLACES_LEFT" -gt 0 ]; then
  if echo "$GOMOD_SECTION" | grep -q 'dependency-name: "go.opentelemetry.io/otel/trace"' \
    && [ "$OTEL_REQUIRE_TRACE" = "v1.47.0" ]; then
    pass "dependabot ignores otel/trace while the go.mod replace block holds the otel family at 1.47.0"
  else
    fail "dependabot ignores otel/trace while the go.mod replace block holds the otel family at 1.47.0" \
      "the gomod section no longer ignores go.opentelemetry.io/otel/trace (or go.mod's require for it is no longer v1.47.0); while the replace block pins otel core, sdk, otlptrace and otlptracehttp to 1.47.0, a trace-only bump can never resolve (trace v1.48.0 imports semconv/v1.45.0, which only core v1.48.0 provides), and the weekly go_modules update job fails dependency_file_not_resolvable on it - every run since 2026-12-14 (issue #26273). Re-add the ignore, or move the whole otel family past 1.47.0 in one PR (all five requires plus the four replaces) and drop the ignore in the same PR"
  fi
else
  # Terminal state: replaces gone, so every direct otel require must be past
  # 1.47.0 and no otel ignore entry may remain.
  OTEL_DIRECT_REQUIRES="$(grep -E '^[[:space:]]*go\.opentelemetry\.io/otel[^ ]* v[0-9.]+$' "$GO_MOD" 2>/dev/null | awk '{print $2}' | sort -u)"
  if [ -z "$OTEL_DIRECT_REQUIRES" ]; then
    fail "otel family moved past the #22339 replace block in one piece" \
      "the replace directives are gone from go.mod but no direct go.opentelemetry.io/otel requires remain; a partial move (replaces dropped without the family bump) makes a trace-only bump die dependency_file_not_resolvable again (issue #26273). Move all five requires plus the four replaces in one PR, or restore the replace block"
  elif printf '%s\n' "$OTEL_DIRECT_REQUIRES" | grep -q '^v1\.47\.0$'; then
    fail "otel family moved past the #22339 replace block in one piece" \
      "the replace directives are gone but a direct otel require still sits at v1.47.0; with no replace holding the rest of the family back, a dependabot trace bump resolves past core and the weekly go_modules job dies dependency_file_not_resolvable on the mixed set (issue #26273). Move all five requires plus the four replaces in one PR, or restore the replace block"
  elif [ "$OTEL_IGNORES_LEFT" -gt 0 ]; then
    fail "otel family moved past the #22339 replace block in one piece" \
      "the otel requires are past 1.47.0 but the gomod section still carries an otel ignore entry; the ignore now suppresses the very family bump the replace removal was for (and a bare emptied ignore: key fails Dependabot's schema, taking every ecosystem down with gomod). Drop the ignore entries with the replace block in the same PR (issue #26273)"
  else
    pass "otel family moved past the #22339 replace block in one piece"
  fi
fi

summary
