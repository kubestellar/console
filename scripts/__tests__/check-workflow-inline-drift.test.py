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
compared, and the real tree's five dedup sites are rewired to the
tested select-tracker mode (the landing this suite's wiring
guards).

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


def _two_run_blocks(first_body, second_body):
    """One workflow, two named steps, one run block each."""
    return (
        "name: W\non: [push]\njobs:\n  build:\n    runs-on: ubuntu-latest\n"
        "    steps:\n"
        "      - name: Step one\n        run: |\n" + first_body
        + "      - name: Step two\n        run: |\n" + second_body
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

    def test_patrol_selfheal_comment_no_longer_reads_409_as_done(self):
        # Issue #25810 (the docs #7957 / kubestellar-mcp #1611
        # sibling class): the #25804 correction chain removed the
        # falsified "Idempotent per run (409/404 count as done)"
        # reading from the script, the runbook and the tracker body,
        # but the workflow's own self-heal comment block above the
        # CANCEL_OUT invocation survived with it - the summary a
        # maintainer editing that step reads first, re-teaching the
        # reading the arms below it stopped implementing. Pinned in
        # BOTH directions: the falsified idempotence sentence must
        # stay out of startup-failure-patrol.yml, and the corrected
        # split (only a 404 is the already-done rail; a 409 is
        # terminal residue on the refused_count leg) must stay in.
        patrol_text = (
            GATE.Path(REPO_ROOT)
            / ".github"
            / "workflows"
            / "startup-failure-patrol.yml"
        ).read_text(encoding="utf-8")
        self.assertNotRegex(
            patrol_text,
            r"Idempotent per run \(409/404",
            "the falsified idempotence sentence is back in "
            "startup-failure-patrol.yml (issue #25810)",
        )
        self.assertNotRegex(
            patrol_text,
            r"409/404 count as\s*\n\s*#\s*done",
            "the falsified idempotence sentence is back in "
            "startup-failure-patrol.yml (issue #25810)",
        )
        self.assertRegex(
            patrol_text,
            r"only a 404 answer counts as done",
            "the corrected 404-only already-done rail is gone from "
            "startup-failure-patrol.yml (issue #25810)",
        )
        self.assertRegex(
            patrol_text,
            r"refused_count leg below \(#25804\)",
            "the corrected refusal split is gone from "
            "startup-failure-patrol.yml (issue #25810)",
        )

    def test_the_founding_five_sites_were_rewired_to_the_mode(self):
        # The #25598 follow-up on the real tree: all five dedup sites
        # now invoke the tested select-tracker mode instead of pasting
        # the block inline (the rewiring landed with this suite's
        # wiring). The ratchet this pins: no workflow carries the
        # inline env.SEARCH_TITLE jq shape anymore, and every site the
        # original five-site census named (workflow-failure-issue,
        # main-broken, scheduled-workflow-liveness, and both of
        # startup-failure-patrol's) invokes the mode. A new sixth copy
        # of the inline shape failing the first half of this test is
        # exactly the regression the gate exists for.
        workflow_dir = GATE.Path(REPO_ROOT) / ".github" / "workflows"
        inline_sites = []
        mode_sites = []
        expected_sites = (
            "workflow-failure-issue.yml",
            "main-broken.yml",
            "scheduled-workflow-liveness.yml",
            "startup-failure-patrol.yml",
        )
        for workflow in sorted(workflow_dir.glob("*.yml")):
            text = workflow.read_text(encoding="utf-8")
            if "select(.title == env.SEARCH_TITLE)" in text:
                inline_sites.append(workflow.name)
            if "startup-failure-patrol.mjs select-tracker" in text:
                mode_sites.append(workflow.name)
        self.assertEqual(
            inline_sites, [],
            f"the inline env.SEARCH_TITLE dedup shape is back: "
            f"{inline_sites} - rewire the site(s) to the "
            f"select-tracker mode (issue #25598)",
        )
        for expected in expected_sites:
            self.assertIn(
                expected, mode_sites,
                f"{expected} no longer invokes the select-tracker "
                f"mode - the rewiring regressed (issue #25598)",
            )
        # startup-failure-patrol.yml carries both sites (the burst
        # check and the clean-window resolution).
        patrol_invocations = (
            workflow_dir / "startup-failure-patrol.yml"
        ).read_text(encoding="utf-8").count(
            "startup-failure-patrol.mjs select-tracker"
        )
        self.assertGreaterEqual(
            patrol_invocations, 2,
            f"startup-failure-patrol.yml carries only "
            f"{patrol_invocations} select-tracker invocation(s); the "
            f"clean-window resolution site lost its dedup",
        )

    def test_fold_runbook_manual_check_no_longer_uses_exact_match_head(self):
        # Issue #25903: gh pr list --head is an exact-match filter, so
        # the fold workflow's original reuse probe (--head
        # "changelog/fold-") could never find a dated
        # changelog/fold-YYYYMMDD-HHMMSS branch and day 2 opened a
        # second PR instead of reusing the open one. The workflow half
        # landed as #25908 (both probes now list open PRs client-side
        # and filter by prefix), so this pin now guards the runbook in
        # its post-fix shape: the manual check an operator runs
        # mid-outage must be the client-side prefix filter that
        # actually lists open fold PRs, the dead exact-match form must
        # stay out of the runbook (an operator following it would
        # conclude "no fold PR is open" while one waits on review, then
        # re-dispatch and stack a third PR), and the runbook must
        # describe the reuse arm as LIVE - teaching the dead-probe
        # steady state after #25908 would send an operator triaging a
        # real two-PR regression to a pre-fix paragraph that says it
        # is expected. The workflow-half assertion was dropped when
        # #25908 landed, as its landing comment instructed.
        runbook = (
            GATE.Path(REPO_ROOT)
            / "docs" / "runbooks"
            / "changelog-fragment-fold.md"
        ).read_text(encoding="utf-8")
        self.assertNotRegex(
            runbook,
            r'gh pr list --head "changelog/fold-"',
            "the runbook's manual check teaches the exact-match "
            "--head form that finds nothing (issue #25903): use the "
            "client-side prefix filter instead",
        )
        self.assertRegex(
            runbook,
            r'select\(\.headRefName \| startswith\("changelog/fold-"\)\)',
            "the runbook's manual check lost the working prefix "
            "filter (issue #25903): an operator mid-outage would see "
            "an open fold PR as absent",
        )
        # The manual check must page beyond gh's 30-per-page default:
        # a pile of stale fold PRs (from the pre-#25908 steady state,
        # or a reuse-arm regression) is exactly what pushes an older
        # fold PR onto page 2 and recreates the "no fold PR is open"
        # misread (reviewer finding on the PR that landed this test).
        self.assertRegex(
            runbook,
            r'gh pr list --state open --limit 100 --json number,headRefName',
            "the runbook's manual check lost --limit 100 (gh defaults "
            "to 30 per page): a growing pile of fold PRs would hide "
            "the oldest one from an operator mid-outage",
        )
        # The reuse arm is live since #25908: the runbook must say so,
        # and must not re-adopt the pre-fix dead-probe framing (an
        # operator reading "dead code until #25903" today would treat
        # a real two-PR regression as expected PR-count noise).
        self.assertNotRegex(
            runbook,
            r"dead code until issue #25903",
            "the runbook still names the reuse arm's dead-probe state "
            "as current (issue #25903 landed as #25908): flip the "
            "runbook to the live reuse arm",
        )
        self.assertRegex(
            runbook,
            r"LIVE since #25903 landed",
            "the runbook no longer records that the reuse arm is live "
            "(#25903 landed as #25908): two open fold PRs are a "
            "regression to triage, not the steady state",
        )
        # The two-PRs paragraph must point an operator at the probe
        # line as the first check, not at closing the older PR.
        self.assertRegex(
            runbook,
            r"Two fold PRs open at once \(no longer the steady state\)",
            "the runbook's two-fold-PRs paragraph still frames the "
            "state as expected (pre-#25908 text): it must read as a "
            "reuse-arm regression first, PR-count noise second",
        )


# ── Site-attribution calibrations (docs #7892's port to this tree) ────────
#
# The gate's value is the SITE NAMES its warnings carry: a maintainer
# acting on "extract this block" goes to the named steps. The docs
# #7892 audit found three defects in the ported walker that made the
# names untrustworthy or the pairs meaningless, all measured here
# before the fix: statements after a workflow's first run block were
# attributed to the first step's name (the terminator-line skip; this
# tree's 60-pair landing-day set included pairs named for steps that
# do not carry them), a step could be reported against itself (23 of
# the 60 pairs were same-run-block sibling pairs, e.g. auto-qa.yml's
# same-step check commands), and gh-aw compiled *.lock.yml artifacts
# were in the glob's scope. The review of this suite's first landing
# caught a fourth: the sibling skip compared SITE LABELS (file + step
# name), which repeat across jobs (15 workflows here), so
# auto-qa-tuner.yml's three cross-job "Commit tuning config" pastes -
# real drifted copies, the founding class - were suppressed by a skip
# meant for one run block's own sibling commands; the skip now
# compares run-block identity, and site labels carry the job so a
# repeated step name stays findable. The review of the identity skip's
# first landing caught a fifth: comparing only each variant's FIRST
# site's block silenced the cross-block pair a run block carrying
# sibling variants A and B alongside a later run block carrying a copy
# of A forms - the skip now requires that NO cross-block combination
# exists between the two variants' site lists.

THREE_STEP_WORKFLOW = """name: W
on: [push]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - name: Alpha step
        run: |
          echo "alpha body"
      - name: Beta step
        run: |
          gh label create "label-one" --color "ff0000" --description "First description here long enough" --repo "$REPOSITORY" 2>/dev/null || true
      - name: Gamma step
        run: |
          gh label create "label-two" --color "00ff00" --description "Second description here long enough" --repo "$REPOSITORY" 2>/dev/null || true
"""


class SiteAttributionTests(unittest.TestCase):
    """The walker must name the steps that actually carry each pair."""

    def test_attributes_a_drifted_pair_to_the_steps_that_carry_it(self):
        # The drifted pair lives in the SECOND and THIRD steps; the
        # pre-fix walker reported it as "Alpha step and Alpha step"
        # (the terminator-line skip meant the - name: lines after the
        # first run block were never matched).
        with tempfile.TemporaryDirectory() as root:
            _write(root, ".github/workflows/a.yml", THREE_STEP_WORKFLOW)
            violations = GATE.check_all(GATE.Path(root))
            self.assertEqual(len(violations), 1)
            site_a, site_b, _ta, _tb = violations[0]
            self.assertIn("Beta step", site_a)
            self.assertIn("Gamma step", site_b)

    def test_a_step_is_never_reported_against_itself(self):
        # Two same-shaped statements inside ONE run block are sibling
        # commands of one step, not copies at two sites (the
        # auto-qa.yml same-step shape the pre-fix set reported 23
        # times as a step paired with itself).
        body = (
            "          gh label create \"label-one\" --color \"ff0000\" "
            "--description \"First description here long enough\" "
            "--repo \"$REPOSITORY\" 2>/dev/null || true\n"
            "          gh label create \"label-two\" --color \"00ff00\" "
            "--description \"Second description here long enough\" "
            "--repo \"$REPOSITORY\" 2>/dev/null || true\n"
        )
        with tempfile.TemporaryDirectory() as root:
            _write(
                root, ".github/workflows/a.yml",
                _workflow_with_body(body),
            )
            self.assertEqual(GATE.check_all(GATE.Path(root)), [])

    def test_sibling_pair_plus_later_copy_still_reports_the_cross_block_pair(self):
        # The review finding on the identity skip's first landing: it
        # compared only each text variant's FIRST site's block, so a
        # run block carrying sibling variants A and B (the shape the
        # skip exists for) alongside a later run block carrying a
        # copy of A was skipped entirely — both first representatives
        # sat in the sibling block, and the real cross-block pair
        # (the later copy vs the sibling block's other variant) was
        # silenced. At merge-base the shape at least surfaced as the
        # noisy same-step pair; the skip turned it into complete
        # silence. The skip must hold for EVERY site combination of
        # the two variants, so any single cross-block pairing between
        # the two lists is reported.
        variant_a = (
            "          gh label create \"label-one\" --color \"ff0000\" "
            "--description \"First description here long enough\" "
            "--repo \"$REPOSITORY\" 2>/dev/null || true\n"
        )
        variant_b = (
            "          gh label create \"label-two\" --color \"00ff00\" "
            "--description \"Second description here long enough\" "
            "--repo \"$REPOSITORY\" 2>/dev/null || true\n"
        )
        for copy_label, copied in (
            ("variant A", variant_a),
            ("variant B", variant_b),
        ):
            for first_block, second_block in (
                # the sibling pair first, the copy in a later block
                (variant_a + variant_b, copied),
                # the copy first, the sibling pair in a later block
                (copied, variant_a + variant_b),
            ):
                with tempfile.TemporaryDirectory() as root:
                    _write(
                        root, ".github/workflows/a.yml",
                        _two_run_blocks(first_block, second_block),
                    )
                    violations = GATE.check_all(GATE.Path(root))
                    self.assertEqual(
                        len(violations), 1,
                        f"a sibling pair plus a copy of {copy_label} in a "
                        f"different run block must report the cross-block "
                        f"pair, not silence it",
                    )
                    site_a, site_b, _ta, _tb = violations[0]
                    # the pair must name the two DIFFERENT steps, and
                    # the copy's block must be one member of it
                    self.assertIn("Step one", site_a + site_b)
                    self.assertIn("Step two", site_a + site_b)
                    self.assertNotEqual(site_a, site_b)

    def test_same_named_steps_in_different_jobs_do_drift_report(self):
        # The review finding on this suite's first landing: the
        # sibling skip compared SITE LABELS (file + step name), and a
        # step name repeated across jobs made two DIFFERENT run
        # blocks look like one, so the skip suppressed their drift
        # pair. auto-qa-tuner.yml's real shape: three jobs each carry
        # a "Commit tuning config" step whose run body is a drifted
        # copy of the other two (the daily/weekly/cncf literals).
        # The skip must compare run-block identity, and the warning
        # must name the job each repeated step name lives in (a bare
        # "Commit tuning config and Commit tuning config" warning is
        # unfindable and reads as a self-pair).
        workflow = """name: W
on: [push]
jobs:
  daily-feedback:
    runs-on: ubuntu-latest
    steps:
      - name: Commit tuning config
        run: |
          gh pr create --title "chore: update tuning config (daily feedback) $(date +%Y-%m-%d)" --body "daily body here long enough to clear the token floor" --label "auto-tuning"
  weekly-analysis:
    runs-on: ubuntu-latest
    steps:
      - name: Commit tuning config
        run: |
          gh pr create --title "chore: update tuning config (weekly analysis) $(date +%Y-%m-%d)" --body "weekly body here long enough to clear the token floor" --label "auto-tuning"
"""
        with tempfile.TemporaryDirectory() as root:
            _write(root, ".github/workflows/a.yml", workflow)
            violations = GATE.check_all(GATE.Path(root))
            self.assertEqual(
                len(violations), 1,
                "a drifted copy pair across two same-named steps in "
                "different jobs must be reported, not suppressed by "
                "the same-block sibling skip",
            )
            site_a, site_b, _ta, _tb = violations[0]
            self.assertIn("daily-feedback", site_a + site_b)
            self.assertIn("weekly-analysis", site_a + site_b)
            self.assertNotEqual(site_a, site_b)

    def test_compiled_lock_files_are_out_of_scope(self):
        # *.lock.yml files are gh-aw compiler output ("DO NOT EDIT"):
        # a divergence between two locks is a compiler-version or
        # source difference, never hand drift, and reporting it sends
        # a maintainer to edit a file the header forbids editing.
        # The lock file here carries the same Beta/Gamma label-create
        # family as the hand-authored workflow: pre-fix, the glob
        # matched it and its statements formed extra pairs naming
        # generated.lock.yml; post-fix the file is invisible to the
        # gate and only a.yml's own pair remains.
        with tempfile.TemporaryDirectory() as root:
            _write(
                root, ".github/workflows/a.yml",
                THREE_STEP_WORKFLOW.replace("Alpha step", "Real step"),
            )
            _write(
                root, ".github/workflows/generated.lock.yml",
                THREE_STEP_WORKFLOW.replace("name: W", "name: Generated")
                .replace("label-one", "compiler-label-one")
                .replace("label-two", "compiler-label-two"),
            )
            violations = GATE.check_all(GATE.Path(root))
            self.assertEqual(len(violations), 1)
            for site in (violations[0][0], violations[0][1]):
                self.assertNotIn("generated.lock.yml", site)

    def test_real_tree_warnings_never_pair_a_step_with_itself(self):
        # The audited real-tree contract (docs #7892's port): every
        # warning's two sites are different step names, no warning
        # names a compiled lock file, and the count is at or below the
        # audited 42 pairs (the landing-day 60 included 23 same-block
        # sibling pairs and misattributed names; the label-based skip
        # of the first landing additionally suppressed the two
        # cross-job auto-qa-tuner.yml "Commit tuning config" pairs,
        # restored when the skip began comparing run-block identity.
        # The count grew 37 to 39 when changelog-fragment-fold.yml's
        # "Open fold PR" step (#25882) joined the gh-pr-create family
        # the adoption-metrics member (#25879) already pairs with,
        # and 39 to 40 when scheduled-workflow-liveness.yml's
        # "Open new adoption-stale issue" step (#26227) joined the
        # gh-issue-create family the patrol "Open new issue" member
        # already pairs with, and 40 to 41 when nightly-llmd-guides.yml's
        # "Clear runner-dark label on recovery" step (#26294) joined
        # the gh-issue-comment family the nightly-test-suite
        # "Create issues for failing suites" and version-check
        # members already pair with, and 41 to 42 when the same
        # liveness workflow's "Open new promote-streak issue" step
        # (#26350) joined that same gh-issue-create family - a
        # third member of the extraction-eligible family the
        # select-tracker dedup (#25598) will eventually take.
        # The count may shrink as pairs are extracted, never silently
        # grow), and 42 to 43 when implement-fix-quota-patrol.yml's
        # "Open new tracker" step (#26406) joined the same family:
        # converting its --body to --body-file for the YAML
        # parseability fix made the step textually a fourth member
        # of the extraction-eligible gh-issue-create family. The
        # self-pair guard compares the full job-qualified
        # labels, NOT the run-block identity the skip compares - the
        # review of the first landing found the audit could not see
        # the cross-job suppression because it checked the same labels
        # the skip did.
        res = subprocess.run(
            [sys.executable, SUT, "--root", REPO_ROOT],
            capture_output=True, text=True,
        )
        self.assertEqual(res.returncode, 0, res.stderr)
        warnings = [
            line for line in res.stdout.splitlines()
            if "drifted inline copy:" in line
        ]
        self.assertGreater(len(warnings), 0)
        self.assertLessEqual(len(warnings), 43)
        for line in warnings:
            self.assertNotIn(".lock.yml:", line)
            prefix = "drifted inline copy: "
            body = line[line.index(prefix) + len(prefix):]
            sites = body.split(" carry the same block")[0]
            self.assertIn(" and ", sites)
            left, right = sites.split(" and ", 1)
            self.assertNotEqual(
                left.strip(), right.strip(),
                f"a step is paired with itself: {line}",
            )

    def test_real_tree_reports_the_cross_job_commit_tuning_family(self):
        # The pair family the label-based skip suppressed (the review
        # finding): auto-qa-tuner.yml's three jobs (daily-feedback,
        # weekly-analysis, cncf-intelligence) each carry a "Commit
        # tuning config" step whose run body is a drifted copy of the
        # other two. These are real copies at three different sites -
        # the founding drift class - and the warning set must carry
        # the pairs they form, with job-qualified site names. The
        # family grew by one member when adoption-metrics-ga4.yml's
        # "Open refresh PR" step (#25879) pasted the same
        # gh-pr-create shape as its template (auto-qa-tuner's three
        # steps), and by a second when changelog-fragment-fold.yml's
        # "Open fold PR" step (#25882) did the same: the pair family
        # is now five sites, four pairs.
        res = subprocess.run(
            [sys.executable, SUT, "--root", REPO_ROOT],
            capture_output=True, text=True,
        )
        commit_pairs = [
            line for line in res.stdout.splitlines()
            if "Commit tuning config" in line
            and "drifted inline copy:" in line
        ]
        self.assertEqual(
            len(commit_pairs), 4,
            "expected the four cross-job Commit tuning config drift "
            f"pairs, got {len(commit_pairs)}: {commit_pairs}",
        )
        # The reported pairs name cncf-intelligence (the first variant
        # by sort order) against each of the other sites, and every
        # site name is job-qualified. With the adoption-metrics and
        # fold members of the family the pair set is:
        # cncf-intelligence vs daily-feedback, vs weekly-analysis, vs
        # the refresh PR step (#25879), and vs the fold PR step
        # (#25882).
        named_jobs = set()
        for line in commit_pairs:
            self.assertIn("cncf-intelligence/Commit tuning config", line)
            self.assertIn("auto-qa-tuner.yml:", line)
            named_jobs.update(
                job for job in (
                    "daily-feedback", "weekly-analysis", "cncf-intelligence",
                )
                if f"{job}/Commit tuning config" in line
            )
        self.assertEqual(
            named_jobs,
            {"daily-feedback", "weekly-analysis", "cncf-intelligence"},
            f"the pair family must name all three jobs, saw: {named_jobs}",
        )
        # The #25879 member pairs with the family too: the refresh
        # workflow's Open refresh PR step carries the same pasted
        # gh-pr-create shape.
        self.assertTrue(
            any("adoption-metrics-ga4.yml" in line for line in commit_pairs),
            "the adoption-metrics-ga4.yml Open refresh PR step no longer "
            "pairs with the Commit tuning config family - if its "
            "gh-pr-create paste was extracted into a tested mode, drop "
            "this assertion and the family-count above back to two "
            "(issue #25879)",
        )
        # The #25882 member pairs with the family as well: the fold
        # workflow's Open fold PR step carries the same pasted
        # gh-pr-create shape.
        self.assertTrue(
            any("changelog-fragment-fold.yml" in line for line in commit_pairs),
            "the changelog-fragment-fold.yml Open fold PR step no longer "
            "pairs with the Commit tuning config family - if its "
            "gh-pr-create paste was extracted into a tested mode, drop "
            "this assertion and the family-count above back to three "
            "(issue #25882)",
        )


if __name__ == "__main__":
    unittest.main(verbosity=2)
