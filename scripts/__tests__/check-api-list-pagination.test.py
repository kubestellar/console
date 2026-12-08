#!/usr/bin/env python3
"""Behavior tests for scripts/check-api-list-pagination.py - the gate
accepted in console#25472 ("approve as proposed: it describes an
incident (regression), so the cost of the gate is already paid for").

The gate exists because three production sites read a GitHub REST list
endpoint for the first page only and silently truncated: the
accm-history builder's workflow lookup (30 of 114 workflows, 47 weeks
of all-zero ciPassRates while CI stayed green, #25343), its Netlify
twin, and homebrew-tap's burst-tracker close audit. The call sites
looked correct (per_page was even present), executed fine, and were
100% covered - the truncation was visible only in production data.

These tests pin the gate's contract against synthetic trees (the same
minimal built-in harness shape as the neighboring *.test.py suite):
the unpaged shapes fail, every recognized pagination mechanism passes,
writes and item-scoped URLs stay out of scope, exemptions are visible
and bounded, and the real tree scans clean.

Run: python3 scripts/__tests__/check-api-list-pagination.test.py
"""
import importlib.util
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SUT = os.path.join(HERE, "..", "check-api-list-pagination.py")


def _load_gate():
    spec = importlib.util.spec_from_file_location("check_api_list_pagination", SUT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _write(root, relpath, content):
    path = os.path.join(root, relpath)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(content)
    return path


GATE = _load_gate()

# The three shapes the proposal names: unpaged, per_page-without-loop,
# and a paginated helper.
UNPAGED = """
const workflows = await fetch(
  `${GITHUB_API}/repos/${REPO}/actions/workflows`
);
"""

PER_PAGE_NO_LOOP = """
async function auditRepository() {
  const resp = await fetch(
    `https://api.github.com/repos/${REPO}/issues?state=closed&per_page=100`
  );
  return resp.json();
}
"""

PAGINATED_LOOP = """
async function fetchAll() {
  const items = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const res = await fetch(
      `${GITHUB_API}/repos/${REPO}/issues?per_page=100&page=${page}`
    );
    const body = await res.json();
    items.push(...body);
    if (body.length < 100) break;
  }
  return items;
}
"""

HELPER_ROUTED = """
async function listIssues() {
  const items = await fetchAllPages(
    `${GITHUB_API}/repos/${REPO}/issues?state=all`
  );
  return items;
}
"""

LINK_HEADER_COUNT = """
async function countCommits(author) {
  const url = `${GITHUB_API}/repos/${REPO}/commits?author=${author}&per_page=1`;
  const res = await fetch(url, { headers });
  const link = res.headers.get('link');
  if (!link) return 1;
  return Number(link.match(/[?&]page=(\\d+)>; rel="last"/)[1]);
}
"""

# A POST to the collection URL is a write (feedback-app's create_issue
# shape): the gate catches truncated READS, not writes.
WRITE_CALL = """
const resp = await fetch(`${GITHUB_API}/repos/${REPO}/issues`, {
  method: "POST",
  headers: { Authorization: `Bearer ${token}` },
  body: JSON.stringify(issuePayload),
});
"""

# Item-scoped sub-paths address ONE item even though the URL contains
# /issues - feedback-app's comment_issue shape.
ITEM_SCOPED = """
const resp = await fetch(
  `${GITHUB_API}/repos/${REPO}/issues/${n}/comments`,
  { method: "POST", body: JSON.stringify({ body: text }) }
);
"""

GH_SHELL_CONTINUATION = """#!/bin/bash
if ! newest="$("$gh_bin" api \\
  "repos/${REPOSITORY}/actions/workflows/${wf}/runs?per_page=1" \\
  --jq '.workflow_runs[0].created_at // empty' 2>&1)"; then
  exit 1
fi
"""


class GateUnitTests(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.root)

    def test_unpaged_list_call_fails(self):
        _write(self.root, "scripts/collector.mjs", UNPAGED)
        findings, _ = GATE.check(self.root)
        self.assertEqual(len(findings), 1)
        self.assertIn("collector.mjs", findings[0])
        self.assertIn("no sibling pagination", findings[0])

    def test_per_page_without_loop_fails(self):
        """The exact homebrew-tap shape: per_page=100 present, no page
        loop - the call site looks correct and still truncates."""
        _write(self.root, "scripts/audit.mjs", PER_PAGE_NO_LOOP)
        findings, _ = GATE.check(self.root)
        self.assertEqual(len(findings), 1)
        self.assertIn("audit.mjs:4", findings[0])

    def test_page_loop_passes(self):
        _write(self.root, "scripts/paged.mjs", PAGINATED_LOOP)
        findings, _ = GATE.check(self.root)
        self.assertEqual(findings, [])

    def test_shared_helper_passes(self):
        _write(self.root, os.path.join("web", "netlify", "functions",
                                       "f.mts"), HELPER_ROUTED)
        findings, _ = GATE.check(self.root)
        self.assertEqual(findings, [])

    def test_link_header_count_probe_passes(self):
        """The collect-adoption-metrics shape: per_page=1 with a Link-
        header count is a recognized one-request pagination."""
        _write(self.root, "scripts/probe.mjs", LINK_HEADER_COUNT)
        findings, _ = GATE.check(self.root)
        self.assertEqual(findings, [])

    def test_write_call_is_out_of_scope(self):
        _write(self.root, os.path.join("web", "netlify", "functions",
                                       "w.mts"), WRITE_CALL)
        findings, _ = GATE.check(self.root)
        self.assertEqual(findings, [])

    def test_item_scoped_url_is_out_of_scope(self):
        _write(self.root, os.path.join("web", "netlify", "functions",
                                       "i.mts"), ITEM_SCOPED)
        findings, _ = GATE.check(self.root)
        self.assertEqual(findings, [])

    def test_gh_shell_continuation_is_scanned(self):
        """scheduled_workflow_liveness.sh's shape: the gh api verb on
        the line above the quoted path. Without the prev-line look
        this call is invisible to a line-based scanner."""
        _write(self.root, "scripts/liveness.sh", GH_SHELL_CONTINUATION)
        findings, _ = GATE.check(self.root)
        self.assertEqual(len(findings), 1)
        self.assertIn("liveness.sh", findings[0])

    def test_test_suites_are_not_scanned(self):
        _write(self.root, os.path.join("scripts", "__tests__",
                                       "fixture.mjs"), UNPAGED)
        findings, _ = GATE.check(self.root)
        self.assertEqual(findings, [])

    def test_named_exemption_clears_the_finding(self):
        _write(self.root, "scripts/audit.mjs", PER_PAGE_NO_LOOP)
        original = set(GATE.EXEMPTIONS)
        GATE.EXEMPTIONS.clear()
        GATE.EXEMPTIONS.add(
            ("scripts/audit.mjs", "/issues", "bounded: tracked reason")
        )
        try:
            findings, exemptions = GATE.check(self.root)
        finally:
            GATE.EXEMPTIONS.clear()
            GATE.EXEMPTIONS.update(original)
        self.assertEqual(findings, [])
        self.assertEqual(exemptions, ["scripts/audit.mjs"])

    def test_unreadable_file_is_reported_not_crashed(self):
        path = os.path.join(self.root, "scripts", "locked.mjs")
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(UNPAGED)
        os.chmod(path, 0o000)
        self.addCleanup(os.chmod, path, 0o644)
        if os.access(path, os.R_OK):
            self.skipTest("running as root: permission check unavailable")
        findings, _ = GATE.check(self.root)
        self.assertEqual(len(findings), 1)
        self.assertIn("unreadable", findings[0])


class GateCLITests(unittest.TestCase):
    def test_real_tree_scans_clean(self):
        """The repo's own production files all paginate or carry named
        exemptions - the gate lands holding its floor, not waiving it
        wholesale."""
        proc = subprocess.run(
            [sys.executable, SUT],
            capture_output=True, text=True,
            cwd=os.path.join(HERE, "..", ".."),
        )
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertIn("OK", proc.stdout)

    def test_strict_exit_code_is_one_on_finding(self):
        with tempfile.TemporaryDirectory() as root:
            _write(root, "scripts/collector.mjs", UNPAGED)
            proc = subprocess.run(
                [sys.executable, SUT, "--root", root],
                capture_output=True, text=True,
            )
        self.assertEqual(proc.returncode, 1)
        self.assertIn("FAIL", proc.stdout)

    def test_report_only_does_not_fail(self):
        with tempfile.TemporaryDirectory() as root:
            _write(root, "scripts/collector.mjs", UNPAGED)
            proc = subprocess.run(
                [sys.executable, SUT, "--root", root, "--report-only"],
                capture_output=True, text=True,
            )
        self.assertEqual(proc.returncode, 0)
        self.assertIn("report-only", proc.stdout)


class ExemptionInvariants(unittest.TestCase):
    """Invariants on the committed exemption list, so an opt-out stays
    shaped (bounded reason naming its window) and cannot outlive its
    call site."""

    def test_every_exemption_names_file_fragment_and_reason(self):
        for path, fragment, reason in GATE.EXEMPTIONS:
            self.assertTrue(path, f"exemption {reason!r} names no file")
            self.assertTrue(fragment, f"{path} names no URL fragment")
            self.assertGreater(
                len(reason.strip()), 20,
                f"{path}: exemption reason must state the bound",
            )

    def test_every_exemption_names_a_real_file(self):
        repo_root = os.path.normpath(
            os.path.join(HERE, "..", "..")
        )
        for path, _fragment, _reason in GATE.EXEMPTIONS:
            self.assertTrue(
                os.path.isfile(os.path.join(repo_root, path)),
                f"exemption names missing file {path} - stale entry, "
                f"delete it",
            )


if __name__ == "__main__":
    unittest.main(verbosity=2)
