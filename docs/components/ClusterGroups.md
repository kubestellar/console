# ClusterGroups

## Purpose
Define cluster groups and deploy workloads by dragging onto them. The card is the Clusters-suite grouping surface and also anchors the Deploy dashboard's drag-to-deploy flow.

- **Card type**: `cluster_groups`
- **Catalog description**: "Define cluster groups and deploy workloads by dragging onto them" (`web/src/components/dashboard/shared/cardCatalog.ts`, line 106)
- **Title / icon**: "Cluster Groups" (`web/src/components/cards/cardTitles.ts`, line 31), `Layers` icon in blue (`web/src/components/cards/cardIcons.ts`, line 21)
- **Placements**:
  - `cluster-groups-1` (4×4) on the Clusters dashboard (`web/src/config/dashboards/clusters.ts`, line 17)
  - `cluster-groups-1` (4×4, titled "Cluster Groups") on the Deploy dashboard (`web/src/config/dashboards/deploy.ts`, line 17)

## Data Sources
- **Primary hook**: `useClusterGroups()` (`web/src/hooks/useClusterGroups.ts`, line 132)
  - **Persisted CR mode**: when persistence is enabled and active, groups are stored as `ClusterGroup` CRs through `useConsoleCR('ClusterGroup', 'groups')` (`web/src/hooks/useConsoleCRs.ts`, line 374), served by the local agent (`POST/PUT/DELETE /console-cr/groups`, `pkg/agent/server_console_cr.go`, line 159).
  - **Fallback mode**: `localStorage` under `kubestellar-cluster-groups` (`web/src/hooks/useClusterGroups.ts`, line 51) with best-effort backend sync (`/api/cluster-groups`, lines 197, 225, 243) that warns via toast on failure.
  - **Dynamic filter evaluation**: `POST /api/cluster-groups/evaluate` (`web/src/hooks/useClusterGroups.ts`, lines 265, 288).
  - **AI query generator**: `generateAIQuery` (`web/src/hooks/useClusterGroups.ts`, line 305) calls `POST /api/cluster-groups/ai-query`, served by `GenerateClusterQuery` (`pkg/api/handlers/workloads/cluster_query.go`, line 302) with a 4000-character prompt cap (#17294), cluster context built from live health, and the default AI provider from the registry behind the AI rate limiter (`pkg/api/routes_k8s.go`, line 56).
- **Support hooks**:
  - `useClusters()` for live cluster membership and health status.
  - `useFederationAwareness()` (`web/src/hooks/useFederation.ts`, line 429) for federation-sourced groups (OCM, Karmada, Clusternet, Liqo, KubeAdmiral, CAPI) from `/federation/groups` (`pkg/agent/server_federation.go`, line 120).
  - `useCardLoadingState` and `useCardDemoState({ requires: 'agent' })` for loading and demo switching.
- **Provider priority**: persisted `ClusterGroup` CRs via local agent → `localStorage` + best-effort `/api/cluster-groups` sync → in-component `DEMO_GROUPS` (`web/src/components/cards/ClusterGroups.tsx`, line 36: `all-healthy-clusters` built-in, `production`, `staging`, `edge`) when the agent is not live.

## Props / Configuration
| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `config` | `object` | `undefined` | Optional card configuration prop accepted by the component and ignored at runtime. |

### Registration & Config Divergence
- **Registry**: `web/src/components/cards/cardRegistry.gitops.ts` lazy-loads the shared `_deployBundle` (`web/src/components/cards/deploy-bundle.ts`, line 10), registers `cluster_groups: ClusterGroups` in `CARD_COMPONENTS` (line 53), registers the chunk preloader (line 90), and sets `defaultWidths: 4` (line 114). It is in neither `demoDataCards` (empty in this domain) nor `liveDataCards` (7 CI/mission types only).
- **Manifest**: `cluster_groups` in `web/src/components/cards/card-registry-manifest.json` (line 42; zero-based sorted index 38 of 367, between `cluster_focus` and `cluster_health`).
- **Unwired declarative config**: `web/src/config/cards/cluster-groups.ts` defines `clusterGroupsConfig` (`dataSource: { type: 'hook', hook: 'useClusterGroups' }`, line 16; `isLive: true`). Unlike ghost-hook configs, `useClusterGroups` exists, but the registry renders the bespoke `ClusterGroups` component instead, so the declarative config and its `isLive: true` flag are inert at runtime. Config shape is pinned by `web/src/config/cards/__tests__/cluster-groups.test.ts`.

## UI States
- **Loading**: reported via `useCardLoadingState`.
- **Demo**: when the agent is not live, `DEMO_GROUPS` renders the built-in `all-healthy-clusters`, `production`, `staging`, and `edge` groups (`web/src/components/cards/ClusterGroups.tsx`, line 36 and line 73).
- **Expand / collapse**: each group row expands to show member cluster badges (inline badges capped at `MAX_INLINE_BADGES` from `ClusterGroups.constants.ts`, with a `+N` overflow badge at line 297).
- **Drag hover**: `@dnd-kit` droppable highlight (`border-blue-500 bg-blue-500/10 scale-[1.02]`).
- **Mutations & errors**: delete confirmation uses `ConfirmDialog`; create/update/delete outcomes and sync warnings emit toasts.

## Logic & Patterns
- **Sub-modules**:
  - `web/src/components/cards/ClusterGroups.tsx` (387 lines): card shell and `DroppableGroup` (line 230).
  - `web/src/components/cards/ClusterGroupsForms.tsx`: create/edit modal forms for static cluster multi-select vs dynamic `field/operator/value` filter builder.
  - `web/src/components/cards/ClusterGroups.constants.ts`: `MAX_INLINE_BADGES`, `getGroupColor`, and `formatFilter`.
- **Drag-and-drop integration**: `DroppableGroup` registers `useDroppable` with `data.type: 'cluster-group'`, group name, and member clusters. The drag-end consumer in `web/src/components/deploy/Deploy.tsx` (line 201) prefills the pending deployment on a group drop, or opens the group picker otherwise.
- **Built-in & federation groups**: live view merges `[builtInGroup, ...federationGroups, ...liveGroups]` (`web/src/components/cards/ClusterGroups.tsx`, line 73), keeping `all-healthy-clusters` computed live from cluster health.
- **i18n**: uses `useTranslation(['cards', 'common'])`. The `clusterGroups` block in `web/src/locales/en/cards.json` (line 910) holds 66 keys; sync-warning toasts live in the `clusterGroups` block of `web/src/locales/en/common.json` (line 1185).
- **AI Integration**: `generateAIQuery` posts natural-language filter prompts to `POST /api/cluster-groups/ai-query` (4000-character cap, routed behind the AI rate limiter).

## Notes (Optional)
- **Tests to read for behavior**:
  - `web/src/components/cards/__tests__/ClusterGroupsForms.test.tsx` (create/edit validation, static and dynamic payloads, filter builder)
  - `web/src/components/cards/__tests__/ClusterGroups.constants.test.ts` (palette invariants, `getGroupColor`, `MAX_INLINE_BADGES`)
  - `pkg/api/handlers/workloads/cluster_query_test.go` (prompt-length cap, empty prompt, comparators, GPU filters, AI rate limiter per-IP independence)
  - `pkg/api/handlers/workloads/cluster_groups_test.go` (persisted-group loading and persistence round-trips)
  - `web/src/config/cards/__tests__/cluster-groups.test.ts` (declarative config shape)
- **Scope note**: this reference documents the current unwired config and inert `isLive` flag as-is rather than changing runtime wiring.
