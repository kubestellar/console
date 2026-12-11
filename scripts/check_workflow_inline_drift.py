#!/usr/bin/env python3
"""Gate: identical inline workflow logic must not drift between its copies.

Issue #25598 (the accepted console-marketplace#1245 class, this
repository's instance): the same shell/jq logic pasted inline at
multiple ``.github/workflows/*.yml`` sites drifts silently, because no
existing gate can see the copies — ``.jscpd.json`` covers only ``pkg``
and ``cmd`` with ``format: ["go"]`` (no YAML, no ``.github/``), and the
mjs suites pin one copy's *behavior* from a fixture, not the *identity*
of the copies. The live instance here is the env-select dedup
selection pasted at five sites (``workflow-failure-issue.yml:82``,
``main-broken.yml:176``, ``scheduled-workflow-liveness.yml:104``,
``startup-failure-patrol.yml:120`` and ``:216``) — byte-identical at
filing time, but the sibling repos already lived the failure mode:
console-marketplace's four copies drifted between the two commits of
the same PR (#1244), which is what prompted the #1245 ruling this
port applies, and the fix there (the ``select-tracker`` mode this
PR's other half ports) landed with a copy-identity gate beside it.

This gate is that gate, ported from
``kubestellar/console-marketplace``'s
``scripts/check_workflow_inline_drift.py`` (PR #1247, 16 pytest
cases) with two console-specific calibrations measured on this
repository's 125 workflows:

1. ``echo``/``printf`` statements are dropped entirely (the
   marketplace shape reports 178 raw pairs here, 125 of them the
   ``nil-safety.yml`` echo-list family: long message strings are
   common shell vocabulary, not pasted logic — the founding class is
   pasted *commands*, and a gate that fires on every long echo line
   is a gate everyone ignores).
2. The first landing is **warning-only** (``WARNING_ONLY = True``),
   the same one-release-window shape the owner picked for the
   console-marketplace#1200 gate ruling: violations print as
   ``::warning::`` and the gate exits 0, so the tree's 53 existing
   drifted pairs become visible without breaking CI; flipping
   ``WARNING_ONLY`` to ``False`` after a green window turns them into
   failures (the ratchet only tightens).

Three further calibrations were added when the docs repository's
audit of the same ported gate (kubestellar/docs#7892) found the
walker misnaming sites, and the audit was repeated here (measured on
this tree at the fix landing: 60 warning pairs, 25 of them removed
by the sibling skip — 23 genuine same-run-block sibling pairs plus
the two cross-job drift pairs the label-comparing first version of
that skip wrongly bundled with them — the rest largely
misattributed):

3. **Site attribution must not skip the terminator line.** The
   original loop advanced past the line that ends a run block, so the
   next step's ``- name:`` was never matched and every statement
   after the first run block in a workflow inherited the first step's
   name (measured here: ``main-broken.yml`` statements reported under
   ``Resolve Build Sheriff``, ``startup-failure-patrol.yml``
   statements under ``List startup_failure runs in the lookback
   window``). A warning that names the wrong step sends the
   maintainer to the wrong place, and the founding-class value of the
   gate is the site names.
4. **A run block cannot drift against itself.** Two same-shaped
   statements inside ONE run block (``auto-qa.yml``'s same-step
   check-command family) are sibling commands of one step, not copies
   at two sites; the drift class is copies at DIFFERENT sites, so
   same-run-block pairs are skipped. The skip compares run-block
   IDENTITY (file name + per-file run ordinal), never the site label:
   a label is ``file + job + step name`` and step names repeat across
   jobs (15 workflows in this tree), so the first landing of this skip
   compared labels and suppressed the two REAL cross-job drift pairs
   ``auto-qa-tuner.yml``'s three ``Commit tuning config`` steps
   (``daily-feedback``/``weekly-analysis``/``cncf-intelligence``,
   drifted copies of one paste) form — invisible even after a
   ``WARNING_ONLY`` enforcement flip. Site labels therefore carry the
   job component, so a warning names the job a repeated step name
   lives in. The identity comparison must hold for EVERY site
   combination of the two variants, not just each variant's first
   representative: a sibling pair in one block plus a copy of one
   variant in another block is a real cross-block pair, and a
   first-site-only comparison (this fix's review finding) skipped it
   entirely.
5. **``*.lock.yml`` files are out of scope.** They are gh-aw COMPILED
   artifacts ("DO NOT EDIT", regenerated from their sources): a
   divergence between two locks is a compiler-version or source
   difference, never hand drift, and reporting it sends a maintainer
   to edit a file the header forbids editing. This tree carries two
   (``auto-triage.lock.yml``, ``implement-fix.lock.yml``); the
   ``*.yml`` glob already matches them, so they are filtered out.

What this gate checks
---------------------
Every ``run:`` block in every hand-authored workflow (``*.yml``,
excluding ``*.lock.yml``) is split into ``run``
statements (the same line-based split shell uses), each statement is
normalized (assignments to ``run``-local variables like
``SEARCH_TITLE`` are dropped, surrounding whitespace collapsed,
``echo``/``printf`` output vocabulary dropped), and statements of at
least ``MIN_STATEMENT_TOKENS`` shell tokens are fingerprinted. When
the same fingerprint appears at two or more sites, the copies must be
**byte-identical after normalization**; the gate reports both sites
when they diverge. Identical copies pass — the five dedup sites today
are identical after ``$VAR`` masking (``main-broken``'s
``$INCIDENT_LABEL`` vs ``$LABEL`` is a variable name, not behavior),
which is the ratchet holding, not a miss.

Deliberately out of scope: ``uses:``/``with:`` blocks, ``env:`` maps,
comment lines, ``echo``/``printf`` statements, statements below
the token floor (a two-token line is not a copy, it is the language),
same-run-block statement pairs, and compiled ``*.lock.yml`` artifacts.
The gate compares only shell statements inside ``run:`` blocks, which
is where the pasted-logic class lives.

Usage: ``python3 scripts/check_workflow_inline_drift.py [--root DIR]``
Exit codes: 0 clean (or warnings-only), 1 divergence found while
enforcing, 2 usage error.
"""
from __future__ import annotations

import argparse
import re
import sys
from collections import defaultdict
from pathlib import Path

WORKFLOW_DIR = ".github/workflows"

# A statement shorter than this many shell tokens is common shell
# vocabulary, not a pasted block; comparing it would fire on every
# `set -euo pipefail` pair in the tree.
MIN_STATEMENT_TOKENS = 12

# Warning-only first landing (the owner's #1200 ruling shape: one
# release window of visibility, then the enforcement flip). The 53
# pairs the calibrated gate reports on today's tree print as
# ::warning:: and exit 0; flip to False to enforce.
WARNING_ONLY = True

# Assignment to a run-local variable: the TARGET is site-specific
# plumbing (MATCHES=, EXISTING=, ISSUE_NUMBER=), but the VALUE is
# often the pasted block itself (``MATCHES=$(gh issue list ... --jq
# '...')`` is the founding #25598 instance), so the target is stripped
# and the command fingerprinted rather than the statement dropped.
_ASSIGN_RE = re.compile(r"^([A-Za-z_]\w*)=(.*)$", re.DOTALL)

# Shell variable references ($NAME, ${NAME}): masked in BOTH the
# identity key and the comparison text, because the five #25598 sites
# differ only in their variable names (EXISTING vs ISSUE_NUMBER,
# LABEL vs INCIDENT_LABEL) while sharing the command - a
# variable-name difference in a pasted block is not behavioral drift.
# Quoted string literal CONTENTS stay in the comparison text (the
# founding #1244 drift was inside a quoted jq program: two sites'
# warning cited the runbook, two did not) and are masked only in the
# identity key.
_VAR_RE = re.compile(r"\$\{?[A-Za-z_]\w*\}?")

# Output vocabulary, dropped: a long echo/printf line is a message,
# not logic, and 125 of the 178 raw pairs the marketplace shape
# reports on this tree are exactly that family (measured 2026-12-09;
# the nil-safety.yml echo list alone contributes most of them). The
# founding class is pasted COMMANDS; comparing messages would make
# the gate noise everyone ignores.
_OUTPUT_VOCAB_RE = re.compile(r"^(?:echo|printf)\s")

# Keyword/control lines and one-char tokens: plumbing, dropped.
_DROP_RE = re.compile(
    r"""^(?:local\s+[A-Za-z_][\w]*=|
        [A-Za-z_][\w]*\+\+|--|\{|\}|fi|then|else|do|done|esac|
        if\s|for\s|while\s|case\s|function\s
    )""",
    re.VERBOSE,
)

# The step-site label a violation names: file + job + step name when
# the enclosing ``- name:`` is parseable, else file + run-block
# ordinal. The JOB component is load-bearing, not decoration: step
# names repeat across jobs (15 workflows in this tree carry a
# duplicated ``- name:``), and a label without the job made the
# cross-job sibling-skip suppress real drift pairs (the
# auto-qa-tuner.yml ``Commit tuning config`` family) and made every
# warning naming two same-named steps unreadable as "X and X".
_NAME_LINE_RE = re.compile(r"^\s*-\s*name:\s*(.+?)\s*$")
_RUN_LINE_RE = re.compile(r"^\s*run:\s*[|>]?\s*$")
# A job key under ``jobs:``: two-space indented ``name:`` (jobs nest at
# exactly two spaces; deeper two-space-looking keys like a job's
# ``defaults:`` are past the run-block walker's concerns).
_JOB_LINE_RE = re.compile(r"^  ([A-Za-z_][\w-]*):\s*(?:#.*)?$")


def _split_statements(block: str) -> list[str]:
    """Split a run-block body into shell statements, line-based.

    Multi-line constructs (a ``$( ... )`` command substitution, a
    backslash continuation) are kept together by indentation
    heuristics only to the extent the copiers kept them together: the
    fingerprint compares normalized text, so what matters is that the
    same paste splits the same way at every site, which a line-based
    split of trailing-backslash-joined lines guarantees. Statements
    end at a line that does not end with ``\\``.
    """
    statements: list[str] = []
    current: list[str] = []
    for line in block.splitlines():
        stripped = line.rstrip()
        if not stripped.strip() or stripped.lstrip().startswith("#"):
            if current:
                statements.append("\n".join(current))
                current = []
            continue
        current.append(stripped)
        if not stripped.endswith("\\"):
            statements.append("\n".join(current))
            current = []
    if current:
        statements.append("\n".join(current))
    return statements


def _normalize(statement: str) -> str | None:
    """Return the fingerprintable form of one statement, or None.

    None means the statement is plumbing (a bare assignment like
    ``LABEL=workflow-failure``, a keyword line, a comment, an
    echo/printf message line, a too-short line) and does not
    participate in copy identity. An assignment whose VALUE is a
    command (``EXISTING=$(gh issue list ...)``) keeps its command:
    the target is stripped, the command is compared.
    """
    text = statement.strip()
    if not text:
        return None
    if _DROP_RE.match(text):
        return None
    assign = _ASSIGN_RE.match(text)
    if assign:
        text = assign.group(2).strip()
        if not text or not text.startswith("$"):
            # A plain value assignment (LABEL=workflow-failure) is
            # per-site plumbing, not copied logic.
            return None
        # Strip the command-substitution wrapper's leading $( so the
        # token floor counts the command itself.
        text = text.lstrip("$").lstrip("(")
    if _OUTPUT_VOCAB_RE.match(text):
        return None
    # Shell variables mask to a placeholder: variable-NAME differences
    # between copies are not behavioral drift (#25598's sites differ
    # in LABEL vs INCIDENT_LABEL).
    text = _VAR_RE.sub("$VAR", text)
    collapsed = re.sub(r"\s+", " ", text)
    if len(collapsed.split()) < MIN_STATEMENT_TOKENS:
        return None
    return collapsed


def _iter_run_blocks(workflow: Path):
    """Yield ``(site_label, block_id, run_body)`` for every run: block.

    ``block_id`` is the run block's identity for the sibling skip: the
    pair ``(file name, run ordinal)``, unique per run block in the
    tree. It is NOT the site label — labels carry the step name for
    the human and repeat when a step name repeats across jobs, which
    is exactly why the skip must compare identity, not labels (the
    pre-identity skip suppressed auto-qa-tuner.yml's three cross-job
    ``Commit tuning config`` pastes, the founding drift class).
    """
    lines = workflow.read_text(encoding="utf-8").splitlines()
    step_name = ""
    job_name = ""
    run_index = 0
    in_jobs = False
    i = 0
    while i < len(lines):
        line = lines[i]
        if line.strip() and not line[0].isspace():
            # A top-level key: track only whether jobs: began, so a
            # 2-space key under some OTHER top-level section (env:,
            # defaults:) is never mistaken for a job.
            if not line.startswith("#"):
                in_jobs = line.split("#", 1)[0].rstrip() == "jobs:"
        else:
            job_match = _JOB_LINE_RE.match(line)
            if in_jobs and job_match:
                job_name = job_match.group(1)
        name_match = _NAME_LINE_RE.match(line)
        if name_match:
            step_name = name_match.group(1)
        if _RUN_LINE_RE.match(line):
            run_index += 1
            body: list[str] = []
            i += 1
            while i < len(lines):
                # A run block's body is every following line that is
                # blank or indented at least as deep as the block's
                # own statements (10 spaces: the step list nests run
                # bodies two levels past the 6-space `run:` key).
                line = lines[i]
                indented = len(line) - len(line.lstrip(" "))
                if line.strip() == "" or indented >= 10:
                    body.append(line)
                    i += 1
                    continue
                break
            step = step_name or f"run #{run_index}"
            # The job component disambiguates repeated step names
            # across jobs (15 workflows here); a run block parsed
            # before any job key (none in this tree) keeps the
            # job-less form rather than mislabeling.
            site = (
                f"{workflow.name}: {job_name}/{step}"
                if job_name
                else f"{workflow.name}: {step}"
            )
            yield site, (workflow.name, run_index), "\n".join(body)
            continue
        i += 1


def collect_copies(root: Path) -> dict[str, list[tuple[str, tuple[str, int], str]]]:
    """Map each fingerprint to its ``[(site, block_id, normalized_text)]``.

    ``block_id`` rides along so the sibling skip in :func:`check_all`
    can compare run-block identity (file + run ordinal) — never the
    site label, which repeats when a step name repeats across jobs.
    """
    workflow_dir = root / WORKFLOW_DIR
    copies: dict[str, list[tuple[str, tuple[str, int], str]]] = defaultdict(list)
    if not workflow_dir.is_dir():
        return copies
    # ``*.lock.yml`` files are gh-aw COMPILED artifacts ("DO NOT
    # EDIT", regenerated from their source and pinned against it): a
    # divergence between two locks is a compiler-version or source
    # difference, never hand drift, and reporting it sends a
    # maintainer to edit a file the header forbids editing. The
    # founding class lives in hand-authored workflows only (docs
    # #7892 records the same exclusion with the double-scan the docs
    # landing additionally carried).
    for workflow in sorted(
        p for p in workflow_dir.glob("*.yml") if not p.name.endswith(".lock.yml")
    ):
        for site, block_id, body in _iter_run_blocks(workflow):
            for statement in _split_statements(body):
                normalized = _normalize(statement)
                if normalized is None:
                    continue
                key = _identity_key(normalized)
                copies[key].append((site, block_id, normalized))
    return copies


def _identity_key(normalized: str) -> str:
    """The copy-identity key: the statement's shape, not its literals.

    Two pasted copies of one block keep their structure but may drift
    a literal (the #1244 drift was inside a single-quoted jq program:
    two sites' warning cited the runbook, two did not; the #25598
    dedup block's jq tail is single-quoted too). The identity key is
    the normalized text with BOTH quote forms' literal contents
    replaced by ``"..."`` — the marketplace port masked double quotes
    only, which leaves a single-quoted jq tail in the key, so a pair
    drifted inside its jq program changes the KEY too and never forms
    a pair at all (the exact founding drift class sailing through
    unreported; caught by this port's red-first suite). A pair differs
    in key only when the *shape* differs, and a same-key pair with
    different text is exactly a drifted copy - the class this gate
    exists for.
    """
    double_masked = re.sub(r'"[^"]*"', '"..."', normalized)
    return re.sub(r"'[^']*'", "'...'", double_masked)


def check_all(root: Path) -> list[tuple[str, str, str, str]]:
    """Return one ``(site_a, site_b, text_a, text_b)`` per divergent pair."""
    violations: list[tuple[str, str, str, str]] = []
    copies = collect_copies(root)
    for _key, sites in sorted(copies.items()):
        if len(sites) < 2:
            continue
        texts: dict[str, list[tuple[str, tuple[str, int]]]] = defaultdict(list)
        for site, block_id, text in sites:
            texts[text].append((site, block_id))
        if len(texts) < 2:
            continue
        variants = sorted(texts.items())
        first_text, first_sites = variants[0]
        for other_text, other_sites in variants[1:]:
            # A run block cannot drift against itself: two
            # same-shaped statements inside ONE run block are sibling
            # commands of one step, not copies at two sites. The
            # drift class is copies at DIFFERENT sites (docs #7892
            # records the audited landing-day shape: healthz-monitor's
            # site-outage + kind/incident label pair reported as a
            # drifted pair of one step with itself). The comparison
            # is run-block IDENTITY (file + run ordinal), never the
            # site label: labels repeat when a step name repeats
            # across jobs (15 workflows in this tree), and comparing
            # them suppressed auto-qa-tuner.yml's two REAL cross-job
            # drift pairs — its daily-feedback/weekly-analysis/
            # cncf-intelligence ``Commit tuning config`` steps are
            # drifted copies of one paste, exactly the founding
            # class, and the label-based skip made them permanently
            # unreported.
            #
            # The skip holds only when NO cross-block combination
            # exists between the two variants' site lists — a pure
            # sibling pair. The first landing of this skip compared
            # only each variant's FIRST site's block, so a run block
            # carrying sibling variants A and B alongside a later run
            # block carrying a copy of A was skipped entirely (both
            # first sites were the sibling block), silencing the real
            # cross-block pair A@blk2 vs B@blk1 — same identity key,
            # divergent text, different blocks, exactly this gate's
            # drifted-copy definition. Any single cross-block pairing
            # between the two lists is therefore reported.
            pair = next(
                (
                    (a, b)
                    for a in first_sites
                    for b in other_sites
                    if a[1] != b[1]
                ),
                None,
            )
            if pair is None:
                continue
            violations.append(
                (pair[0][0], pair[1][0], first_text, other_text)
            )
    return violations


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--root", default=".", help="repository root (default: cwd)")
    args = parser.parse_args(argv)

    root = Path(args.root).resolve()
    violations = check_all(root)
    if violations:
        for site_a, site_b, text_a, text_b in violations:
            message = (
                f"drifted inline copy: {site_a} and {site_b} "
                f"carry the same block with divergent text:\n"
                f"  A: {text_a}\n  B: {text_b}\n"
                f"  extract the block into one tested scripts/ mode and "
                f"invoke it from every site (issue #25598)"
            )
            if WARNING_ONLY:
                print(f"::warning::check_workflow_inline_drift: {message}")
            else:
                print(f"::error::check_workflow_inline_drift: {message}", file=sys.stderr)
        if WARNING_ONLY:
            print(
                f"OK (warning-only): {len(violations)} drifted inline-copy "
                f"pairs reported as warnings (flip WARNING_ONLY to enforce; "
                f"statements >= {MIN_STATEMENT_TOKENS} tokens compared "
                f"across {WORKFLOW_DIR}/*.yml run blocks)"
            )
            return 0
        return 1
    print(
        "OK: no drifted inline workflow-logic copies "
        f"(statements >= {MIN_STATEMENT_TOKENS} tokens compared across "
        f"{WORKFLOW_DIR}/*.yml run blocks)"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
