- Migrated twelve more status cards' stat sections to the shared
  `StatGrid` component (#25739's repeated-layout finding, the second
  slice after the GPU family in #25741): `ClusterCostsRatesPanel`,
  `DataComplianceExternalSecrets`, `EventsTimeline`, `GatewayStatus`,
  `KagentStatusCard`, `KagentiStatusCard`, `KyvernoPolicies`,
  `PodHealthTrend`, `ServiceExports`, `ServiceImports`,
  `StockMarketTicker` and `VClusterStatus` each carried the exact
  duplicated `grid grid-cols-2 @md:grid-cols-3 gap-2` wrapper the
  `StatGrid` component exists to replace. The fourteen sites now read
  `<StatGrid cols={3} gap={2}>` (per-site margin/visual extras riding
  the `className` prop), rendering the identical class list through
  the one component. No visual change: the rendered class strings are
  byte-identical, so the existing snapshot tests stay green
  unchanged.
