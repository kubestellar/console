# Session: review-fix of scanner/fix-26586 (PR #26603, 2026-12-27)

Follow-up commit b6a602aad on PR #26603 (issue #26586) fixing four review
findings against the fold-honesty gate as merged at f2ddbcf9.

- Finding 1 (correctness/medium, rename bypass): the consumed-fragment
  list came from `git diff --name-status` filtered by `D` status, but
  git's rename detection is on by default, so moving a fragment out of
  `changelog.d/` emitted `R100` and the filter skipped it - a full
  bypass (reproduced: `git mv` to `archive/` exited 0 "nothing to
  check"). NOTE: the reviewer's suggested fix (pure `ls-tree` base
  minus head) is itself wrong for rename WITHIN the directory - a
  `fixed-x.md` -> `fixed-y.md` rename puts the old name in baseNames
  only and the pure-listing derivation misreads it as consumed (my new
  test caught this while implementing). Final derivation: tree
  listings give names that left the directory, plus a
  `changelog.d/`-SCOPED diff (`-- changelog.d/`) whose renames can only
  pair within the directory (the pathspec excludes outside
  destinations, so a move OUT shows as plain `D` there, a rename
  WITHIN shows as `R100` with both ends inside) - the R lines' old
  paths are excluded from the consumed set. Both shapes verified.
- Finding 2 (correctness/low, dead catch): `git()` calls `fail()` which
  `process.exit(2)`s, so both CHANGELOG.md read try/catches were
  unreachable. Added `gitShowOrNull` (returns null on does-not-exist
  git errors, fail-closed on anything else); head-without-CHANGELOG
  consuming fragments now reports the finding per file (exit 1).
- Finding 3 (correctness/low, whole-file exemption): the already-folded
  exemption scanned the ENTIRE base CHANGELOG.md while the assembler
  duplicate-skip reads only `[Unreleased]` (verified in
  assemble-changelog.mjs foldFragments), so a bullet found verbatim
  only in a historical release section false-passed. Scoped to
  `extractUnreleased(baseText)`; RELEASING.md and the workflow comment
  updated to state the scoped contract.
- Finding 4 (correctness/low, usage test): the old test passed
  `(undefined, undefined)` to spawnSync - coerced to the literal
  strings, exercising the sha-not-present path, never the argv guard.
  Reworked `runGate(cwd, args=[])` array form; zero-arg, three-arg and
  dash-arg shapes now assert the usage message itself.

Suite 9 -> 15 cases, all green. Real-tree replays still hold: daily
fold 76c640b2d..28a39586d exit 0 (27 fragments), defective #26585 head
84b0e97c3 exit 1 naming the fragment, repaired 8b95e99c2 exit 0.
Assembler (19), fragment-presence (9), doc-cited-paths-drift (5),
release-changelog (13), script-suite-wiring (19 shell + --strict
zero backlog) all green. check-go-format-ratchet.test.sh shows
"2 passed, 8 failed" identically with the fix stashed - pre-existing
/tmp write-permission sandbox artifact, not this change.
