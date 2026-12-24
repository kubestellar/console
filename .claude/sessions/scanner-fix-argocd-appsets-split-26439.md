# Session: scanner/fix-argocd-appsets-split-26439 (PR #26466, issue #26439)

- First of the four splits the auto-qa complexity scan (#26439) recommended; the other
  three (ArgoCDApplications, ComplianceFrameworks, ListVisualization) stay for later
  cycles, one component per PR per the issue's PR guidance.
- Chose the two seams the repo already established: ArgoCDApplications.config.ts is the
  sibling pattern for the constants module, and the group-mission launcher was a pure
  closure passed straight to ArgoCDApplicationSetsGroups.onLaunchMission - typed on the
  AppSetRolloutGroup the panel passes.
- File-split rules audit: no baselined violations on the moved code (the main tsx had
  zero baseline entries; the test twin's raw-input violation stays in the untouched test
  file), per-file import hygiene verified by grep (all 30 imports used), brace/paren
  balance checked, JSX stays in .tsx, no test file renamed.
- The twin suite exercises the moved launcher through the public surface (mission tests
  at lines 395-455), so no test change was needed - behaviour unchanged.
