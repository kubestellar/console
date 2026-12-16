/**
 * Specialty data fetchers for prefetch - lower priority than the core set in
 * ./fetchers, prefetched after core data by lib/prefetchCardData (which is
 * itself behind a dynamic import). Kept separate so the Prow and LLMd hook
 * modules (165 + 475 lines) stay out of the eagerly loaded core-fetcher
 * module's chunk (issue #25883).
 *
 * Re-exported from ../useCachedData.ts and ./fetchers for existing paths.
 */

import { fetchProwJobs } from '../useCachedProw'
import { fetchLLMdServers, fetchLLMdModels } from '../useCachedLLMd'

/** Specialty data fetchers - lower priority, prefetched after core data */
export const specialtyFetchers = {
  prowJobs: () => fetchProwJobs('prow', 'prow'),
  llmdServers: () => fetchLLMdServers(['vllm-d', 'platform-eval']),
  llmdModels: () => fetchLLMdModels(['vllm-d', 'platform-eval'])
}
