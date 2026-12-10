#!/usr/bin/env python3
"""Gate: an action pinned under one version comment must keep one SHA.

This repository pins third-party actions to immutable commit SHAs with
``# vX.Y.Z`` version comments throughout ``.github/workflows/`` (the
OpenSSF Scorecard discipline the tap's gate landed first,
kubestellar/homebrew-tap#842). The 2026-12-10 ``Stellar GA Criterion
1 Verify`` failure (issue #25649, run 48467342116) showed the gap in
that discipline on this repository: the workflow pinned
``actions/setup-node@949feb...491a4bab...`` where the other 52
workflows pin the real v7.1.0 commit ``949feb...491c4bab...`` (one
hex digit differs), and the runner failed before the job's first step
with ``Unable to resolve action ... unable to find version`` - a
startup failure whose log line names no file and carries no actionable
context. The typo was invisible to actionlint (a 40-hex-digit string
is a syntactically valid ref) and to every gate in this repository;
the second instance of the class after #20357's
``actions/checkout`` typo.

The same action pinned under the SAME version comment to two different
SHAs is always a smell: either a typo of this class, or an
unreconciled version mix nobody noticed. This gate fails CI while any
(action, version-comment) pair maps to more than one distinct SHA
across the hand-written workflows under ``.github/workflows/``,
aggregated over the whole repository (the #25649 typo lived in a
workflow with a single setup-node use, so per-file consistency could
not see it). Keying on the version comment is what lets the gate
coexist with this repository's legitimate multi-version populations:
``actions/setup-node`` is pinned under both ``v7.1.0`` and ``v7.2.0``
(54 sites), and ``actions/github-script`` under ``v9.0.0`` and bare
``v9``, without either population being a defect. The tap's
repo-wide-SHA-uniqueness shape (kubestellar/homebrew-tap
``scripts/check_workflow_action_pins.py``) would fail on both.

Generated files are out of scope: ``*.lock.yml`` workflows carry
``gh-aw-metadata`` headers and ``DO NOT EDIT`` markers, are recompiled
by ``gh aw compile``, and hold their own pin population (the compiler
resolves versions); a hand-patch to satisfy this gate would be
overwritten by the next compile. ``.yml.disabled`` files are included:
a typo that rides back in when the workflow is re-enabled is caught
while it is still inert.

It deliberately does NOT resolve SHAs against the upstream repository
(no network in CI, and a deleted upstream ref is a different incident
class); it enforces internal consistency only, which is exactly the
property the #25649 and #842 incidents broke.

Usage: ``python3 scripts/check_workflow_action_pins.py [--root DIR]``
Exit codes: 0 clean, 1 divergence found, 2 usage error.
"""
from __future__ import annotations

import argparse
import re
import sys
from collections import defaultdict
from pathlib import Path

WORKFLOW_DIR = ".github/workflows"

# `uses:` targets, including indented job-step uses and top-level
# reusable-workflow calls. Captures the action token
# (owner/repo[/path]), the ref after `@`, and the optional trailing
# version comment. Local actions (`./.github/actions/...`) carry a
# leading `./`, which the action token cannot start with, so they never
# match and are skipped. Same shape as the tap gate's USES_RE.
USES_RE = re.compile(
    r"^\s*(?:-\s+)?uses:\s*"
    r"([\w.-]+/[\w.-]+(?:/[\w.-]+)*)@(\S+)\s*(?:#\s*(\S+))?\s*$",
    re.MULTILINE,
)

FULL_SHA_RE = re.compile(r"^[0-9a-f]{40}$")

# A version comment must look like a tag (``v7.1.0``, ``v9``, ``v7``)
# for the (action, version) key to be meaningful. The gh-aw locks'
# setup action carries its own SHA as the "version" comment
# (``github/gh-aw-actions/setup@<sha> # <sha>``), which the FULL_SHA
# test on the comment rejects, so a versionless pin never forms a key
# and cannot fire the gate either way.
VERSION_COMMENT_RE = re.compile(r"^v\d+(\.\d+)*$")


def action_pins(text: str) -> dict[tuple[str, str], set[str]]:
    """Map each (action, version-comment) pair to its set of SHAs.

    Refs that are not full 40-hex SHAs (floating tags, branches) are
    skipped: mixing a floating tag with a pinned SHA is a Scorecard
    finding, not this gate's concern. Pins whose trailing comment is
    absent or not tag-shaped are skipped too: without a version label
    there is no same-version population to compare against.
    """
    pins: dict[tuple[str, str], set[str]] = defaultdict(set)
    for match in USES_RE.finditer(text):
        action, ref, version = match.group(1), match.group(2), match.group(3)
        if not FULL_SHA_RE.match(ref):
            continue
        if version is None or not VERSION_COMMENT_RE.match(version):
            continue
        pins[(action, version)].add(ref)
    return dict(pins)


def repo_pins(root: Path) -> dict[tuple[str, str], set[str]]:
    """Map each (action, version) key to the SHAs used across the repo.

    Scans ``.yml`` and ``.yml.disabled`` files, skipping the generated
    ``*.lock.yml`` workflows (their pins come from ``gh aw compile``,
    and a hand-patch would be overwritten by the next compile).
    """
    pins: dict[tuple[str, str], set[str]] = defaultdict(set)
    wf_dir = root / WORKFLOW_DIR
    if not wf_dir.is_dir():
        return dict(pins)
    paths = sorted(wf_dir.glob("*.yml")) + sorted(wf_dir.glob("*.yml.disabled"))
    for path in paths:
        if ".lock.yml" in path.name:
            # Generated by gh-aw compile, live or disabled; the next
            # compile would overwrite any hand-patch.
            continue
        for key, refs in action_pins(path.read_text(encoding="utf-8")).items():
            pins[key].update(refs)
    return dict(pins)


def inconsistent_pins(
    pins: dict[tuple[str, str], set[str]],
) -> dict[tuple[str, str], set[str]]:
    """Return only the (action, version) keys pinned to >1 SHA."""
    return {key: refs for key, refs in pins.items() if len(refs) > 1}


def check_all(root: Path) -> list[str]:
    """Human-readable violations across all workflows (empty = clean)."""
    violations: list[str] = []
    for (action, version), refs in sorted(inconsistent_pins(repo_pins(root)).items()):
        violations.append(
            f"{action} pinned under {version} resolves to {len(refs)} "
            f"different SHAs: {', '.join(sorted(refs))}"
        )
    return violations


_GATE_NAME = "workflow action-pin gate"
_REMEDY = (
    "One action is pinned under the same version comment to more than "
    "one commit SHA. One of the SHAs is a typo (the #25649 / #20357 "
    "'Unable to resolve action' startup-failure class: actionlint "
    "cannot see a 40-hex-digit typo) or an unreconciled version mix; "
    "re-pin every occurrence to the same SHA and keep the version "
    "comment in sync."
)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--root", default=".", help="repository root (default: cwd)")
    args = parser.parse_args(argv)

    root = Path(args.root).resolve()
    violations = check_all(root)
    if not violations:
        print(f"{_GATE_NAME}: OK")
        return 0
    print(f"{_GATE_NAME}: FAIL", file=sys.stderr)
    print(_REMEDY, file=sys.stderr)
    for line in violations:
        print(f"  {line}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
