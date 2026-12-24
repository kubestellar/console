# Session: scanner/fix-compliance-frameworks-split-26439 (issue #26439)

- Third of the four splits the auto-qa complexity scan (#26439) recommended, following the
  merged #26466 (ArgoCDApplicationSets) and #26467 (ArgoCDApplications).
  ComplianceFrameworks.tsx went 404 -> 231 lines.
- Two seams: the presentational block (badges, ScoreRing, CheckRow, ControlAccordion,
  FrameworkCard) to `ComplianceFrameworks.parts.tsx`, and the #9769 lightweight
  useClusterNames hook to `ComplianceFrameworks.hooks.ts`. Both follow the compliance
  directory's own established shapes (SBOMDashboard.styles.tsx / SLSADashboard.styles.tsx
  for presentational parts, the shared useAutoRefresh.ts for page hooks).
- File-split rules audit: the main file's two baselined raw-<select> violations stay in the
  main file (the ratchet compares per (file, rule) count, and the <select> never moved), no
  violations moved with the extracted code (grep verified none of the moved symbols carry
  baseline entries under the new path), per-file import hygiene verified per symbol,
  brace/paren balance checked, JSX stays in .tsx, no test file renamed or split.
- The test twin ComplianceFrameworks.test.tsx (11 tests) mocks at module paths
  (../../hooks/useComplianceFrameworks, ../../hooks/mcp/shared) and renders through
  ComplianceFrameworksContent, so both moved seams exercise through the public surface
  unchanged - no test change needed.
