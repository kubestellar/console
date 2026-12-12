- Migrated the three GPU cards' stat sections to the shared `StatGrid`
  component (#25739's repeated-layout finding): `GPUOverview`,
  `GPUInventory` and `GPUUtilization` each carried the exact duplicated
  `grid grid-cols-2 @md:grid-cols-3 gap-2` wrapper the `StatGrid`
  component exists to replace (the Auto-QA centralization pass counted
  29 card files still repeating it). The five sites now read
  `<StatGrid cols={3} gap={2} className="mb-4">` (one with
  `className="flex-1"`), rendering the identical class list through the
  one component, so the responsive stat-grid contract changes in one
  place instead of 29.
