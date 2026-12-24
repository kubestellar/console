# Session: scanner/fix-argocd-apps-split-26439 (issue #26439)

- Second of the four splits the auto-qa complexity scan (#26439) recommended, following the
  merged #26466 (ArgoCDApplicationSets). ArgoCDApplications.tsx went 461 -> 353 lines.
- Two seams, both the sibling's established patterns: the guided-mission launcher closure
  moved to `useArgoAppGuidedMission.ts` (the `useAppSetGroupMission` shape: useCallback over
  `useMissions().startMission`, module-path mocks in the test twin resolve identically), and
  the per-Application row JSX moved to `ArgoCDApplications.AppRow.tsx` (the `GroupsPanel`
  shape: presentational component, parent passes onDrill/onLaunchMission/onSync callbacks).
- The row's `appKey` derivation and `isThisAppSyncing` read stayed split as they were: the
  parent still computes the key for `activeSyncTarget` matching and passes the boolean; the
  row derives the key again for the onSync callback argument. Same values, unchanged behaviour.
- File-split rules audit: no baselined violations moved (the main tsx had zero baseline
  entries; the test twin's one raw-input violation stays in the untouched test file), per-file
  import hygiene verified by symbol-count grep on all three files, brace/paren balance checked,
  JSX stays in .tsx, no test file renamed or split.
- drillWired INVENTORY count is unaffected: `useDrillDownActions` stays imported by the main
  .tsx, and the new files are a .ts hook plus an .tsx that does not import it.
- The twin suite (34 tests, mocks at module paths) exercises both moved seams through the
  public surface unchanged - mission tests, sync-now tests, drill-down tests - so no test
  change was needed. The `needs-tests` label #26466 carried was informational only.
