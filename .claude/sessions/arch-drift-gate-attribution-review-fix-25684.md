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
