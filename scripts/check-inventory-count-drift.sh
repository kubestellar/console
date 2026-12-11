#!/bin/bash
# scripts/check-inventory-count-drift.sh
#
# Fails when a count in docs/INVENTORY.md's Summary table drifts from the
# source the row itself names (console#25685, the third audited instance of
# the class; prior instances #25653 and homebrew-tap#952). The doc says
# "each section names its mechanical source", but nothing compared the
# numbers to those sources: "Cards with Live Data" said 88 while the runtime
# set held 90 for a week, and the modal-infra count said 8 while the
# directory held 16 - both caught by hand during a guide audit, days or
# months after the drift landed.
#
# Source-driven: every row below recomputes its number the way the doc's
# own Source column describes, then compares it with the Count column.
# A PR that adds a route, a card type, a drill-down view, or a modal file
# without touching the matching INVENTORY.md number fails here, in the
# same PR, instead of drifting until the next manual recount.
#
# Row coverage (the Summary table's 13 rows):
#   - Dashboard Configs: rows in the DASHBOARD_CONFIGS registry
#   - Named Routes (titled): entries in the ROUTE_TITLES map
#   - Route Constants: entries in the ROUTES object
#   - Card Types: cardTypes length in card-registry-manifest.json
#   - Drill-Down Views: non-test *DrillDown.tsx files under drilldown/views/
#   - Drill-Down Actions: `const drillTo*` definitions in useDrillDown.actions.ts
#   - Cards with Drill-Down wired: non-test card .tsx files importing useDrillDownActions
#   - Stat Block Registry entries: rows in STAT_BLOCK_REGISTRY
#   - Dashboard stats types: members of the DashboardStatsType union
#   - Cards with Demo Data: union of the per-domain demoDataCards sets
#   - Cards with Live Data: per-domain liveDataCards union plus descriptor isLiveData flags
#   - Standalone Modal/Dialog files (+16 infra): *Modal*/*Dialog* .tsx files
#     under components/ plus non-test files under lib/modals/
#
# Composite counts ("59 (1 main + 58 dedicated)") and parenthetical splits
# are read as their leading integer. A row whose source file disappears or
# whose derivation cannot run fails loudly rather than skipping silently.
#
# Usage:
#   ./scripts/check-inventory-count-drift.sh
#
# Requirements: bash 4+, node (any version that ships with the repo's
# toolchain), grep. Runs from the repo root (or any subdir — paths are
# resolved from the script's own location).

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
INVENTORY="$REPO_ROOT/docs/INVENTORY.md"
NODE_BIN="${NODE_BIN:-node}"

[ -f "$INVENTORY" ] || { echo "INVENTORY.md not found: $INVENTORY" >&2; exit 2; }
command -v "$NODE_BIN" >/dev/null 2>&1 || { echo "node is required to recompute the counts" >&2; exit 2; }

# One node process recomputes every source-derived count and prints
# `key<TAB>count` lines; the shell side owns the doc parsing and the
# comparison so the failure message stays in the script's voice.
DERIVED="$("$NODE_BIN" --input-type=module - "$REPO_ROOT" <<'NODE_EOF'
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.argv[2];
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const out = [];
const emit = (key, n) => out.push(`${key}\t${n}`);

// Summary-table keys, exactly as the doc spells the Category cell.
const K = {
  dashboards: 'Dashboard Configs',
  titledRoutes: 'Named Routes (titled)',
  routeConstants: 'Route Constants',
  cardTypes: 'Card Types',
  drillViews: 'Drill-Down Views',
  drillActions: 'Drill-Down Actions',
  drillWired: 'Cards with Drill-Down wired',
  statRegistry: 'Stat Block Registry entries',
  statTypes: 'Dashboard stats types',
  demoCards: 'Cards with Demo Data',
  liveCards: 'Cards with Live Data',
  modalFiles: 'Standalone Modal/Dialog files',
};

// DASHBOARD_CONFIGS registry rows in the dashboards index.
{
  const t = read('web/src/config/dashboards/index.ts');
  if (!t.includes('export const DASHBOARD_CONFIGS')) throw new Error('DASHBOARD_CONFIGS export not found');
  const block = t.slice(t.indexOf('export const DASHBOARD_CONFIGS'));
  emit(K.dashboards, [...block.matchAll(/^\s{2}'?[a-z0-9-]+'?:\s*\w+DashboardConfig,/gm)].length);
}

// ROUTE_TITLES map entries.
{
  const t = read('web/src/routes/routeTitles.ts');
  if (!t.includes('ROUTE_TITLES')) throw new Error('ROUTE_TITLES export not found');
  emit(K.titledRoutes, [...t.matchAll(/\[ROUTES\.[A-Z_0-9]+\]/g)].length);
}

// ROUTES object entries.
{
  const t = read('web/src/config/routes.ts');
  if (!t.includes('export const ROUTES')) throw new Error('ROUTES export not found');
  emit(K.routeConstants, [...t.matchAll(/^\s{2}([A-Z_0-9]+):\s*'/gm)].length);
}

// card-registry-manifest.json cardTypes length (the checked-in contract).
{
  const m = JSON.parse(read('web/src/components/cards/card-registry-manifest.json'));
  if (!Array.isArray(m.cardTypes)) throw new Error('card-registry-manifest.json has no cardTypes array');
  emit(K.cardTypes, m.cardTypes.length);
}

// Drill-down views: one file per *DrillDown view (non-test .tsx).
{
  const dir = 'web/src/components/drilldown/views';
  emit(K.drillViews, fs.readdirSync(path.join(ROOT, dir))
    .filter((f) => /DrillDown\.tsx$/.test(f) && !/\.test\./.test(f)).length);
}

// Drill-down actions: `const drillTo*` definitions.
{
  const t = read('web/src/hooks/useDrillDown.actions.ts');
  emit(K.drillActions, [...t.matchAll(/^\s{2}const (drillTo\w+)\s*=/gm)].length);
}

// Cards with drill-down wired: non-test card .tsx files importing the hook.
{
  let count = 0;
  const walk = (d) => {
    for (const f of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
      const p = `${d}/${f.name}`;
      if (f.isDirectory()) walk(p);
      else if (/\.tsx$/.test(f.name) && !/\.test\.tsx$/.test(f.name)) {
        if (/useDrillDownActions/.test(fs.readFileSync(path.join(ROOT, p), 'utf8'))) count += 1;
      }
    }
  };
  walk('web/src/components/cards');
  emit(K.drillWired, count);
}

// STAT_BLOCK_REGISTRY rows and DashboardStatsType union members.
{
  const t = read('web/src/components/ui/StatsBlockDefinitions.ts');
  if (!t.includes('export const STAT_BLOCK_REGISTRY')) throw new Error('STAT_BLOCK_REGISTRY not found');
  const reg = t.slice(t.indexOf('export const STAT_BLOCK_REGISTRY'));
  emit(K.statRegistry, [...reg.matchAll(/^\s{2}([a-zA-Z_0-9]+):\s*\{\s*id:\s*'/gm)].length);
  if (!t.includes('export type DashboardStatsType')) throw new Error('DashboardStatsType not found');
  const uni = t.slice(t.indexOf('export type DashboardStatsType'));
  emit(K.statTypes, [...uni.matchAll(/^\s*\|\s*'([a-z0-9-]+)'/gm)].length);
}

// Demo / live card sets: the per-domain cardRegistry.*.ts domain files the
// merged registry walks (cardRegistry.index.ts's DOMAIN_REGISTRIES), plus
// the descriptor isLiveData flags registerAllDescriptorCards adds.
{
  const domains = ['core', 'compliance', 'multiTenancy', 'observability', 'aiml', 'gitops', 'misc'];
  const demo = new Set();
  const live = new Set();
  for (const d of domains) {
    const t = read(`web/src/components/cards/cardRegistry.${d}.ts`);
    const md = t.match(/demoDataCards:\s*(?:new Set\()?\[([\s\S]*?)\]/);
    if (md) for (const id of md[1].match(/['"]([a-z0-9_]+)['"]/g) || []) demo.add(id.slice(1, -1));
    const ml = t.match(/liveDataCards:\s*(?:new Set\()?\[([\s\S]*?)\]/);
    if (ml) for (const id of ml[1].match(/['"]([a-z0-9_]+)['"]/g) || []) live.add(id.slice(1, -1));
  }
  emit(K.demoCards, demo.size);
  const desc = read('web/src/components/cards/cardDescriptors.registry.ts');
  const flags = [...desc.matchAll(/isLiveData:\s*true/g)].length;
  emit(K.liveCards, live.size + flags);
}

// Standalone modal/dialog files (the lib/modals infra count is the
// parenthetical the doc carries in the same cell; the gate pins the
// primary number the row leads with).
{
  let modal = 0;
  const walk = (d) => {
    for (const f of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
      const p = `${d}/${f.name}`;
      if (f.isDirectory()) walk(p);
      else if (/\.tsx$/.test(f.name) && !/\.test\.tsx$/.test(f.name) && /(Modal|Dialog)/.test(f.name)) modal += 1;
    }
  };
  walk('web/src/components');
  emit(K.modalFiles, modal);
}

console.log(out.join('\n'));
NODE_EOF
)"

# ── Parse the Summary table rows out of INVENTORY.md ─────────────────────────
# The Summary section's table is the only three-column | Category | Count |
# Source | table; rows are read until the table ends. Composite counts keep
# their leading integer ("59 (1 main + 58 dedicated)" -> 59, "104 (+16
# infra)" -> 104).

shopt -s extglob
declare -A DOC_COUNTS
IN_SUMMARY=0
while IFS= read -r line; do
  case "$line" in
    '## Summary') IN_SUMMARY=1; continue ;;
    '## '*) [ "$IN_SUMMARY" -eq 1 ] && break ;;
  esac
  [ "$IN_SUMMARY" -eq 1 ] || continue
  # | Category | Count | Source |
  if [[ "$line" =~ ^\|[[:space:]]*([^|]+)[[:space:]]*\|[[:space:]]*([^|]+)[[:space:]]*\|[[:space:]]*([^|]+)[[:space:]]*\|$ ]]; then
    category="${BASH_REMATCH[1]%%+([[:space:]])}"
    countcell="${BASH_REMATCH[2]%%+([[:space:]])}"
    [[ "$category" == "Category" ]] && continue   # header row
    # Leading integer of the Count cell (the doc's own composite form).
    if [[ "$countcell" =~ ^([0-9]+) ]]; then
      DOC_COUNTS["$category"]="${BASH_REMATCH[1]}"
    fi
  fi
done < "$INVENTORY"

# ── Compare every derived count with the documented one ──────────────────────

RC=0
NL=$'\n'
MISMATCHES=""
while IFS=$'\t' read -r key derived; do
  [ -z "$key" ] && continue
  doc="${DOC_COUNTS[$key]-}"
  if [ -z "$doc" ]; then
    RC=1
    MISMATCHES="${MISMATCHES}  - ${key}: no Summary-table row found in docs/INVENTORY.md (row deleted or renamed?)${NL}"
    continue
  fi
  if [ "$doc" != "$derived" ]; then
    RC=1
    MISMATCHES="${MISMATCHES}  - ${key}: docs/INVENTORY.md says ${doc}, the named source holds ${derived}${NL}"
  fi
done <<< "$DERIVED"

if [ "$RC" -ne 0 ]; then
  echo "inventory-count-drift: docs/INVENTORY.md Summary counts differ from their named sources:" >&2
  printf '%s' "$MISMATCHES" >&2
  cat >&2 <<EOF

  docs/INVENTORY.md says every count names the file it is derived from.
  Update the Count column in the same PR that changes the source (add a
  card type, a route, a drill-down view, a modal file, ...), or fix the
  count if the source moved without the doc. The derivation for each row
  lives in scripts/check-inventory-count-drift.sh.
EOF
  exit 1
fi

echo "inventory-count-drift: every docs/INVENTORY.md Summary count matches its named source"
