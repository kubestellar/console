# ProviderHealth

## Purpose
Show the health and configuration status of AI and cloud infrastructure providers connected to the console.

- **Card type**: `provider_health`
- **Catalog description**: "Health and status of AI and cloud infrastructure providers" (`web/src/components/dashboard/shared/cardCatalog.ts`, line 96)
- **Title / icon**: "Provider Health" (`web/src/components/cards/cardTitles.ts`, line 269), `Activity` icon in green (`web/src/components/cards/cardIcons.ts`, line 190)
- **Placements**:
  - `provider-health-1` (4×3) on the Clusters dashboard (`web/src/config/dashboards/clusters.ts`, line 20)
  - `ca-provider-1` (4×3) on the Cluster Admin dashboard (`web/src/config/dashboards/cluster-admin.ts`, line 23)

## Data Sources
- **Primary hook**: `useProviderHealth()` (`web/src/hooks/useProviderHealth.ts`, line 293)
  - Uses `useCache` with key `provider-health`, category `default`, and a 60 s custom `refreshInterval`.
  - **Cluster mode**: fetches provider status from the in-cluster kagenti provider backend via `fetchKagentiProviderStatus` (`web/src/lib/kagentiProviderBackend.ts`).
  - **Local mode**: reads the local agent's `/settings/keys`, skipping unconfigured providers and normalizing aliases (e.g., `claude` → `anthropic`) via `normalizeAIProvider`.
  - **Cloud providers**: derived from `useClusters()` snapshots via `detectCloudProvider`, skipping generic/local kinds (`kubernetes`, `kind`, `minikube`, `k3s`), with per-provider cluster counts in the detail line.
  - **Demo fallback**: `DEMO_PROVIDERS` (8 rows: Anthropic, OpenAI, Gemini, EKS, GKE, AKS, OpenShift, OKE) is enabled via `demoWhenEmpty: !isInClusterMode()` and suppressed while loading.
- **Refetch dependency**: re-triggered when `getClusterDependencyKey` changes.
- **Provider priority**: kagenti provider backend (cluster mode) or local agent `/settings/keys` (local mode) + `useClusters()` cloud detection → `DEMO_PROVIDERS` (non-cluster mode when empty).

> **Status accuracy note**: status values reflect self-reported configuration state rather than live provider uptime pings. AI rows derive from key validity in `/settings/keys`; detected cloud rows are hardcoded to `operational` in `fetchProviders`.

## Props / Configuration
| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| (None) | N/A | N/A | The component takes no props. State comes from `useProviderHealth()` and translation hooks. |

### Registration & Config Divergence
- **Registry**: `web/src/components/cards/cardRegistry.aiml.ts` lazy-loads `ProviderHealth` (line 55), registers `provider_health` in `CARD_COMPONENTS` (line 132), adds a chunk preloader (line 238), and sets `defaultWidths: 6` (line 287). It is in neither `demoDataCards` nor `liveDataCards`.
- **Manifest**: `provider_health` in `web/src/components/cards/card-registry-manifest.json` (line 272; zero-based sorted index 268 of 367, between `process_trace` and `prow_ci_monitor`).
- **Unwired declarative config**: `web/src/config/cards/provider-health.ts` declares `dataSource.hook: 'useProviderHealth'` (line 15), and the hook exists, but the registry renders the bespoke component instead of a unified entry. Config shape is pinned by `web/src/config/cards/__tests__/provider-health.test.ts`.

## UI States
- **Loading**: reports via `useCardLoadingState` and renders `SkeletonList items={5}` while `isLoading && !hasData` (`web/src/components/cards/ProviderHealth.tsx`, line 117).
- **Empty**: renders "No providers detected" with a "Configure AI keys" link to Settings when both AI and cloud lists are empty.
- **Sections**: renders "AI Providers" and "Cloud Providers" headings only when each respective list is non-empty.
- **Row actions**: unconfigured rows display a yellow `StatusBadge` ("No Key") and a Configure button routing to `ROUTES.SETTINGS`; external status page links are passed through `sanitizeUrl`.

## Logic & Patterns
- **Row layout**: memoized `ProviderRow` using `@container` responsive styling and `STATUS_COLORS` (`operational` green, `degraded` yellow, `down` red, `unknown` neutral).
- **Status page URLs**: pinned for known providers in `STATUS_PAGES` (`web/src/hooks/useProviderHealth.ts`, line 25).
- **i18n**: uses `useTranslation(['cards', 'common'])`; the `providerHealth` block in `web/src/locales/en/cards.json` (line 3008) defines 11 keys, with unknown labels falling back to `common:common.unknown`.

## Notes (Optional)
- **Tests to read for behavior**:
  - `web/src/components/cards/ProviderHealth.test.tsx` (skeleton, empty state + settings link, AI/cloud sections, Configure button, No Key badge, external status link, status labels, snapshot)
  - `web/src/hooks/__tests__/useProviderHealth.test.ts` and `web/src/hooks/__tests__/useProviderHealth-coverage.test.ts` (AI providers, cloud providers, and error handling across `fetchProviders` branches)
  - `web/src/config/cards/__tests__/provider-health.test.ts` (declarative config shape)
- **Scope note**: this page documents the unwired declarative config as-is rather than changing runtime wiring.
