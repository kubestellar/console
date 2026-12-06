#!/bin/bash
# scripts/check-issue-labels.sh
#
# Fails when a pre-filled GitHub issue URL names a label that does not
# exist in the target repository (console#25365). GitHub drops unknown
# labels from `issues/new?...&labels=x,y` silently: the issue arrives
# uncategorized and invisible to whatever triage view the label was
# chosen for. The class has recurred for nine months across four
# independent introductions - #25322 (ai-mission, community-improvement
# against console-kb), the ACMM feedback loop (criterion-feedback
# against console, #8284), the Übersicht widget generators
# (area/widgets against console, #14873/#14888) and the SubmitToKB
# dialog (new-mission + mission class against console-kb, #25218) -
# and both one-off fixes shipped negative-list tests that cannot catch
# the NEXT nonexistent label.
#
# What the check compares (all statically, offline, deterministic):
#
#   URL SITES   - every `labels=` parameter in an issues/new URL, and
#                 every label-array / label string passed to
#                 buildGitHubIssueUrl({...labels: [...]}) or any other
#                 `issues/new` URL builder, in non-test web/src files.
#                 URL-encoded label values (kind%2Fbug) are decoded.
#   TARGETS     - the target repository each site aims at: an explicit
#                 github.com/<owner>/<repo> literal in the same call or
#                 template, or the owner/repo options passed to the
#                 builder alongside the labels.
#   ALLOWLIST   - .github/issue-labels-allowlist.txt, one
#                 "<target-repo> <label>" pair per line, refreshed
#                 weekly by the scheduled workflow (the refresh fails
#                 when a listed label no longer exists live, so the
#                 committed list cannot rot silently).
#
# Failure classes:
#
#   L (hard): a label literal names no allowlisted label for its target
#             repository - the drop-silently bug this gate exists for.
#   T (hard): a label-bearing site's target repository has NO entry in
#             the allowlist at all - a new cross-repo URL added without
#             registering the target (the allowlist cannot cover a repo
#             it has never listed).
#   S (hard): an allowlist entry whose target repository has no
#             label-bearing site anymore, or whose label is not named
#             by any site of that repository - the ratchet only
#             tightens, mirroring check-root-files.sh and the
#             docs-index drift gate.
#
# Usage:
#   ./scripts/check-issue-labels.sh
#
# Requirements: bash 4+, grep, python3 (for the URL-decoding and
# set arithmetic; python3 is already a hard dependency of the
# neighboring api-surface-parity and docs-index-drift gates). Runs from
# the repo root (or any subdir - paths resolve from the script's own
# location).

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WEB_SRC="$REPO_ROOT/web/src"
ALLOWLIST="$REPO_ROOT/.github/issue-labels-allowlist.txt"
ALLOWLIST_DISPLAY=".github/issue-labels-allowlist.txt"

[ -d "$WEB_SRC" ] || { echo "issue-labels: no web/src at $WEB_SRC" >&2; exit 2; }
[ -f "$ALLOWLIST" ] || { echo "issue-labels: allowlist not found at $ALLOWLIST_DISPLAY" >&2; exit 2; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# --- 1. Extract every label-bearing issue-URL site from web/src.
#
# Three shapes exist in this repo:
#   (a) literal template strings containing `issues/new?...labels=`
#       (NotFound.tsx, the widget generators' GENERATED code);
#   (b) template strings whose github.com/ host is a module constant
#       (`https://github.com/${CONSOLE_REPO}/issues/new?...labels=...`,
#       ACMMFeedbackLoops.helpers.ts) - the constant resolves to an
#       owner/name string literal defined in the same file;
#   (c) buildGitHubIssueUrl({ owner, repo, ..., labels }) call sites
#       (ImproveMissionDialog, SubmitToKBDialog) - owner/repo may be
#       literals or imported constants, and labels may be an inline
#       array, a string, or a local const array defined just above the
#       call.
#
# All are normalized to "<target-repo>\t<label>" pairs by the python
# pass below, then compared against the allowlist. A label slot whose
# value is not a string literal (a variable like missionClass) is
# reported as DYNAMIC so the gate fails on it - a label the gate
# cannot read is a label the gate cannot verify.
python3 - "$WEB_SRC" "$WORK" << 'PY'
import re, sys, urllib.parse
from pathlib import Path

web_src, work = sys.argv[1], sys.argv[2]
sites = []  # (file, target_repo, label)

skip_pat = re.compile(r"(test|mock|__tests__)", re.I)

# Repo-wide map of exported string constants (CONSOLE_KB_OWNER =
# 'kubestellar'), so builder call sites that pass imported constants
# resolve to a real owner/name.
import_consts = {}
for path in sorted(Path(web_src).rglob("*")):
    if not path.is_file() or path.suffix not in (".ts", ".tsx"):
        continue
    if skip_pat.search(str(path)):
        continue
    try:
        t = path.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        continue
    for m in re.finditer(
        r"(?:export\s+)?const\s+([A-Za-z0-9_]+)\s*=\s*[\'\"]([A-Za-z0-9_./-]+)[\'\"]", t
    ):
        import_consts[m.group(1)] = m.group(2)

# owner/name pair constants defined per file (CONSOLE_REPO = 'kubestellar/console')
const_pair_re = re.compile(
    r"(?:export\s+)?const\s+([A-Za-z0-9_]+)\s*=\s*[\'\"]([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)[\'\"]"
)
# buildGitHubIssueUrl({ owner:, repo:, ..., labels: }) call sites
owner_repo_re = re.compile(
    r"owner:\s*([A-Za-z0-9_]+|\'[^\']+\')\s*,\s*repo:\s*([A-Za-z0-9_]+|\'[^\']+\')", re.S
)
labels_arr_re = re.compile(r"labels:\s*\[([^\]]*)\]", re.S)
labels_opt_re = re.compile(
    r"\blabels:\s*([A-Za-z0-9_]+|\[[^\]]*\]|[\'\"][^\'\"]+[\'\"])"
    r"|\blabels\s*(?=[,}])"
)
str_lit_re = re.compile(r"[\'\"]([^\'\"]+)[\'\"]")

for path in sorted(Path(web_src).rglob("*")):
    if not path.is_file() or path.suffix not in (".ts", ".tsx"):
        continue
    if skip_pat.search(str(path)):
        continue
    try:
        text = path.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        continue
    rel = str(path.relative_to(web_src))

    consts = {}
    for m in const_pair_re.finditer(text):
        consts[m.group(1)] = (m.group(2), m.group(3))

    # ---- Shape (a)/(b): literal issues/new URLs with labels=.
    # Anchored on `issues/new`: the labels= parameter is read forward
    # (template concatenation `+` boundaries included), the
    # github.com host backward. The host is either owner/repo
    # literals, ${CONST}/literal, literal/${CONST}, or a single
    # ${CONST} holding 'owner/name'. URL-encoded values are decoded
    # (kind%2Fbug == kind/bug).
    for m in re.finditer(r"issues/new", text):
        fwd = text[m.end() : m.end() + 600]
        lm = re.search(r"labels=([^&`'\"]+)", fwd)
        if not lm:
            continue
        back = text[max(0, m.start() - 300) : m.start()]
        target = None
        hm = re.search(
            r"github\.com/(?:\$\{([A-Za-z0-9_]+)\}|([A-Za-z0-9_.-]+))/"
            r"(?:\$\{([A-Za-z0-9_]+)\}|([A-Za-z0-9_.-]+))?/?$",
            back,
        )
        if hm:
            oc, ol, rc, rl = hm.groups()
            if oc:
                got = consts.get(oc)
                owner = got[0] if got else None
            else:
                owner = ol
            if rc:
                got = consts.get(rc)
                repo = got[1] if got else None
            else:
                repo = rl
            if owner and repo:
                target = f"{owner}/{repo}"
        if target is None:
            hm2 = re.search(r"github\.com/\$\{([A-Za-z0-9_]+)\}/?$", back)
            if hm2:
                got = consts.get(hm2.group(1))
                if got:
                    target = f"{got[0]}/{got[1]}"
        if target is None:
            continue
        for label in urllib.parse.unquote(lm.group(1)).split(","):
            label = label.strip()
            if label:
                sites.append((rel, target, label))

    # ---- Shape (c): buildGitHubIssueUrl({ owner, repo, labels }).
    # The labels option may sit before or after owner/repo in the
    # same call (800-char window); a local `const labels = [...]`
    # feeding the call is resolved by name. A labels slot whose value
    # is not a string literal is reported as <dynamic> so the gate
    # fails on it: a label the gate cannot read is a label the gate
    # cannot verify.
    local_arrays = {}
    for m in re.finditer(r"const\s+([A-Za-z0-9_]+)\s*=\s*\[([^\]]*)\]", text, re.S):
        local_arrays[m.group(1)] = m.group(2)

    def lit(tok):
        tok = tok.strip()
        if tok[:1] in ("'", '"'):
            return tok.strip(tok[0])
        return None

    for m in owner_repo_re.finditer(text):
        owner_lit = lit(m.group(1))
        if owner_lit is None:
            owner_lit = import_consts.get(m.group(1).strip())
        repo_lit = lit(m.group(2))
        if repo_lit is None:
            repo_lit = import_consts.get(m.group(2).strip())
        if owner_lit is None or repo_lit is None:
            continue
        target = f"{owner_lit}/{repo_lit}"
        window = text[max(0, m.start() - 800) : m.end() + 800]
        def record_array(inner):
            # Split on top-level commas; a token that is a plain
            # string literal is a label, anything else (variable,
            # ternary) is dynamic and flags the site as unreadable.
            emitted_dynamic = False
            for tok_arr in re.split(r",(?![^[]*])", inner):
                tok_arr = tok_arr.strip()
                if not tok_arr:
                    continue
                if tok_arr[:1] in ("'", '"') and tok_arr[-1:] == tok_arr[:1] \
                        and len(tok_arr) >= 2:
                    sites.append((rel, target, tok_arr.strip(tok_arr[0])))
                elif tok_arr in local_arrays:
                    record_array(local_arrays[tok_arr])
                elif not emitted_dynamic:
                    sites.append(
                        (rel, target, f"<dynamic:{tok_arr[:40]}>")
                    )
                    emitted_dynamic = True

        lm = labels_arr_re.search(window)
        if lm:
            record_array(lm.group(1))
            continue
        lm = labels_opt_re.search(window)
        if not lm:
            continue
        tok = (lm.group(1) or "labels").strip()
        if tok.startswith("["):
            record_array(tok.strip("[]"))
        elif tok[:1] in ("'", '"'):
            sites.append((rel, target, tok.strip(tok[0])))
        elif tok in local_arrays:
            record_array(local_arrays[tok])
        else:
            sites.append((rel, target, "<dynamic>"))

with open(f"{work}/sites.tsv", "w", encoding="utf-8") as f:
    for rel, target, label in sites:
        f.write(f"{target}\t{label}\t{rel}\n")
PY

# --- 2. Parse the allowlist: "<target-repo> <label>" per line.
grep -vE '^\s*(#|$)' "$ALLOWLIST" | awk '{print $1 "\t" $2}' \
  | sort -u > "$WORK/allowlist.tsv" || true

# A malformed allowlist line (no label token) is itself a failure.
while IFS= read -r line; do
  case "$line" in \#*|"") continue ;; esac
  if [ "$(echo "$line" | wc -w)" -lt 2 ]; then
    echo "issue-labels: malformed allowlist line (need '<repo> <label>'): $line" >&2
    exit 1
  fi
done < "$ALLOWLIST"

# --- 3. Compare, via python for set arithmetic and readable reports.
python3 - "$WORK" "$ALLOWLIST_DISPLAY" << 'PY'
import sys

work, allowlist_display = sys.argv[1], sys.argv[2]

def load_pairs(path):
    pairs = set()
    by_repo = {}
    with open(path, encoding="utf-8") as f:
        for line in f:
            parts = line.rstrip("\n").split("\t")
            if len(parts) < 2:
                continue
            repo, label = parts[0], parts[1]
            pairs.add((repo, label))
            by_repo.setdefault(repo, set()).add(label)
    return pairs, by_repo

site_pairs = set()
site_detail = []
with open(f"{work}/sites.tsv", encoding="utf-8") as f:
    for line in f:
        parts = line.rstrip("\n").split("\t")
        if len(parts) < 3:
            continue
        target, label, rel = parts[0], parts[1], parts[2]
        site_pairs.add((target, label))
        site_detail.append((target, label, rel))

allow_pairs, allow_by_repo = load_pairs(f"{work}/allowlist.tsv")

errors = []

# Class L: a site's label is not allowlisted for its target repo.
for target, label in sorted(site_pairs):
    if (target, label) not in allow_pairs:
        sites = sorted({r for t, l, r in site_detail if t == target and l == label})
        if label.startswith("<dynamic:"):
            errors.append(
                f"  L  {target}: labels slot is not a string literal "
                f"({label}) - the gate cannot verify it (cited by: "
                f"{', '.join(sites)}). Hoist the label set to literals."
            )
        else:
            errors.append(
                f"  L  {target}: label '{label}' is not in {allowlist_display} "
                f"(cited by: {', '.join(sites)})"
            )

# Class T: a label-bearing site targets a repo the allowlist never lists.
sited_repos = {t for t, l in site_pairs}
for repo in sorted(sited_repos):
    if repo not in allow_by_repo:
        errors.append(
            f"  T  {repo}: label-bearing issue URL targets a repository with NO "
            f"entry in {allowlist_display} - register the target's labels first"
        )

# Class S: an allowlist entry no site names anymore (stale; the ratchet
# only tightens).
for repo, label in sorted(allow_pairs):
    if (repo, label) not in site_pairs:
        errors.append(
            f"  S  {repo}: allowlist label '{label}' is named by no site - "
            f"stale entry, remove it"
        )

if errors:
    print("issue-labels: pre-filled issue-URL labels failed the allowlist check:")
    for e in errors:
        print(e)
    print("")
    print(f"  Fix: correct the label literal, or update {allowlist_display}")
    print("  (format: '<owner>/<repo> <label>', one per line; verified live by")
    print("  the weekly issue-labels-allowlist-refresh workflow).")
    sys.exit(1)

print(
    f"issue-labels: OK - {len(site_pairs)} label/site pair(s) across "
    f"{len(sited_repos)} target repo(s), allowlist entries all live"
)
PY
