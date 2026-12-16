# Session: scanner/fix-25883-ineffective-dynamic-imports (PR #25956)

- Issue #25883 remainder work: INEFFECTIVE_DYNAMIC_IMPORT cleanup (the lever the
  2026-12-16 02:24 verification named).
- Analysis tools: eager-graph walker (node script replicating
  entry-chunk-imports.test.ts logic) + the perf run's chunk-modules.json
  artifact (run 49752574604, artifact perf-chunk-modules id 16977386090).
- Key facts: cardRegistry barrel is eagerly reachable via 6 static importers
  (DashboardComponents, useDashboardPageState, dashboardHooks, DashboardState,
  dashboardUtils, SharedSortableCard) - intentional landing set, do NOT remove;
  app-routes is 2,617 kB raw with 62 cards modules + 32 registry modules in it.
- Fixed: 4 leaf reads (main.tsx x2, useAppSideEffects prefetchCardChunks,
  prefetchDashboard, Welcome), isCardTypeRegistered/getRegisteredCardTypes
  moved to cardRegistry.dynamic (barrel re-exports), DashboardGrid deep-imports
  UnifiedCard, pod-drilldown barrel no longer imported by PodDrillDown trio.
- prefetchDemoCardChunks still dynamic-imports the barrel (intentional, 32
  card modules list belongs with the assembler).
- NOT touched: Dashboard.tsx/Clusters.tsx eager pairs (intentional landing),
  the 6 static barrel importers (blank-cards risk), animation-globe/echarts/
  xterm/msw vendor chunks (single third-party libs, already lazy).
- Next slice for #25883 if wanted: route-level splitting of app-routes is
  still rejected by the anti-skeleton history; the vendored chunks are at
  their natural shape.
