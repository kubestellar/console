# Session: review-fix 25585 — knip6 driver-entry rationale correction (2026-12-09)

PR kubestellar/console#25585 (branch `strategy/knip6-baseline-entry`).

## What the review found
- The changelog fragment and base commit message justified dropping the
  `file:e2e-pipeline-test.ts` baseline row with "knip 6 stops reporting the
  file" (from the maintainer's 02:28Z comment on #25569, which read the
  pre-#25582 CI log where the v5-only flattener collected zero findings and
  ALL 37 rows read stale). CI disproves it: #25586 ran knip 6.50.0 with the
  row still present and its build-gate passed — impossible unless v6 still
  reports the file, because the gate exits 1 on any stale row.

## Measured ground truth (re-verified on this branch before pushing)
- knip 6.50.0 at #25586's head `01eb8312` reports 36 unused files INCLUDING
  `e2e-pipeline-test.ts`; the only finding the 5→6 bump retires is
  `netlify/edge-functions/seo-meta.ts` (v6's Netlify plugin registers
  edge-function files as production entries), which #25586 removed.
- On this PR's tree (entry declared, row dropped): gate reports 35 findings,
  all match, exit 0; membership suite 11/11; v6-shape test 4/4;
  script-suite wiring 19/19; assemble-changelog tests 18/18.

## What was pushed (head `dcdea0498`, force-with-lease over `d3c544046`)
- `c0db468d` — base commit f64d4d69 reworded (same author/strategist, same
  tree): knip-6 claim replaced with the version-independent-tolerance
  rationale + explicit correction note.
- `2c85a3f8` — scanner-3's fragment-rationale fix (d3c544046) replayed.
- `dcdea0498` — new commit fixing the fragment's residual stale version
  claim ("pinned knip 5.62.0" → the branch's actual 6.50.0 pin, v5 result
  attributed to the original pre-rebase branch). Hive-Fix-Attempt: 1/6.
- PR body rewritten: withdrawn framing stated explicitly, verified facts
  only, original hive trailer block preserved.

## Operational notes
- The `/tmp/console` checkout is shared across concurrent agents — a
  checkout race moved HEAD to `pr-25591` mid-amend, which briefly rewrote
  another agent's commit message LOCALLY (trees identical, nothing pushed;
  ref restored to `c2da4155e`, no remote effect). Always verify
  `git log -1 --format='%an %s'` before amending in a shared checkout, or
  use a dedicated `git worktree`.
- scanner-3 pushed d3c544046 (fragment fix) while I worked; fetched before
  pushing and replayed rather than clobbering.
