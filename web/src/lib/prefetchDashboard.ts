/**
 * Prefetch a dashboard's route chunk, card chunks, and data on sidebar hover.
 *
 * The 200-500ms hover-before-click gap is enough to start downloading assets
 * and data in parallel, so by the time the user clicks, much of the work is
 * already in-flight or complete.
 */
import { DASHBOARD_CHUNKS } from './dashboardChunks'
import { prefetchCache } from './cache'
import { coreFetchers } from '../hooks/useCachedData/fetchers'
import { isDemoMode } from './demoMode'
import { ROUTES } from '../config/routes'
import { logger } from './logger'

/** Map sidebar href to DASHBOARD_CHUNKS key */
function hrefToChunkId(href: string): string {
  if (href === ROUTES.HOME) return 'dashboard'
  return href.replace(/^\//, '')
}

/** Map sidebar href to DASHBOARD_CONFIGS key.
 *  Derived from ROUTES so it stays in sync when routes change. */
const HREF_TO_CONFIG_ID: Record<string, string> = {
  [ROUTES.HOME]:                'main',
  [ROUTES.COMPUTE]:             'compute',
  [ROUTES.SECURITY]:            'security',
  [ROUTES.GITOPS]:              'gitops',
  [ROUTES.STORAGE]:             'storage',
  [ROUTES.NETWORK]:             'network',
  [ROUTES.EVENTS]:              'events',
  [ROUTES.WORKLOADS]:           'workloads',
  [ROUTES.OPERATORS]:           'operators',
  [ROUTES.CLUSTERS]:            'clusters',
  [ROUTES.COMPLIANCE]:          'compliance',
  [ROUTES.COST]:                'cost',
  [ROUTES.GPU_RESERVATIONS]:    'gpu',
  [ROUTES.NODES]:               'nodes',
  [ROUTES.DEPLOYMENTS]:         'deployments',
  [ROUTES.PODS]:                'pods',
  [ROUTES.SERVICES]:            'services',
  [ROUTES.HELM]:                'helm',
  [ROUTES.ALERTS]:              'alerts',
  [ROUTES.AI_ML]:               'ai-ml',
  [ROUTES.CI_CD]:               'ci-cd',
  [ROUTES.LOGS]:                'logs',
  [ROUTES.DATA_COMPLIANCE]:     'data-compliance',
  [ROUTES.ARCADE]:              'arcade',
  [ROUTES.DEPLOY]:              'deploy',
  [ROUTES.AI_AGENTS]:           'ai-agents',
  [ROUTES.LLM_D_BENCHMARKS]:    'llm-d-benchmarks',
  [ROUTES.CLUSTER_ADMIN]:       'cluster-admin',
  [ROUTES.INSIGHTS]:            'insights',
  [ROUTES.MULTI_TENANCY]:       'multi-tenancy',
  [ROUTES.MARKETPLACE]:         'marketplace',
}

/**
 * Card type → cache entries to prefetch.
 * Only covers card types that use data already available via coreFetchers,
 * so we don't introduce new API calls or import heavyweight fetchers.
 */
const CARD_DATA_PREFETCH: Record<string, Array<{ key: string; fetcher: () => Promise<unknown> }>> = {
  pod_issues:          [{ key: 'podIssues:all:all',        fetcher: coreFetchers.podIssues }],
  top_pods:            [{ key: 'pods:all:all:100',          fetcher: coreFetchers.pods }],
  event_stream:        [{ key: 'events:all:all:20',         fetcher: coreFetchers.events }],
  event_summary:       [{ key: 'events:all:all:20',         fetcher: coreFetchers.events }],
  recent_events:       [{ key: 'events:all:all:20',         fetcher: coreFetchers.events }],
  events_timeline:     [{ key: 'events:all:all:20',         fetcher: coreFetchers.events }],
  warning_events:      [{ key: 'events:all:all:20',         fetcher: coreFetchers.events }],
  deployment_status:   [{ key: 'deployments:all:all',       fetcher: coreFetchers.deployments }],
  deployment_issues:   [{ key: 'deploymentIssues:all:all',  fetcher: coreFetchers.deploymentIssues }],
  deployment_progress: [{ key: 'deployments:all:all',       fetcher: coreFetchers.deployments }],
  security_issues:     [{ key: 'securityIssues:all:all',    fetcher: coreFetchers.securityIssues }],
  service_status:      [{ key: 'services:all:all',          fetcher: coreFetchers.services }],
  resource_usage:      [{ key: 'pods:all:all:100',          fetcher: coreFetchers.pods }],
  cluster_health:      [{ key: 'pods:all:all:100',          fetcher: coreFetchers.pods }],
  app_status:          [{ key: 'deployments:all:all',       fetcher: coreFetchers.deployments }],
}

/** Avoid re-triggering for the same link on repeated hover */
let lastPrefetchedHref: string | null = null

export function prefetchDashboard(href?: string | null): void {
  if (!href || href === lastPrefetchedHref) return
  lastPrefetchedHref = href

  // Demo mode uses synchronous data — no fetching needed
  if (isDemoMode()) return

  // Layer 1: Route chunk
  const chunkId = hrefToChunkId(href)
  DASHBOARD_CHUNKS[chunkId]?.()?.catch((err) => {
    logger.warn(`Failed to prefetch route chunk for ${href}:`, err)
  })

  // Layer 2: Card component chunks.
  // The dashboard configs are imported dynamically (hover-time, non-blocking):
  // importing the ./index barrel statically pulled all ~60 dashboard config
  // modules into the eager entry chunk (issue #25883), and the sidebar module
  // that calls this runs eagerly.
  const configId = HREF_TO_CONFIG_ID[href]
  if (configId) {
    import('../config/dashboards/index')
      .then(({ DASHBOARD_CONFIGS }) => {
        const config = DASHBOARD_CONFIGS[configId]
        const cardTypes = config?.cards?.map((c: { cardType: string }) => c.cardType)
        if (!cardTypes?.length) return

        // Dynamic import keeps the 195KB card registry out of the sidebar chunk
        // (issue #25883: cardRegistry.dynamic is the leaf module holding
        // prefetchCardChunks; the cardRegistry barrel is already statically
        // imported by the eager dashboard modules, so importing the barrel
        // here was an INEFFECTIVE_DYNAMIC_IMPORT no-op).
        import('../components/cards/cardRegistry.dynamic').then(m => {
          m.prefetchCardChunks(cardTypes)
        }).catch((err) => {
          logger.warn(`Failed to prefetch card registry for ${href}:`, err)
        })

        // Layer 3: Data for cards with known fetchers
        const seen = new Set<string>()
        for (const cardType of cardTypes) {
          const entries = CARD_DATA_PREFETCH[cardType]
          if (!entries) continue
          for (const entry of entries) {
            if (seen.has(entry.key)) continue
            seen.add(entry.key)
            prefetchCache(entry.key, entry.fetcher, []).catch((err) => {
              logger.warn(`Failed to prefetch data for ${entry.key}:`, err)
            })
          }
        }
      })
      .catch((err) => {
        logger.warn(`Failed to prefetch dashboard config for ${href}:`, err)
      })
  }
}
