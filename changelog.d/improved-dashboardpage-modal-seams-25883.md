- `DashboardPage` (the shared page shell every eagerly loaded dashboard
  route renders) now lazy-loads the Dashboard Studio panel and the
  Configure Card modal through the same `safeLazy` seam the main
  Dashboard page already uses (`DashboardModals.tsx`). Their static
  imports were pulling the shared card catalog, the card config-field
  tables and the dashboard template data into the eagerly loaded
  app-routes chunk on every route (issue #25883); both modals only
  render once a user opens them. A new
  `web/src/__tests__/entry-chunk-modal-seams.test.ts` walks the real
  static import graph from the entry files and fails if that data
  becomes eagerly reachable again.
