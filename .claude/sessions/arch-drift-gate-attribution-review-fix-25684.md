# Session: review-fix 25684 — self-pair skip compares run-block identity (2026-12-11)

PR kubestellar/console#25684 (branch `arch/drift-gate-attribution-fix`), review-fix
attempt 1 of 6, fix commit on top of head `1c1bebe60`.

## What the review found (both findings measured and confirmed)
- correctness/medium: the same-block sibling skip in
  `scripts/check_workflow_inline_drift.py` compared site LABELS
  (`file + step name`, no job component). Step names repeat across jobs
  (15 workflows in this tree), so the skip suppressed REAL cross-job
  drift pairs. Measured on the head tree: the skip removed 25 pairs —
  23 genuine same-run-block siblings plus 2 cross-job pairs formed by
  auto-qa-tuner.yml's three `Commit tuning config` steps
  (`daily-feedback`@360 / `weekly-analysis`@641 / `cncf-intelligence`@965),
  drifted copies of one paste (the daily/weekly/cncf quoted literals).
  The PR body's "23 self-pairs ... inside ONE run block" mischaracterized
  those two.
- docs-currency/low: module docstring calibration paragraph 4 said the
  skip is for statements "inside ONE run block" while the code compared
  labels (same root cause).

## The fix (both findings, one root cause)
1. `_iter_run_blocks` now yields `(site_label, block_id, run_body)`;
   `block_id` = `(file name, run ordinal)` — the run block's identity.
2. The sibling skip in `check_all` compares `block_id`, never the label.
3. Site labels gained the job component (`file: job/step`), tracked by a
   new `_JOB_LINE_RE` gated on the top-level `jobs:` key. This matters
   because the two restored pairs otherwise warn as "Commit tuning
   config and Commit tuning config" — unfindable and reads as a
   self-pair. Verified no 2-space keys under other top-level sections
   get misparsed (env/defaults checks), no run block loses its job
   (453/453 blocks parse a job).
4. Docstring calibration paragraph 4 and the audit intro now say
   "run block cannot drift against itself", name the identity
   comparison, and state the 25 = 23 + 2 decomposition.

## Measured results on the fixed tree
- Warning set: 35 -> 37 pairs (the two restored cross-job pairs, now
  named `auto-qa-tuner.yml: cncf-intelligence/Commit tuning config` vs
  daily-feedback / weekly-analysis). Gate exits 0 warning-only.
- 0 pairs whose two labels are identical; 0 misjudged skip decisions
  (checked every gate skip/report against the ideal per-block-set
  decision on the real tree).

## Tests (23/23 green; the two new ones red against the unpatched gate)
- `test_same_named_steps_in_different_jobs_do_drift_report` — synthetic
  two-job same-step-name drift: must report, not suppress; labels must
  be job-qualified and distinct.
- `test_real_tree_reports_the_cross_job_commit_tuning_family` — real
  tree: exactly 2 `Commit tuning config` pairs, naming all three jobs.
- Ceiling in `test_real_tree_warnings_never_pair_a_step_with_itself`
  raised 35 -> 37, with a comment noting the guard compares
  job-qualified labels, not the identity the skip compares (the
  reviewer's note that the first landing's audit couldn't see the
  suppression because it checked the same labels the skip did).
- Edge cases verified out-of-band: same-name drift across two jobs in
  ONE file reports with distinct labels; identical cross-job copies
  still pass (ratchet holds); dotted job names, env-before-jobs
  misparse safety.

## Out of scope (left alone deliberately)
- The "53 pairs" comment at `WARNING_ONLY` and "60 drifted pairs" in
  pre-merge-gate.yml predate this PR (blamed to ce36ba75f / earlier
  wiring) — not a review finding.
- changelog.d fragment updated in place (this PR's own file) to carry
  the corrected decomposition, 60->37, and the six red-first cases.

## Attempt 2 (2026-12-11): the two remaining review findings

The reviewer rejected attempt 1's out-of-scope defense for the
pre-merge-gate count and found a latent hole in the identity skip;
both fixed on top of head `6afcca908`.

- correctness/low (the workflow comment): the wiring comment beside
  `python3 scripts/check_workflow_inline_drift.py` in
  pre-merge-gate.yml still said "60 drifted pairs today" — accurate
  at merge-base `76e7f0d`, falsified by THIS PR (the gate reports 37
  at the head; docstring, changelog fragment and test ceiling all
  said 37). Attempt 1 wrongly filed it as pre-existing: a comment
  true before the PR and false because of the PR is a defect the PR
  introduces. Fixed to "37 drifted pairs today" (attempt-1 note's
  out-of-scope bullet retracted accordingly — the "53 pairs" comment
  at `WARNING_ONLY` in the gate script is the pre-#25601 count and
  stays, as do the historical "60 landing-day" citations that
  describe past measurements).
- correctness/low (the sibling skip's first-site comparison):
  `check_all` gated the skip on `first_sites[0][1] ==
  other_sites[0][1]` — each variant's FIRST representative only.
  Shape: block 1 carries sibling variants A and B (the shape the
  skip exists for), block 2 carries a copy of A; both first
  representatives sit in block 1, the skip fires, and the genuine
  cross-block pair (block 2's A vs block 1's B) is never reported.
  Reproduced both directions at the head (0 violations where one
  real pair exists). Fixed per the finding: the skip now fires only
  when NO cross-block combination exists between the two site lists
  (`pair = next((a, b) for a in first_sites for b in other_sites if
  a[1] != b[1]), None)`; `if pair is None: continue`), reporting
  `(pair[0][0], pair[1][0], first_text, other_text)`.

### Measured on the fixed tree
- The real-tree 37-pair warning set is byte-identical to the
  pre-fix set (diff clean) — no group in the tree changes decision,
  matching the reviewer's own audit (0 missed pairs of the ideal
  per-block-pair combinations).
- Re-audit of skip decisions against the ideal cross-block-exists
  decision on every pair the gate structurally evaluates
  (first-variant vs each other variant, per fingerprint group):
  0 ideal-but-silent, 0 silent-but-ideal, 37/37 agreement. The 15
  cross-block variant pairs not involving the first variant remain
  outside the one-pair-per-variant-pair reporting shape (pre-
  existing, deliberately preserved per the finding).
- The reproduction now reports 1 violation in both directions and
  both orderings, naming the two different steps.

### Tests (24/24 green; the new case red against the unpatched gate)
- `test_sibling_pair_plus_later_copy_still_reports_the_cross_block_pair`
  — synthetic two-step workflow, both variants copied and both
  block orderings (4 sub-cases): must report exactly 1 cross-block
  pair naming both steps; red against the first-site-only skip.
- Removed the redundant pure-sibling-passes duplicate I first wrote
  (it re-tested `test_a_step_is_never_reported_against_itself`
  verbatim).
- Docstring calibration 4, the gate's inline skip comment, the test
  file's section comment, and the changelog fragment updated; the
  changelog now says seven red-first cases (the sibling-pair-plus-
  later-copy shape added).
