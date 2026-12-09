#!/usr/bin/env python3
"""Behavior tests for scripts/check_workflow_inline_drift.py - the
copy-identity gate ported from console-marketplace#1247 (the accepted
console-marketplace#1245 ruling) as this repository's half of issue
#25598.

The gate exists because the same shell/jq logic pasted inline at
multiple .github/workflows/*.yml sites drifts silently: .jscpd.json
covers pkg/cmd Go only, and the mjs suites pin one copy's behavior
from a fixture, not the identity of the copies. The founding instance
(#25598) is the env-select dedup selection pasted at five sites,
byte-identical at filing - and the sibling repos already lived the
failure mode (console-marketplace #1244: four copies drifted between
the two commits of one PR).

These tests pin the gate's contract against synthetic workflow trees
(the same minimal built-in harness shape as the neighboring
check-api-list-pagination.test.py suite): drifted pairs are reported,
identical copies pass, variable-name differences are not drift,
quoted-literal differences ARE drift (the founding class drifted
inside a quoted jq program), echo/printf output vocabulary is out of
scope (the console calibration), assignments with command values are
compared, and the real tree scans green under the warning-only
landing.

Run: python3 scripts/__tests__/check-workflow-inline-drift.test.py
"""
import importlib.util
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SUT = os.path.join(HERE, "..", "check_workflow_inline_drift.py")
REPO_ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))


def _load_gate():
    spec = importlib.util.spec_from_file_location(
        "check_workflow_inline_drift", SUT
    )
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

# The founding shape: the env-select dedup block the five alerting
# sites pasted (issue #25598).
DEDUP_BLOCK = """          LABEL="workflow-failure"
          SEARCH_TITLE="Some stable tracker title"
          export SEARCH_TITLE

          EXISTING=$(gh issue list \\
            --repo "$REPOSITORY" \\
            --state open \\
            --label "$LABEL" \\
            --search "in:title \\"${SEARCH_TITLE}\\"" \\
            --json number,title \\
            --jq '.[] | select(.title == env.SEARCH_TITLE) | .number' \\
          )
"""

# The same block with a drifted jq warning tail (the #1244 shape: the
# drift was inside the quoted jq program).
DEDUP_BLOCK_DRIFTED = """          LABEL="workflow-failure"
          SEARCH_TITLE="Some stable tracker title"
          export SEARCH_TITLE

          EXISTING=$(gh issue list \\
            --repo "$REPOSITORY" \\
            --state open \\
            --label "$LABEL" \\
            --search "in:title \\"${SEARCH_TITLE}\\"" \\
            --json number,title \\
            --jq '.[] | select(.title == env.SEARCH_TITLE) | .number | add_a_new_arm' \\
          )
"""

# A workflow whose run block carries one paste of the dedup block.
WORKFLOW_A = """name: A
on: [push]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - name: Check for existing open issue
        env:
          REPOSITORY: kubestellar/console
        run: |
""" + DEDUP_BLOCK

# The same workflow with a different site-specific variable NAME for
# the label (main-broken's INCIDENT_LABEL shape).
WORKFLOW_A_RENAMED = """name: A
on: [push]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - name: Check for existing incident
        env:
          REPOSITORY: kubestellar/console
        run: |
""" + DEDUP_BLOCK.replace('"$LABEL"', '"$INCIDENT_LABEL"')


def _workflow_with_body(body):
    return (
        "name: W\non: [push]\njobs:\n  build:\n    runs-on: ubuntu-latest\n"
        "    steps:\n      - name: Step one\n        run: |\n" + body
    )


class GateUnitTests(unittest.TestCase):
    """check_all() against synthetic trees."""

    def test_drifted_pair_is_reported(self):
        # The founding class: same shape, divergent text -> one
        # violation naming both sites.
        with tempfile.TemporaryDirectory() as root:
            _write(root, ".github/workflows/a.yml", WORKFLOW_A)
            _write(
                root,
                ".github/workflows/b.yml",
                _workflow_with_body(DEDUP_BLOCK_DRIFTED),
            )
            violations = GATE.check_all(GATE.Path(root))
            self.assertEqual(len(violations), 1)
            site_a, site_b, _ta, _tb = violations[0]
            # the pair's member order is not part of the contract;
            # both files must be named
            self.assertIn("a.yml", site_a + site_b)
            self.assertIn("b.yml", site_a + site_b)

    def test_identical_copies_pass(self):
        # Identical pastes are the ratchet holding, not a miss.
        with tempfile.TemporaryDirectory() as root:
            _write(root, ".github/workflows/a.yml", WORKFLOW_A)
            _write(
                root,
                ".github/workflows/b.yml",
                _workflow_with_body(DEDUP_BLOCK),
            )
            self.assertEqual(GATE.check_all(GATE.Path(root)), [])

    def test_variable_name_difference_is_not_drift(self):
        # main-broken's $INCIDENT_LABEL vs $LABEL: a variable NAME
        # difference in a pasted block is not behavioral drift.
        with tempfile.TemporaryDirectory() as root:
            _write(root, ".github/workflows/a.yml", WORKFLOW_A)
            _write(
                root, ".github/workflows/b.yml",
                _workflow_with_body(
                    DEDUP_BLOCK.replace('"$LABEL"', '"$INCIDENT_LABEL"')
                ),
            )
            self.assertEqual(GATE.check_all(GATE.Path(root)), [])

    def test_quoted_literal_difference_is_drift(self):
        # The #1244 founding drift: inside a quoted literal. The
        # identity key masks BOTH quote forms' contents, so a pair
        # drifted inside its quoted jq program (single-quoted, the
        # #25598 shape) or its search argument (double-quoted) shares
        # a key while the comparison text differs -> reported.
        for drifted in (
            # single-quoted drift: the jq program's tail (the exact
            # #1244 shape - and the shape the marketplace port missed,
            # its key masked double quotes only)
            DEDUP_BLOCK.replace(
                "select(.title == env.SEARCH_TITLE) | .number",
                "select(.title == env.SEARCH_TITLE) | .number | extra",
            ),
            # double-quoted drift: the search qualifier
            DEDUP_BLOCK.replace("in:title", "in:title,body"),
        ):
            with tempfile.TemporaryDirectory() as root:
                _write(root, ".github/workflows/a.yml", WORKFLOW_A)
                _write(
                    root, ".github/workflows/b.yml",
                    _workflow_with_body(drifted),
                )
                violations = GATE.check_all(GATE.Path(root))
                self.assertEqual(
                    len(violations), 1,
                    f"a quoted-literal drift must form a reported pair: "
                    f"{drifted[:80]}",
                )

    def test_echo_output_vocabulary_is_out_of_scope(self):
        # The console calibration: long echo lines are messages, not
        # pasted logic (125 of 178 raw pairs were this family).
        with tempfile.TemporaryDirectory() as root:
            _write(
                root, ".github/workflows/a.yml",
                _workflow_with_body(
                    '          echo " - Magic numbers: use named constants '
                    '(e.g., const RETRY_DELAY_MS = 5000)"\n'
                ),
            )
            _write(
                root, ".github/workflows/b.yml",
                _workflow_with_body(
                    '          echo " - No-op assertions: fix the test, '
                    "don't weaken the assertion\"\n"
                ),
            )
            self.assertEqual(GATE.check_all(GATE.Path(root)), [])

    def test_short_statements_are_below_the_floor(self):
        # A two-token line is the language, not a copy.
        with tempfile.TemporaryDirectory() as root:
            _write(
                root, ".github/workflows/a.yml",
                _workflow_with_body("          set -euo pipefail\n"),
            )
            _write(
                root, ".github/workflows/b.yml",
                _workflow_with_body("          set -euo pipefail\n"),
            )
            self.assertEqual(GATE.check_all(GATE.Path(root)), [])

    def test_plain_value_assignment_is_plumbing(self):
        # LABEL=workflow-failure is per-site plumbing, not a command.
        with tempfile.TemporaryDirectory() as root:
            _write(
                root, ".github/workflows/a.yml",
                _workflow_with_body("          LABEL=workflow-failure\n"),
            )
            _write(
                root, ".github/workflows/b.yml",
                _workflow_with_body("          LABEL=incident\n"),
            )
            self.assertEqual(GATE.check_all(GATE.Path(root)), [])

    def test_missing_workflow_dir_scans_clean(self):
        with tempfile.TemporaryDirectory() as root:
            self.assertEqual(GATE.check_all(GATE.Path(root)), [])

    def test_comment_lines_do_not_participate(self):
        with tempfile.TemporaryDirectory() as root:
            _write(
                root, ".github/workflows/a.yml",
                _workflow_with_body(
                    "          # this comment line is long enough to "
                    "look like a statement if comments were compared\n"
                ),
            )
            _write(
                root, ".github/workflows/b.yml",
                _workflow_with_body(
                    "          # and this one differs from it in text "
                    "entirely but comments are never compared here\n"
                ),
            )
            self.assertEqual(GATE.check_all(GATE.Path(root)), [])

    def test_site_label_names_the_step(self):
        # A violation must name both sites well enough to find them:
        # file plus step name.
        with tempfile.TemporaryDirectory() as root:
            _write(root, ".github/workflows/a.yml", WORKFLOW_A)
            _write(
                root, ".github/workflows/b.yml",
                _workflow_with_body(DEDUP_BLOCK_DRIFTED),
            )
            violations = GATE.check_all(GATE.Path(root))
            site_a, site_b, _ta, _tb = violations[0]
            self.assertIn("Check for existing", site_a + site_b)


class GateCLITests(unittest.TestCase):
    """The CLI surface, exit codes and the WARNING_ONLY landing."""

    def _run(self, root, env_extra=None):
        env = dict(os.environ)
        if env_extra:
            env.update(env_extra)
        return subprocess.run(
            [sys.executable, SUT, "--root", root],
            capture_output=True,
            text=True,
            env=env,
        )

    def test_real_tree_exits_zero_under_warning_only(self):
        # The landing state: this repository's tree reports its
        # existing drifted pairs as ::warning:: and exits 0 (the
        # #1200 warning-first ruling shape; flip WARNING_ONLY to
        # enforce, which this same test then guards by failing until
        # the pairs are pinned or extracted).
        res = self._run(REPO_ROOT)
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertIn("OK (warning-only)", res.stdout)

    def test_real_tree_reports_the_drifted_pairs_as_warnings(self):
        # Not zero pairs and not noise-only: the calibrated gate
        # reports the real drifted command families on this tree
        # (measured 53 on landing day 2026-12-09; the count may shrink
        # as pairs are extracted, never silently grow past the
        # warning-only ceiling - this asserts only that warnings ARE
        # emitted and never ::error::).
        res = self._run(REPO_ROOT)
        self.assertIn("::warning::check_workflow_inline_drift:", res.stdout)
        self.assertNotIn("::error::", res.stdout)

    def test_warning_only_gate_never_emits_errors(self):
        with tempfile.TemporaryDirectory() as root:
            _write(root, ".github/workflows/a.yml", WORKFLOW_A)
            _write(
                root, ".github/workflows/b.yml",
                _workflow_with_body(DEDUP_BLOCK_DRIFTED),
            )
            res = self._run(root)
            # warning-only: drifted pairs exit 0 with ::warning::
            self.assertEqual(res.returncode, 0, res.stderr)
            self.assertIn("::warning::", res.stdout)
            self.assertNotIn("::error::", res.stdout)

    def test_usage_error_exits_two(self):
        res = subprocess.run(
            [sys.executable, SUT, "--unknown-flag"],
            capture_output=True,
            text=True,
        )
        self.assertEqual(res.returncode, 2)


class LandingInvariants(unittest.TestCase):
    """Properties the landing itself must hold."""

    def test_warning_only_is_set_on_landing(self):
        # The ratchet only tightens: the warning-only landing state is
        # itself pinned, so flipping to enforcement is a deliberate
        # change this test catches.
        self.assertTrue(GATE.WARNING_ONLY)

    def test_min_statement_tokens_is_twelve(self):
        # The floor is pinned: raising it silently loosens the gate,
        # lowering it fires on shell vocabulary.
        self.assertEqual(GATE.MIN_STATEMENT_TOKENS, 12)

    def test_the_founding_five_sites_remain_identical_after_renaming(self):
        # The #25598 instance on the real tree: the five dedup sites
        # share one fingerprint and produce NO violation (4 identical
        # + main-broken's variable rename absorbed by $VAR masking).
        # If a sixth copy lands drifted, this still passes but the
        # pair it forms with these five is reported by the real-tree
        # CLI test above - the two tests together are the ratchet.
        copies = GATE.collect_copies(GATE.Path(REPO_ROOT))
        dedup_texts = set()
        found = 0
        for _key, sites in copies.items():
            for site, text in sites:
                if "select(.title == env.SEARCH_TITLE)" in text:
                    dedup_texts.add(text)
                    found += 1
        self.assertGreaterEqual(
            found, 5,
            f"expected the five dedup sites, found {found} - the "
            f"sites were rewired or removed; update this test with "
            f"the new count",
        )
        self.assertEqual(
            len(dedup_texts), 1,
            f"the dedup sites drifted from one another: "
            f"{len(dedup_texts)} distinct texts",
        )


if __name__ == "__main__":
    unittest.main(verbosity=2)
