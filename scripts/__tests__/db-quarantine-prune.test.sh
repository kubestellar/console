#!/bin/bash
# scripts/__tests__/db-quarantine-prune.test.sh
#
# Behavior + drift tests for the db-restore init container's quarantine
# retention (console#25422).
#
# Why: quarantine_corrupt_db() in the db-restore init container renames a
# corrupt SQLite DB to ${DB_PATH}.corrupt.<timestamp> on the SAME data PVC
# as the live DB, and nothing bounded that set. On the vllm-d deployment
# 19 snapshots accumulated between 2026-08-14 and 2026-12-02 totaling
# 1054MB on a 1Gi PVC (98% of the volume; live DB files were ~19.6MB).
# The filled volume is what broke every deploy: kc-watcher's
# PrepareRuntime/WriteRuntimeInfo writes ./data/kc-watcher-runtime-* and
# failed with "disk quota exceeded", cmd/watcher exited 1 BEFORE binding
# :8080, so the startup probe never passed and the deployment
# crash-looped on every image including previously-green ones (runs
# 47728257257, 47736385298, 47748556597, 47750325424, 47755157088,
# 47765339424, 47767487307; the crash-log reader's df -h /app/data in
# 47767487307 shows "1.0G 1.0G 0 100%").
#
# The fix under test: prune_quarantined_dbs() keeps only the newest
# $QUARANTINE_RETENTION snapshots and runs unconditionally at
# init-container start, BEFORE the healthy-DB early exit — the PVC must
# be reclaimed on every restart, not only when the current DB is corrupt
# (the #25422 volume filled while a valid DB existed).
#
# Tests:
#   1.  Prune fires when snapshots exceed retention and keeps the NEWEST
#       (ls -1t order, same convention as the backup cronjob's prune).
#   2.  Prune runs BEFORE the healthy-DB "skipping restore" early exit
#       (the exact #25422 shape: volume full, DB healthy).
#   3.  At-or-below retention, prune is a no-op (no deletion, no output).
#   4.  Zero snapshots: prune is a no-op (fresh volume).
#   5.  Drift: both the Helm template and the kustomize base define
#       prune_quarantined_dbs and call it before the DB check.
#   6.  Drift: the Helm template wires QUARANTINE_RETENTION from
#       .Values.database.quarantineRetentionCount, and values.yaml
#       defines it (default 3).
#   7.  Drift: the kustomize base pins the same default (3), so the two
#       deployment paths cannot drift apart silently.
#   8.  Negative control: a fixture run WITHOUT the prune call leaves
#       all snapshots in place — proving the suite detects the
#       regression it pins (mutation-verified shape, same as
#       issue-labels.test.sh).
#
# The behavior tests extract the embedded init-container script from the
# committed manifests, substitute the template variables and paths for a
# sandbox, and run it there; the real tree is never mutated and no
# cluster, helm, or sqlite3 binary is required (sqlite3 is stubbed on
# PATH where a "healthy DB" verdict is needed).
#
# Usage:
#   bash scripts/__tests__/db-quarantine-prune.test.sh
#
# Requirements: bash, coreutils (mktemp/ls/stat), sed, awk, grep. No
# network. Same minimal built-in harness as the neighboring *.test.sh
# suites.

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
HELM_DEPLOYMENT="${REPO_ROOT}/deploy/helm/kubestellar-console/templates/deployment.yaml"
HELM_VALUES="${REPO_ROOT}/deploy/helm/kubestellar-console/values.yaml"
KUSTOMIZE_DEPLOYMENT="${REPO_ROOT}/deploy/kustomize/base/deployment.yaml"

for f in "$HELM_DEPLOYMENT" "$HELM_VALUES" "$KUSTOMIZE_DEPLOYMENT"; do
  if [ ! -f "$f" ]; then
    echo "db-quarantine-prune: missing file under test: $f" >&2
    exit 1
  fi
done

# ============================================================================
# Script extraction
# ============================================================================

# extract_init_script <manifest> <sandbox> <retention>:
# pull the embedded db-restore script (DB_PATH= .. Restore complete) out
# of a manifest, substitute the template variables with concrete sandbox
# paths and the given retention, and write it to
# <sandbox>/script.sh. The script's own indentation comes along; POSIX
# sh accepts it.
extract_init_script() {
  local manifest="$1" sandbox="$2" retention="$3"
  awk '/DB_PATH=/{flag=1} flag{print} /Restore complete/{if(flag) exit}' "$manifest" \
    | sed -e "s|{{ \.Values\.database\.sqlitePath }}|${sandbox}/data/console.db|" \
          -e "s|{{ \.Values\.backup\.directory }}|${sandbox}/backups|" \
          -e "s|{{ \.Values\.database\.quarantineRetentionCount }}|${retention}|" \
    > "${sandbox}/script.sh"
}

# make_snapshots <data_dir> <count>: create <count> fake quarantine
# snapshots with lexicographically increasing timestamps (ls -1t treats
# the newest-named as newest).
make_snapshots() {
  local data_dir="$1" count="$2" i stamp
  # Zero-padded day-of-month keeps name order == timestamp order
  # (20260901 < ... < 20260909).
  for i in $(seq -f "%02g" 1 "$count"); do
    stamp="202609${i}0000"
    echo "fake-db-${i}" > "${data_dir}/console.db.corrupt.${stamp}-000000"
    # Deterministic mtime matching the timestamp in the name, so ls -1t
    # ordering (mtime, newest first) equals name ordering; a fast test
    # loop otherwise leaves all mtimes equal and the prune order
    # undefined (ties fall back to reversed name order).
    touch -t "${stamp}.00" "${data_dir}/console.db.corrupt.${stamp}-000000" 2>/dev/null || true
  done
}

# corrupt_snapshot_names <data_dir>: sorted snapshot basenames present.
snapshot_names() {
  ls -1 "$1" 2>/dev/null | grep -E 'console\.db\.corrupt\.' | sort
}

remaining_count() {
  ls -1 "$1" 2>/dev/null | grep -cE 'console\.db\.corrupt\.' || true
}

# stub_sqlite3 <sandbox>: place a sqlite3 stub on a sandbox PATH that
# reports every file healthy (PRAGMA quick_check -> ok). Used where a
# "healthy DB" verdict is required; a real sqlite3 is NOT a requirement
# of this suite.
stub_sqlite3() {
  local sandbox="$1"
  mkdir -p "${sandbox}/bin"
  printf '#!/bin/sh\necho ok\nexit 0\n' > "${sandbox}/bin/sqlite3"
  chmod +x "${sandbox}/bin/sqlite3"
}

echo "db-quarantine-prune: db-restore init container quarantine retention"

# ============================================================================
# 1. Prune fires above retention and keeps the NEWEST snapshots
# ============================================================================

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

extract_init_script "$HELM_DEPLOYMENT" "$WORK" 3
mkdir -p "$WORK/data" "$WORK/backups"
make_snapshots "$WORK/data" 5
# No live DB: restore path runs after the prune; sqlite3 absent means
# is_valid_sqlite fails, the (missing) DB is not quarantined, and the
# script exits 0 after finding no backups.
( cd "$WORK" && sh "$WORK/script.sh" ) > "$WORK/out1.txt" 2>&1
RC1=$?

if [ "$RC1" -eq 0 ] && [ "$(remaining_count "$WORK/data")" = "3" ]; then
  KEPT=$(snapshot_names "$WORK/data" | tr '\n' ' ')
  if echo "$KEPT" | grep -q "20260903" && echo "$KEPT" | grep -q "20260905" \
     && ! echo "$KEPT" | grep -q "20260901"; then
    pass "prune keeps the 3 NEWEST of 5 snapshots (oldest pruned first)"
  else
    fail "prune keeps the 3 NEWEST of 5 snapshots (oldest pruned first)" \
      "kept set is '${KEPT}' — expected 20260903, 20260904, 20260905; prune must order by ls -1t (newest first) like the backup cronjob"
  fi
else
  fail "prune keeps the 3 NEWEST of 5 snapshots (oldest pruned first)" \
    "script exited ${RC1} with $(remaining_count "$WORK/data") snapshots remaining (expected exit 0, 3 remaining); output: $(tr '\n' ';' < "$WORK/out1.txt")"
fi

# ============================================================================
# 2. Prune runs BEFORE the healthy-DB early exit (the #25422 shape)
# ============================================================================

WORK2=$(mktemp -d)

extract_init_script "$HELM_DEPLOYMENT" "$WORK2" 3
mkdir -p "$WORK2/data" "$WORK2/backups"
# Healthy DB larger than MIN_DATA_SIZE whose quick_check passes via the
# stub: the script takes the "skipping restore" early exit at the DB
# check — the prune must already have run by then.
python3 -c "open('$WORK2/data/console.db','wb').write(b'A'*300000)"
make_snapshots "$WORK2/data" 7
stub_sqlite3 "$WORK2"

( cd "$WORK2" && PATH="$WORK2/bin:$PATH" sh "$WORK2/script.sh" ) > "$WORK2/out2.txt" 2>&1
RC2=$?

if [ "$RC2" -eq 0 ] && [ "$(remaining_count "$WORK2/data")" = "3" ] \
   && grep -q "skipping restore" "$WORK2/out2.txt"; then
  pass "prune fires before the healthy-DB 'skipping restore' early exit"
else
  fail "prune fires before the healthy-DB 'skipping restore' early exit" \
    "the #25422 volume filled while a valid DB existed; a prune placed after the early exit would never run in exactly that state. Got exit ${RC2}, $(remaining_count "$WORK2/data") snapshots remaining, output: $(tr '\n' ';' < "$WORK2/out2.txt")"
fi
rm -rf "$WORK2"

# ============================================================================
# 3. At-or-below retention: no-op
# ============================================================================

WORK3=$(mktemp -d)

extract_init_script "$HELM_DEPLOYMENT" "$WORK3" 3
mkdir -p "$WORK3/data" "$WORK3/backups"
make_snapshots "$WORK3/data" 3

( cd "$WORK3" && sh "$WORK3/script.sh" ) > "$WORK3/out3.txt" 2>&1
RC3=$?

if [ "$RC3" -eq 0 ] && [ "$(remaining_count "$WORK3/data")" = "3" ] \
   && ! grep -q "Pruned" "$WORK3/out3.txt"; then
  pass "at-retention (3 of 3) prune is a no-op"
else
  fail "at-retention (3 of 3) prune is a no-op" \
    "got exit ${RC3}, $(remaining_count "$WORK3/data") snapshots remaining, prune output '$(grep Pruned "$WORK3/out3.txt" | head -1)'; retention is a keep-count, not an off-by-one threshold"
fi
rm -rf "$WORK3"

# ============================================================================
# 4. Zero snapshots: no-op on a fresh volume
# ============================================================================

WORK4=$(mktemp -d)

extract_init_script "$HELM_DEPLOYMENT" "$WORK4" 3
mkdir -p "$WORK4/data" "$WORK4/backups"

( cd "$WORK4" && sh "$WORK4/script.sh" ) > "$WORK4/out4.txt" 2>&1
RC4=$?

if [ "$RC4" -eq 0 ] && ! grep -q "Pruned" "$WORK4/out4.txt"; then
  pass "zero-snapshot prune is a no-op (fresh volume)"
else
  fail "zero-snapshot prune is a no-op (fresh volume)" \
    "got exit ${RC4}; a fresh install must not log prune activity or fail: $(tr '\n' ';' < "$WORK4/out4.txt")"
fi
rm -rf "$WORK4"

# ============================================================================
# 5. Drift: both deployment manifests define and call the prune
# ============================================================================

for manifest in "$HELM_DEPLOYMENT" "$KUSTOMIZE_DEPLOYMENT"; do
  if grep -q "prune_quarantined_dbs()" "$manifest" \
     && grep -qE "^\s+prune_quarantined_dbs\s*$" "$manifest"; then
    # The call must precede the top-level DB-presence check that leads
    # to the healthy early exit. The same test appears inside
    # quarantine_corrupt_db() at a deeper indent; anchor on the
    # top-level occurrence (14-space indent, same as the prune call).
    PRUNE_LINE=$(grep -nE "^\s+prune_quarantined_dbs\s*$" "$manifest" | head -1 | cut -d: -f1)
    CHECK_LINE=$(awk 'NR > '"$PRUNE_LINE"' && /^              if \[ -f "\$DB_PATH" \]; then$/ {print NR; exit}' "$manifest")
    if [ -n "$PRUNE_LINE" ] && [ -n "$CHECK_LINE" ] && [ "$PRUNE_LINE" -lt "$CHECK_LINE" ]; then
      pass "$(basename "$(dirname "$(dirname "$manifest")")")/$(basename "$manifest") calls prune before the DB check"
    else
      fail "$(basename "$manifest") calls prune before the DB check" \
        "prune call at line ${PRUNE_LINE:-<none>} vs DB check at line ${CHECK_LINE:-<none>}; a prune after the check never runs when the DB is healthy — exactly the #25422 state"
    fi
  else
    fail "$(basename "$manifest") defines and calls prune_quarantined_dbs" \
      "the manifest lost the prune function or its unconditional call; without it quarantine snapshots accumulate until the data PVC is full (#25422)"
  fi
done

# ============================================================================
# 6. Drift: Helm value wiring exists
# ============================================================================

if grep -q "QUARANTINE_RETENTION={{ \.Values\.database\.quarantineRetentionCount }}" "$HELM_DEPLOYMENT" \
   && grep -qE "^  quarantineRetentionCount: [0-9]+" "$HELM_VALUES"; then
  pass "values.yaml defines database.quarantineRetentionCount and the template consumes it"
else
  fail "values.yaml defines database.quarantineRetentionCount and the template consumes it" \
    "the retention bound must stay chart-configurable (like backup.retentionCount); a hard-coded constant in the template cannot be raised for a bigger PVC without a chart change"
fi

# ============================================================================
# 7. Drift: kustomize base pins the same default
# ============================================================================

KUSTOMIZE_RETENTION=$(grep -oE "QUARANTINE_RETENTION=[0-9]+" "$KUSTOMIZE_DEPLOYMENT" | head -1 | cut -d= -f2)
HELM_DEFAULT_RETENTION=$(grep -oE "^  quarantineRetentionCount: [0-9]+" "$HELM_VALUES" | head -1 | awk '{print $2}')

if [ -n "$KUSTOMIZE_RETENTION" ] && [ "$KUSTOMIZE_RETENTION" = "$HELM_DEFAULT_RETENTION" ]; then
  pass "kustomize base retention (${KUSTOMIZE_RETENTION}) matches the Helm default (${HELM_DEFAULT_RETENTION})"
else
  fail "kustomize base retention matches the Helm default" \
    "kustomize pins ${KUSTOMIZE_RETENTION:-<none>} while Helm defaults to ${HELM_DEFAULT_RETENTION:-<none>}; the two deployment paths must not drift apart silently"
fi

# ============================================================================
# 8. Negative control: without the prune call the suite fails
# ============================================================================

WORK5=$(mktemp -d)

# Rebuild the script from the pre-fix shape: strip the prune call and
# the function, then confirm snapshots survive a run — i.e. this suite's
# behavior tests are load-bearing, not tautological.
extract_init_script "$HELM_DEPLOYMENT" "$WORK5" 3
sed -i -e '/^\s*prune_quarantined_dbs\s*$/d' -e '/^              prune_quarantined_dbs()/,/^              }$/d' "$WORK5/script.sh"
mkdir -p "$WORK5/data" "$WORK5/backups"
make_snapshots "$WORK5/data" 5

( cd "$WORK5" && sh "$WORK5/script.sh" ) > "$WORK5/out5.txt" 2>&1

if [ "$(remaining_count "$WORK5/data")" = "5" ]; then
  pass "negative control: with the prune call stripped, all 5 snapshots survive"
else
  fail "negative control: with the prune call stripped, all 5 snapshots survive" \
    "expected 5 remaining after a prune-less run, found $(remaining_count "$WORK5/data"); the negative control no longer isolates the prune as the deleting agent"
fi
rm -rf "$WORK5"

summary
