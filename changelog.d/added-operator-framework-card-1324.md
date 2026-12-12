## What changed

- New `operator_framework_status` card (Operator Framework) covering the two
  OLM resource kinds the existing `operator_status` (ClusterServiceVersions)
  and `operator_subscriptions` cards leave unmonitored: install plans and
  catalog sources (console-marketplace#1324).
- Backend: `GET /api/gitops/operator-framework` plus its `/stream` SSE twin
  list `installplans.operators.coreos.com` and
  `catalogsources.operators.coreos.com` per cluster via kubectl, following
  the operator-subscriptions handler pattern (cluster-name validation,
  per-cluster timeouts, subprocess semaphore, per-cluster error surfacing).
- Frontend: `useCachedOperatorFramework` GitOps SSE hook (progressive SSE
  with REST fallback and demo fallback), the `OperatorFrameworkStatus`
  component with search/sort/pagination and attention-badged rows
  (RequiresApproval / Failed / non-READY connection states), unified-card
  config, browse-catalog and card-registry-manifest entries, and English
  i18n keys.
- Registered in `cardRegistry.core.ts` (the live core domain registry
  that cardRegistry.index composes), not only the superseded
  `cardRegistry.cluster.ts` split, so the card resolves at runtime and
  passes the knip dead-code gate.
