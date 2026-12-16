// Chunking contract (issue #25883): PodDrillDown.tsx safeLazy-imports the
// three lazy tab components (PodLabelsTab, PodRelatedTab, PodOutputTab)
// directly from their files, and the sibling section wrappers
// (PodLogsSection, PodEventsSection, PodYamlSection) import PodOutputTab
// the same way. This barrel therefore must NOT re-export them: a static
// re-export here is eagerly pulled in by PodDrillDown's own imports of
// helpers/podCache/PodAiAnalysis from this module, which pins the tab
// modules in the drilldown chunk and makes the lazy imports ineffective
// (rolldown warns INEFFECTIVE_DYNAMIC_IMPORT and keeps them static).
// The tab modules keep their named exports; import them from their files.
export type { PodDrillDownProps, TabType, RelatedResource, CachedData } from './types'
export { UNHEALTHY_STATUSES } from './types'
export { getIssueSeverity, getPodDiagnosis, filterPodIssuesForDiagnosis } from './helpers'
export type { PodDiagnosis, PodDiagnosisKind, PodDiagnosisInput } from './helpers'
export type { PodCacheEntry } from './podCache'
export { RAPID_REOPEN_THRESHOLD_MS, getPodCache, setPodCache, cleanupPodCache } from './podCache'
export type { PodLabelsTabProps } from './PodLabelsTab'
export type { PodRelatedTabProps } from './PodRelatedTab'
export type { PodOutputTabProps } from './PodOutputTab'
export { PodAiAnalysis } from './PodAiAnalysis'
export type { PodAiAnalysisProps } from './PodAiAnalysis'
export { PodDeleteSection } from './PodDeleteSection'
export type { PodDeleteSectionProps } from './PodDeleteSection'
export {
  usePodDeleteRepairActions,
  usePodMetadataActions,
  usePodRelatedResources,
} from './actions'
export type {
  WsMessage,
  UsePodActionsProps,
  PodDeleteRepairActionProps,
  PodMetadataActionProps,
  PodRelatedResourcesActionProps,
} from './actions'
