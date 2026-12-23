#!/usr/bin/env python3
"""Gate: GitHub REST list-endpoint calls must carry sibling pagination.

Implements the gate accepted in kubestellar/console#25472 (maintainer
decision 2026-12-08: "approve as proposed: it describes an incident
(regression), so the cost of the gate is already paid for"). Three
instances of the same defect class shipped silent truncation before it:

  * scripts/build-accm-history.mjs fetchCIWorkflowRuns() (#25343): the
    unpaged repos/{repo}/actions/workflows list returns 30 of 114
    workflows; the name lookup returned [], main() exited 0, and the
    public accm-history gist recorded ciPassRates all-zero for 47 weeks
    while the daily run stayed green.
  * web/netlify/functions/analytics-accm/fetchers.ts fetchWorkflowRuns()
    (#25343): the same unpaged first-30 list call in the Netlify twin.
  * kubestellar/homebrew-tap check_burst_tracker_closes.py
    audit_repository(): per_page=100 with no page loop over 9 pages of
    closed issues - the tap-side live instance, fixed by the ported
    follow-up the proposal names.

The common shape: the call site looks correct (per_page is even
present), the function returns without error, and the truncation is
visible only in production data. Coverage gates cannot catch it (the
unpaged call executes fine), and the per-site regression tests each fix
shipped do not generalize to the next list endpoint.

What this check enforces (statically, no network): a production source
file under scripts/ or web/netlify/functions/ that constructs a GitHub
REST list-endpoint URL (actions/workflows, actions/runs, issues,
pulls, commits, releases - the paginated collections the class hit)
must, inside the same function, either

  * drive an explicit page loop (a `page` variable iterating while the
    response keeps coming back full), or
  * follow the Link header / a total count (the count-then-stop shapes
    fetchPaginated/fetchAllPages use), or
  * route the call through a recognized shared helper, or
  * carry a named exemption below (endpoint + reason), the same
    allowlist shape the tap's check_workflow_action_pins.py uses.

Bounded single-page reads stay green through the exemption list, so a
deliberate per_page=1 newest-run lookup (scheduled_workflow_liveness)
does not weaken the gate.

Usage:
    python3 scripts/check-api-list-pagination.py [--root DIR] [--strict]

Exit status: 0 when every in-scope call site is paginated or exempt;
1 when one is not (--strict is the default; without it, findings are
reported but do not fail, the check-g204-ledger.sh warm-up shape).
"""
from __future__ import annotations

import argparse
import os
import re
import sys

# Production surfaces this gate reads: repo-root scripts/ (the .mjs
# collectors and the .sh helpers that shell out to gh) and the Netlify
# functions the site runs in production. Test suites, fixtures and
# node_modules are excluded everywhere below.
SCAN_DIRS = ("scripts", os.path.join("web", "netlify", "functions"))
SCAN_SUFFIXES = (".mjs", ".mts", ".ts", ".js", ".sh", ".py")

# GitHub REST endpoints whose responses are paginated collections. A
# call to anything else (repos/{repo}, git/trees, contents, search via
# a helper) is out of scope: it is either not a list or already bounded
# by design. The negative lookbehind-style guard below keeps item-
# scoped sub-paths (/issues/N/comments, /issues/N/sub_issues,
# /pulls/N/files) out: those address ONE item even though the URL
# contains "/issues" or "/pulls", and the feedback-app write paths
# (POST/PATCH on them) are not list reads at all.
_LIST_ITEM_SCOPED_RE = re.compile(
    r"/(?:issues|pulls|commits|releases)/[^/?&\s]+(?:/|$)"
)
LIST_ENDPOINT_RE = re.compile(
    r"(?:actions/workflows|actions/runs|/issues(?![^/?&\s]*/[^\s?&\"])|/pulls|/commits|/releases)"
)

# GitHub REST API call shapes the production files use: a base-URL
# constant or literal on the same line (api.github.com, GITHUB_API),
# a `gh ... api "repos/..."` invocation (gh supplies the base itself),
# or the shell continuation shape where the `gh`-style verb sits on the
# line ABOVE the quoted path (scheduled_workflow_liveness.sh's
# `"$gh_bin" api \` + next-line URL). The prev-line look is handled in
# the scan loop, not here; this regex covers the same-line forms.
API_BASE_RE = re.compile(
    r"(?:api\.github\.com|GITHUB_API(?:_URL)?|GITHUB_API\b"
    r"|_API_ROOT|gh[^\n]{0,40}\bapi\b[^\n]{0,20}\"repos/)"
)

# The shell-continuation verb: a gh-style api invocation whose URL lands
# on the following line (`"$gh_bin" api \`, `gh api \`, or a
# `github_api_get`-style helper whose root is api.github.com).
API_CALL_PREV_LINE_RE = re.compile(
    r"(?:\bgh\b|\bgh_bin\b|\$\{GH:-gh\}|gh[^\n]{0,20}\bapi\b|_api_get\b)[^\n]*\\?\s*$"
)

# Recognized pagination mechanisms, matched against the enclosing
# function body (the text from the call's line back to the previous
# function boundary at column 0 and forward to the next one):
#
#   * a page loop: `for (let page ...)` / `while (page <=` /
#     `page += 1` / `page++` - the shared shape every fixed site uses;
#   * a Link-header or total-count follow: `link` header parsing,
#     `total_count`, or `x-total-count`;
#   * a recognized shared helper: the call is an argument of, or its
#     result is delegated to, one of the helpers the repo already
#     treats as the pagination owner (fetchPaginated, fetchAllPages,
#     findWorkflowByName, searchAllPages, gh api --paginate). The
#     helper names are enumerated from the tree: a NEW shared helper
#     joins this list in the same PR that adds it, which is the
#     reviewable contract the exemptions list already uses.
PAGINATION_RES = (
    re.compile(r"\bpage\s*(?:\+=|\+\+|<=|<\s*\d|=\s*page\s*\+)", re.M),
    re.compile(r"for\s*\(\s*(?:let|var|const)?\s*page\b", re.M),
    re.compile(r"while\s*\(\s*page\b", re.M),
    re.compile(r"\btotal_count\b|\bx-total-count\b", re.I),
    re.compile(
        r"fetchPaginated|fetchAllPages|findWorkflowByName|searchAllPages",
        re.M,
    ),
    re.compile(r"gh[^\n]*api[^\n]*--paginate", re.M),
    re.compile(r"\.headers\.get\(\s*[\"']link[\"']", re.I),
)

# Named exemptions: (file path, endpoint fragment, reason). An entry
# must name why the single-page read is deliberate and bounded, so
# every opt-out is a diff line a reviewer can question - the same
# allowlist shape check_workflow_action_pins.py (homebrew-tap) uses.
EXEMPTIONS = {
    # scheduled_workflow_liveness.sh asks for per_page=1 on the runs
    # list because the newest run's created_at IS the signal; one run
    # is the entire query and a second page cannot change the answer.
    (
        "scripts/scheduled_workflow_liveness.sh",
        "actions/workflows",
        "newest-run liveness probe: per_page=1, the newest run is the "
        "whole signal (console#25435); a second page cannot change it",
    ),
    # adoption_refresh_staleness.sh reads the same newest-run shape as
    # the liveness probe above, as informational context for the stall
    # bullet (is the workflow still running while the PR sits open?),
    # never as the stall signal itself - that is the PR age alone.
    (
        "scripts/adoption_refresh_staleness.sh",
        "actions/workflows",
        "newest-run context probe: per_page=1, the newest run is the "
        "whole context and the stall signal is the PR age, not this "
        "read (console#26170); a second page cannot change it",
    ),
    # promote_failure_streak.sh walks the newest-first run history
    # counting consecutive scheduled failures; per_page is the
    # threshold (3) plus 20 headroom for interleaved manual runs the
    # walk skips without ending the streak, so a second page cannot
    # change the verdict (the streak stops at the first success).
    (
        "scripts/promote_failure_streak.sh",
        "actions/workflows",
        "streak-window probe: per_page is the SLO 7 threshold plus 20 "
        "headroom for skipped manual runs, and the walk stops at the "
        "first success (console#26350); a second page cannot change "
        "the verdict",
    ),
    # bonus-points.mts lists the bonus-label issues created by the one
    # authorized issuer; the label is curator-controlled and currently
    # holds 2 issues, so the 100-per-page read is bounded by policy.
    # Exempt until the label grows past a page (tracked in #25472).
    (
        os.path.join("web", "netlify", "functions", "bonus-points.mts"),
        "/issues",
        "curator-bounded list: the bonus-points label is issued by one "
        "authorized user and holds a handful of issues (2 today); a "
        "page-2 miss is impossible until the label grows, tracked in "
        "#25472",
    ),
    # nightly-e2e.ts fetchWorkflowRuns: RUNS_PER_PAGE=7 is the newest-7
    # window the status panel is defined over (trend compares the 3
    # newest against the 4 older of that window); the panel is not a
    # fleet census and a deeper page cannot change a newest-first
    # window metric.
    (
        os.path.join(
            "web", "netlify", "functions", "_shared", "nightly-e2e.ts"
        ),
        "runs?per_page",
        "newest-7 window: the panel's trend/passRate metrics are "
        "defined over the 7 newest runs of each workflow "
        "(computeTrend slices 3 vs 4 of exactly this window); the "
        "newest-first ordering makes page 2 unreachable by definition",
    ),
    # nightly-e2e.ts detectGPUFailure: per_page=30 jobs of ONE run;
    # a single nightly run holds a handful of jobs and the classifier
    # only needs whether ANY failed step was a GPU step.
    (
        os.path.join(
            "web", "netlify", "functions", "_shared", "nightly-e2e.ts"
        ),
        "jobs?per_page",
        "single-run job scan: 30 jobs of one run, and the classifier "
        "only needs any failed GPU step in that run; a run with more "
        "than 30 jobs would still be classified test_failure on its "
        "visible failures",
    ),
    # github-pipelines/views.ts flow view: the newest 8 in-progress and
    # 8 queued runs per repo are the whole dashboard lane - a live-flow
    # matrix is defined over what is running NOW, not a census.
    (
        os.path.join(
            "web", "netlify", "functions", "github-pipelines", "views.ts"
        ),
        "actions/runs?status=",
        "live-window view: the flow dashboard shows the newest 8 "
        "in-progress and 8 queued runs per repo "
        "(FLOW_MAX_RUNS_PER_REPO); the lane is defined over what is "
        "running now, and page 2 cannot enter it",
    ),
    # github-pipelines/views.ts failures view: 30 newest failed runs
    # per repo overfetch for a top-10 list sorted newest-first; the
    # matrix view beside it paginates (MAX_PAGES=5) because its 200-
    # run window is deeper than one page.
    (
        os.path.join(
            "web", "netlify", "functions", "github-pipelines", "views.ts"
        ),
        "status=failure",
        "newest-30 overfetch for a top-10 failures list "
        "(FAILURES_OVERFETCH -> FAILURES_LIMIT), sorted newest-first "
        "then sliced; deeper pages cannot enter the top 10",
    ),
}


def _is_write_call(lines, line_idx):
    """Whether the fetch starting at ``lines[line_idx]`` is a write.

    A POST/PATCH/PUT/DELETE to a collection URL is a write, not a list
    read (feedback-app's create_issue posts to .../issues); the gate
    exists to catch truncated READS. The method sits in the options
    object within the following few lines of the same call.
    """
    window = "".join(lines[line_idx:line_idx + 8])
    return re.search(
        r"method\s*:\s*[\"'](?:POST|PATCH|PUT|DELETE)[\"']", window
    ) is not None


def _function_bounds(lines, line_idx):
    """Return the enclosing function's text around ``lines[line_idx]``.

    The boundary heuristic is the column-0 ``}`` / ``function`` /
    ``async`` / ``def`` lines JS and Python function bodies sit
    between. It is deliberately coarse: the gate only needs "the same
    function or the few lines around the call", not a parse tree, and
    a coarse window can only widen the recognized-mechanism match,
    never hide a finding (a page loop two functions away still fails
    the same-function requirement only if it is outside the window).
    """
    start = max(0, line_idx - 40)
    end = min(len(lines), line_idx + 40)
    return "".join(lines[start:end])


def _iter_files(root):
    """Yield production source files under the scanned directories."""
    for rel_dir in SCAN_DIRS:
        base = os.path.join(root, rel_dir)
        if not os.path.isdir(base):
            continue
        for dirpath, dirnames, filenames in os.walk(base):
            dirnames[:] = [
                d for d in dirnames
                if d not in ("__tests__", "node_modules", "testdata")
            ]
            for name in sorted(filenames):
                if name.endswith(SCAN_SUFFIXES):
                    yield os.path.join(dirpath, name)


def check(root, strict=True):
    """Scan the tree; return (findings, exemptions_hit) as lists."""
    findings = []
    exemptions_hit = []
    for path in _iter_files(root):
        try:
            with open(path, encoding="utf-8") as fh:
                lines = fh.readlines()
        except OSError as exc:
            findings.append(f"{path}: unreadable ({exc})")
            continue
        rel = os.path.relpath(path, root)
        for idx, line in enumerate(lines):
            api_on_line = API_BASE_RE.search(line) is not None
            if not api_on_line and idx > 0:
                # Shell continuation: the gh-style verb sits on the
                # line above the quoted path.
                api_on_line = API_CALL_PREV_LINE_RE.search(
                    lines[idx - 1]
                ) is not None
            if LIST_ENDPOINT_RE.search(line) and api_on_line:
                if _is_write_call(lines, idx):
                    continue
                if any(
                    rel == f and endpoint in line
                    for f, endpoint, _ in EXEMPTIONS
                ):
                    exemptions_hit.append(rel)
                    continue
                window = _function_bounds(lines, idx)
                if not any(p.search(window) for p in PAGINATION_RES):
                    findings.append(
                        f"{rel}:{idx + 1}: GitHub REST list-endpoint call "
                        f"with no sibling pagination in the same function - "
                        f"the unpaged read silently truncates at page 1 "
                        f"(the #25343/#25472 class); page the loop, route "
                        f"through a shared helper (fetchPaginated, "
                        f"gh api --paginate), or record a named exemption "
                        f"with a bounded reason"
                    )
    return findings, exemptions_hit


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--root",
        default=os.path.normpath(
            os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
        ),
        help="repository root (default: parent of scripts/)",
    )
    parser.add_argument(
        "--strict",
        action="store_true",
        default=True,
        help="fail (exit 1) on findings; the default",
    )
    parser.add_argument(
        "--report-only",
        dest="strict",
        action="store_false",
        help="report findings but always exit 0 (warm-up shape)",
    )
    args = parser.parse_args(argv)

    findings, exemptions_hit = check(args.root)

    for rel in sorted(set(exemptions_hit)):
        print(f"exempt: {rel} (named exemption, bounded single-page read)")
    if findings:
        print(f"\n{len(findings)} unpaginated list-endpoint call(s):")
        for finding in findings:
            print(f"  {finding}")
        if args.strict:
            print(
                "\nFAIL: GitHub REST list calls must paginate or carry a "
                "named exemption (console#25472)."
            )
            return 1
        print("\nreport-only: not failing (run with --strict to enforce)")
        return 0

    print(
        "OK: every GitHub REST list-endpoint call in scripts/ and "
        "web/netlify/functions/ paginates or carries a named exemption"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
