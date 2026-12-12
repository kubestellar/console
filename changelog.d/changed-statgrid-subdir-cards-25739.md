- Migrated the thirteen subdirectory card families' stat grids to the
  shared `StatGrid` component (#25739's repeated-layout finding):
  `console-missions` (ConsoleHealthCheckCard, OfflineStatusDisplay),
  `coredns_status`, `enterprise-compliance`, `failover_timeline`,
  `intoto_supply_chain` (2 sites), `kagenti`, `llmd`
  (LLMdAIInsights.InsightCard, LLMdConfigurator), `openfeature_status`,
  `pipelines`, `trestlescan` and `workload-monitor` (2 sites) each
  carried the exact duplicated `grid grid-cols-2 @md:grid-cols-3 gap-2`
  wrapper the `StatGrid` component exists to replace. Sixteen sites now
  read `<StatGrid cols={3} gap={2}>` with per-site extras (margins, text
  sizing) riding the `className` prop, so the responsive stat-grid
  contract changes in one place instead of many. `StatGrid` now also
  forwards extra div props (matching `CardStatGrid`'s rest-spread) so
  `OfflineStatusDisplay` keeps its `data-demo` marker, which the
  auth-bypass e2e check queries. `KVCacheMonitor.utils.ts`'s
  `getGaugeGridClass` is deliberately untouched: it computes a
  stats-count-dependent class ladder (flex, gap-8/6/3/4) with its own
  unit tests, not a static duplicated wrapper.
