# Session: scanner/fix-listviz-split-26439 (issue #26439)

- Fourth and last of the four splits the auto-qa complexity scan (#26439) recommended,
  following the merged #26466 (ArgoCDApplicationSets), #26467 (ArgoCDApplications) and
  #26468 (ComplianceFrameworks). ListVisualization.tsx went 402 -> 269 lines.
- One seam: the ListItem row component (130 lines: aiResource useMemo over the aiActions
  mapping config, column layout with width/align/primary emphasis, row numbers, the
  hover CardAIActions) to `ListVisualization.ListItem.tsx`, following the sibling-module
  shape the charts/*Renderer.tsx files establish for ChartVisualization in the same
  directory.
- File-split rules audit: the main file's one baselined raw-<select> violation stays in
  the main file (the <select> never moved; the ratchet compares per (file, rule) count),
  no violations moved with the extracted code, per-file import hygiene verified per symbol
  (CardColumnConfig moved to the ListItem import; renderCell/CardAIActions moved with it),
  brace/paren balance checked, JSX stays in .tsx, no test file renamed or split.
- The test twin __tests__/ListVisualization.test.tsx (32 tests) mocks
  ../../renderers and ../../../../cards/CardComponents at module paths that resolve
  identically from the sibling file's depth, so the moved row exercises through the
  public surface unchanged - no test change needed.
