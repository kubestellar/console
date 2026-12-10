#!/usr/bin/env python3
"""Tests for scripts/check_workflow_action_pins.py (action-pin gate).

The gate exists because the same one-hex-digit typo class hit this
repository twice (issues #20357 and #25649): a pinned action SHA that
does not exist upstream makes the runner fail BEFORE the job's first
step with ``Unable to resolve action ... unable to find version``, a
startup failure whose log names no file and no code path, invisible
to actionlint (a 40-hex-digit string is a syntactically valid ref).
#25649's instance sat in the Stellar GA criterion-1 verify workflow
(``actions/setup-node@949feb...491a4bab...`` where the real v7.1.0
commit is ``949feb...491c4bab...``) and failed the weekly cron's very
first scheduled run on 2026-12-10.

These tests pin the gate's contract against synthetic trees (the same
minimal unittest shape as the neighboring *.test.py suites): the typo
class fails, legitimate multi-version populations pass, floating tags
and comment-less pins stay out of scope, generated lock files are
excluded, and the real tree scans clean.

Run: python3 scripts/__tests__/check-workflow-action-pins.test.py
"""
from __future__ import annotations

import importlib.util
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = os.path.dirname(os.path.abspath(__file__))
SUT = os.path.join(HERE, "..", "check_workflow_action_pins.py")


def _load_gate():
    spec = importlib.util.spec_from_file_location(
        "check_workflow_action_pins", SUT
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

SHA_GOOD = "949feb2413d6458794dcd2491c4babbbce0c15c1"  # setup-node v7.1.0
SHA_TYPO = "949feb2413d6458794dcd2491a4babbbce0c15c1"  # #25649's c->a typo
SHA_V72 = "8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce"   # setup-node v7.2.0
SHA_GH_SCRIPT_V9 = "3a2844b7e9c422d3c10d287c895573f7108da1b3"
SHA_GH_SCRIPT_V9_TAGOBJ = (
    "373c709c69115d41ff229c7e5df9f8788daa9553"  # the v9 tag OBJECT sha
)


def _workflow(*pins: str) -> str:
    """A minimal workflow whose steps pin the given action refs."""
    steps = "\n".join(f"      - uses: {p}" for p in pins)
    return (
        "name: demo\n"
        "on:\n"
        "  push:\n"
        "    branches: [main]\n"
        "jobs:\n"
        "  one:\n"
        "    runs-on: ubuntu-latest\n"
        "    steps:\n"
        f"{steps}\n"
    )


class ParseTests(unittest.TestCase):
    def test_one_pin_per_key_collects_a_single_sha(self):
        text = _workflow(f"actions/setup-node@{SHA_GOOD} # v7.1.0")
        self.assertEqual(
            GATE.action_pins(text),
            {("actions/setup-node", "v7.1.0"): {SHA_GOOD}},
        )

    def test_same_action_two_versions_keeps_two_keys(self):
        """The legitimate population this repository ships: setup-node
        under v7.1.0 and v7.2.0 in different workflows."""
        text = (
            _workflow(f"actions/setup-node@{SHA_GOOD} # v7.1.0")
            + _workflow(f"actions/setup-node@{SHA_V72} # v7.2.0")
        )
        self.assertEqual(
            GATE.action_pins(text),
            {
                ("actions/setup-node", "v7.1.0"): {SHA_GOOD},
                ("actions/setup-node", "v7.2.0"): {SHA_V72},
            },
        )

    def test_floating_tag_pins_are_ignored(self):
        """`@v7` and `@main` are a Scorecard finding, not this gate's
        concern; mixing them with pinned SHAs must not fire."""
        text = _workflow(
            f"actions/setup-node@{SHA_GOOD} # v7.1.0",
            "actions/setup-node@v7",
        )
        self.assertEqual(
            GATE.action_pins(text),
            {("actions/setup-node", "v7.1.0"): {SHA_GOOD}},
        )

    def test_commentless_pin_is_ignored(self):
        """Without a version comment there is no same-version
        population to compare against; a bare SHA never forms a key."""
        text = _workflow(f"actions/setup-node@{SHA_GOOD}")
        self.assertEqual(GATE.action_pins(text), {})

    def test_non_tag_version_comment_is_ignored(self):
        """The gh-aw setup action's comment is its own SHA, not a tag;
        it must not form a (action, version) key."""
        text = _workflow(
            f"github/gh-aw-actions/setup@{SHA_V72} # {SHA_V72}"
        )
        self.assertEqual(GATE.action_pins(text), {})

    def test_reusable_workflow_call_is_collected(self):
        """`uses:` at job level has the same shape as a step `uses:`;
        a reusable workflow pinned two ways under one version must
        fire like any action."""
        text = (
            "jobs:\n"
            "  one:\n"
            f"    uses: kubestellar/infra/.github/workflows/x.yml@{SHA_GOOD} # v7.1.0\n"
        )
        self.assertEqual(
            GATE.action_pins(text),
            {("kubestellar/infra/.github/workflows/x.yml", "v7.1.0"): {SHA_GOOD}},
        )


class RepoScanTests(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.root)

    def _wf(self, name, *pins):
        return _write(
            self.root,
            os.path.join(".github", "workflows", name),
            _workflow(*pins),
        )

    def test_typo_class_fails(self):
        """The #25649/#20357 class: two workflows, one version comment,
        two SHAs one hex digit apart."""
        self._wf("a.yml", f"actions/setup-node@{SHA_GOOD} # v7.1.0")
        self._wf("b.yml", f"actions/setup-node@{SHA_TYPO} # v7.1.0")
        violations = GATE.check_all(Path(self.root))
        self.assertEqual(len(violations), 1)
        self.assertIn("actions/setup-node", violations[0])
        self.assertIn("v7.1.0", violations[0])
        self.assertIn(SHA_TYPO, violations[0])

    def test_two_versions_pass(self):
        self._wf("a.yml", f"actions/setup-node@{SHA_GOOD} # v7.1.0")
        self._wf("b.yml", f"actions/setup-node@{SHA_V72} # v7.2.0")
        self.assertEqual(GATE.check_all(Path(self.root)), [])

    def test_same_sha_two_version_comments_passes(self):
        """docker/setup-buildx-action v4 and v4.4.0 both resolve to the
        same commit today (the v4 tag moved onto v4.4.0); a SHA shared
        across two version labels is not a divergence."""
        self._wf("a.yml", f"docker/setup-buildx-action@{SHA_GOOD} # v4")
        self._wf("b.yml", f"docker/setup-buildx-action@{SHA_GOOD} # v4.4.0")
        self.assertEqual(GATE.check_all(Path(self.root)), [])

    def test_generated_lock_files_are_excluded(self):
        """The gh-aw lock workflows carry their own pin population from
        `gh aw compile`; a hand-patch would be overwritten by the next
        compile, so a divergence there must not fire."""
        self._wf("a.yml", f"actions/setup-node@{SHA_GOOD} # v7.1.0")
        lock = _write(
            self.root,
            os.path.join(".github", "workflows", "agent.lock.yml"),
            "# gh-aw-metadata: {...}\n"
            "# This file was automatically generated by gh-aw. DO NOT EDIT.\n"
            + _workflow(f"actions/setup-node@{SHA_TYPO} # v7.1.0"),
        )
        self.assertTrue(os.path.exists(lock))
        self.assertEqual(GATE.check_all(Path(self.root)), [])

    def test_disabled_workflows_are_included(self):
        """A typo that rides back in when a .yml.disabled workflow is
        re-enabled is caught while it is still inert."""
        self._wf("a.yml", f"actions/setup-node@{SHA_GOOD} # v7.1.0")
        self._wf("b.yml.disabled", f"actions/setup-node@{SHA_TYPO} # v7.1.0")
        self.assertEqual(len(GATE.check_all(Path(self.root))), 1)

    def test_missing_workflow_dir_is_clean(self):
        self.assertEqual(GATE.check_all(Path(self.root)), [])


class RealTreeAndCliTests(unittest.TestCase):
    def test_real_tree_scans_clean(self):
        """The repo's own workflows hold one SHA per (action, version)
        key - the gate lands holding its floor, not waiving it."""
        proc = subprocess.run(
            [sys.executable, SUT],
            capture_output=True, text=True,
            cwd=os.path.join(HERE, "..", ".."),
        )
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertIn("OK", proc.stdout)

    def test_cli_exit_code_is_one_on_typo(self):
        with tempfile.TemporaryDirectory() as root:
            _write(
                root,
                os.path.join(".github", "workflows", "a.yml"),
                _workflow(f"actions/setup-node@{SHA_GOOD} # v7.1.0"),
            )
            _write(
                root,
                os.path.join(".github", "workflows", "b.yml"),
                _workflow(f"actions/setup-node@{SHA_TYPO} # v7.1.0"),
            )
            proc = subprocess.run(
                [sys.executable, SUT, "--root", root],
                capture_output=True, text=True,
            )
        self.assertEqual(proc.returncode, 1)
        self.assertIn("FAIL", proc.stderr)

    def test_cli_exit_code_is_zero_on_clean(self):
        with tempfile.TemporaryDirectory() as root:
            _write(
                root,
                os.path.join(".github", "workflows", "a.yml"),
                _workflow(f"actions/setup-node@{SHA_GOOD} # v7.1.0"),
            )
            proc = subprocess.run(
                [sys.executable, SUT, "--root", root],
                capture_output=True, text=True,
            )
        self.assertEqual(proc.returncode, 0)
        self.assertIn("OK", proc.stdout)


if __name__ == "__main__":
    unittest.main(verbosity=2)
