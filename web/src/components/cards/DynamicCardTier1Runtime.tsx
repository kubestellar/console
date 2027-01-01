import { AlertTriangle, Database, RefreshCw } from 'lucide-react'
import { getStoredAuthToken } from '../../lib/authToken'
import { FETCH_DEFAULT_TIMEOUT_MS } from '../../lib/constants/network'
import { Skeleton } from '../ui/Skeleton'
import { Pagination } from '../ui/Pagination'
import { useCardData } from '../../lib/cards/cardHooks'
import { useReportCardDataState } from './CardDataContext'
import { cn } from '../../lib/cn'
import { useCache } from '../../lib/cache'
import type { DynamicCardColumn, DynamicCardDefinition, DynamicCardDefinition_T1, DynamicCardStat } from '../../lib/dynamic-cards/types'
import { useTranslation } from 'react-i18next'

const MAX_AUTO_GRID_COLS = 3
const DEFAULT_DYNAMIC_CARD_LIMIT = 5
const DEFAULT_DYNAMIC_CARD_EXPANDABLE_COLUMN_WIDTH = 'minmax(0, 1fr)'
const DEFAULT_DYNAMIC_CARD_BADGE_COLUMN_WIDTH = 'fit-content(8rem)'
const DEFAULT_DYNAMIC_CARD_COMPACT_COLUMN_WIDTH = 'fit-content(10rem)'

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeRecordArray(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return []
  return value.filter(isPlainRecord)
}

function normalizeApiPayload(json: unknown): Record<string, unknown>[] {
  if (Array.isArray(json)) return json.filter(isPlainRecord)
  if (isPlainRecord(json)) {
    if (Array.isArray(json.items)) return json.items.filter(isPlainRecord)
    if (Array.isArray(json.data)) return json.data.filter(isPlainRecord)
    return [json]
  }
  return []
}

function formatDynamicValue(value: unknown): string {
  if (value === null || value === undefined) return '-'
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  try {
    return JSON.stringify(value)
  } catch {
    return '-'
  }
}

function getDynamicCardColumnWidth(column: DynamicCardColumn): string {
  const explicitWidth = typeof column.width === 'string' ? column.width.trim() : ''
  if (explicitWidth) return explicitWidth

  switch (column.format) {
    case 'badge':
      return DEFAULT_DYNAMIC_CARD_BADGE_COLUMN_WIDTH
    case 'number':
    case 'date':
      return DEFAULT_DYNAMIC_CARD_COMPACT_COLUMN_WIDTH
    default:
      return DEFAULT_DYNAMIC_CARD_EXPANDABLE_COLUMN_WIDTH
  }
}

function buildDynamicCardColumnTemplate(columns: DynamicCardColumn[]): string | undefined {
  if (columns.length === 0) return undefined

  return columns
    .map(getDynamicCardColumnWidth)
    .join(' ')
}

// ============================================================================
// Tier 1: Declarative Card Runtime
// ============================================================================

export interface Tier1Props {
  definition: DynamicCardDefinition
  cardDefinition: DynamicCardDefinition_T1
}

export function Tier1CardRuntime({ cardDefinition }: Tier1Props) {
  const { t } = useTranslation(['cards', 'common'])

  // Compute validation flags up front (before hooks) to keep hook call order stable (#4910)
  const isInvalidConfig = !isPlainRecord(cardDefinition)
  const isMissingEndpoint = !isInvalidConfig && cardDefinition?.dataSource === 'api' && !cardDefinition?.apiEndpoint

  const isApiSource = !isInvalidConfig && cardDefinition?.dataSource === 'api'
  const apiEndpoint = typeof cardDefinition?.apiEndpoint === 'string' ? cardDefinition.apiEndpoint : ''

  // #16506: Restrict apiEndpoint to same-origin URLs only to prevent
  // session token exfiltration to attacker-controlled servers.
  const isSafeEndpoint = (() => {
    if (!apiEndpoint) return false
    // Root-relative paths (e.g. "/api/...") are safe, but protocol-relative
    // URLs ("//evil.com") must be rejected because the browser resolves them
    // to an external origin.
    if (apiEndpoint.startsWith('/')) return !apiEndpoint.startsWith('//')
    // Absolute URLs must match current origin
    try {
      const parsed = new URL(apiEndpoint)
      return parsed.origin === window.location.origin
    } catch {
      return false
    }
  })()

  // API data via useCache (persists across navigation, SWR pattern, demo fallback)
  const {
    data: apiData,
    isLoading: apiLoading,
    isRefreshing: apiRefreshing,
    isFailed: apiFailed,
    isDemoFallback,
    error: apiError,
    consecutiveFailures,
    lastRefresh,
  } = useCache<Record<string, unknown>[]>({
    key: `dynamic-card-api-${apiEndpoint}`,
    initialData: [],
    demoData: [{ id: 'demo-1', name: 'Demo Item', status: 'active' }],
    persist: true,
    enabled: isApiSource && !isInvalidConfig && !isMissingEndpoint && !!apiEndpoint && isSafeEndpoint,
    fetcher: async () => {
      const token = await getStoredAuthToken()
      const res = await fetch(apiEndpoint, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        signal: AbortSignal.timeout(FETCH_DEFAULT_TIMEOUT_MS),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const json: unknown = await res.json()
      return normalizeApiPayload(json)
    },
  })

  const safeApiData = normalizeRecordArray(apiData)
  const data = isInvalidConfig
    ? []
    : (cardDefinition?.dataSource === 'static'
        ? normalizeRecordArray(cardDefinition?.staticData)
        : safeApiData)

  // Report loading state to CardWrapper so header stays in sync with body (#5208)
  useReportCardDataState({
    isFailed: apiFailed,
    consecutiveFailures,
    errorMessage: apiError ?? undefined,
    isLoading: isApiSource ? apiLoading : false,
    isRefreshing: isApiSource ? apiRefreshing : false,
    hasData: isApiSource ? safeApiData.length > 0 : true,
    isDemoData: isDemoFallback && !apiLoading,
    // Static data has no fetch time, so only API-sourced cards show "Updated Xm ago".
    lastUpdated: isApiSource && lastRefresh ? new Date(lastRefresh) : null,
  })

  // useCardData for search/pagination — guard against undefined or malformed cardDefinition fields
  const rawSearchFields = Array.isArray(cardDefinition?.searchFields)
    ? cardDefinition.searchFields.filter((field): field is string => typeof field === 'string')
    : []
  const searchFields = rawSearchFields as (keyof Record<string, unknown>)[]
  const defaultSortField = rawSearchFields.length > 0 ? rawSearchFields[0] : 'name'
  const safeDefaultLimit =
    typeof cardDefinition?.defaultLimit === 'number' && cardDefinition.defaultLimit > 0
      ? cardDefinition.defaultLimit
      : DEFAULT_DYNAMIC_CARD_LIMIT
  const {
    items,
    totalItems,
    currentPage,
    totalPages,
    goToPage,
    needsPagination,
    itemsPerPage,
    filters,
    containerRef,
    containerStyle,
  } = useCardData(data, {
    filter: {
      searchFields,
    },
    sort: {
      defaultField: defaultSortField,
      defaultDirection: 'asc' as const,
      comparators: {},
    },
    defaultLimit: safeDefaultLimit,
  })

  // Validation-based early returns — placed after all hooks to respect Rules of Hooks (#4910)
  if (isInvalidConfig) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-4 text-center">
        <AlertTriangle className="w-6 h-6 text-yellow-400 mb-2" />
        <p className="text-sm text-yellow-400">{t('dynamicCard.invalidCardConfig')}</p>
        <p className="text-xs text-muted-foreground mt-1">{t('dynamicCard.invalidCardConfigHint')}</p>
      </div>
    )
  }

  if (isMissingEndpoint) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-4 text-center">
        <AlertTriangle className="w-6 h-6 text-yellow-400 mb-2" />
        <p className="text-sm text-yellow-400">{t('dynamicCard.missingEndpoint')}</p>
        <p className="text-xs text-muted-foreground mt-1">
          {t('dynamicCard.missingEndpointHint')}
        </p>
      </div>
    )
  }

  if (apiLoading) {
    return (
      <div className="space-y-3 p-2">
        <Skeleton variant="text" width={120} height={20} />
        <Skeleton variant="rounded" height={40} />
        <Skeleton variant="rounded" height={40} />
      </div>
    )
  }

  if (apiError) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-4 text-center">
        <AlertTriangle className="w-6 h-6 text-yellow-400 mb-2" />
        <p className="text-sm text-yellow-400">{t('dynamicCard.fetchFailed')}</p>
        <p className="text-xs text-muted-foreground mt-1">{apiError}</p>
      </div>
    )
  }

  const showStats = cardDefinition.layout === 'stats' || cardDefinition.layout === 'stats-and-list'
  const showList = cardDefinition.layout === 'list' || cardDefinition.layout === 'stats-and-list'
  const safeColumns = Array.isArray(cardDefinition.columns)
    ? cardDefinition.columns.filter(
        (col): col is DynamicCardColumn => isPlainRecord(col) && typeof col.field === 'string',
      )
    : []
  const safeStats = Array.isArray(cardDefinition.stats)
    ? cardDefinition.stats.filter((stat): stat is DynamicCardStat => isPlainRecord(stat))
    : []
  const columnTemplate = buildDynamicCardColumnTemplate(safeColumns)
  const columnLayoutStyle = columnTemplate ? { gridTemplateColumns: columnTemplate } : undefined

  return (
    <div className="h-full flex flex-col min-h-card">
      {isApiSource && apiRefreshing && (
        <div className="flex justify-end mb-1">
          <RefreshCw className="w-3 h-3 text-muted-foreground animate-spin" />
        </div>
      )}
      {/* Stats */}
      {showStats && safeStats.length > 0 && (
        <div className={cn(
          'grid gap-2 mb-3',
          safeStats.length <= MAX_AUTO_GRID_COLS ? `grid-cols-${safeStats.length}` : 'grid-cols-4',
        )}>
          {safeStats.map((stat, idx) => {
            // Resolve stat value from data safely against non-string/nested payloads
            const rawStatValue = typeof stat.value === 'string' ? stat.value : formatDynamicValue(stat.value)
            let value: string | number = rawStatValue
            if (rawStatValue.startsWith('count:')) {
              value = data.length
            } else if (rawStatValue.startsWith('field:') && data.length > 0) {
              const field = rawStatValue.replace('field:', '')
              value = formatDynamicValue(data[0]?.[field])
            }
            const statColor = typeof stat.color === 'string' && stat.color ? stat.color : 'text-foreground'
            const statLabel = typeof stat.label === 'string' ? stat.label : formatDynamicValue(stat.label)

            return (
              <div key={idx} className="rounded-md bg-card/50 border border-border p-2 text-center">
                <p className={cn('text-lg font-semibold', statColor)}>
                  {value}
                </p>
                <p className="text-2xs text-muted-foreground">{statLabel}</p>
              </div>
            )
          })}
        </div>
      )}

      {/* Search */}
      {showList && (
        <div className="mb-2">
          {/* eslint-disable-next-line no-restricted-syntax -- moved verbatim from DynamicCard.tsx (pre-existing baselined violation) */}
          <input
            type="text"
            value={filters.search}
            onChange={(e) => filters.setSearch(e.target.value)}
            placeholder={t('common:common.search')}
            className="w-full text-xs px-2.5 py-1.5 rounded-md bg-secondary/50 border border-border text-foreground placeholder:text-muted-foreground/50 focus:outline-hidden focus:ring-1 focus:ring-purple-500/50"
          />
        </div>
      )}

      {/* List */}
      {showList && (
        <div ref={containerRef} className="flex-1 overflow-y-auto" style={containerStyle}>
          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-6 text-center">
              <Database className="w-6 h-6 text-muted-foreground/40 mb-2" />
              <p className="text-sm text-muted-foreground">
                {cardDefinition.emptyMessage || t('dynamicCard.noDataAvailable')}
              </p>
            </div>
          ) : (
            <div
              className="grid items-center gap-x-2 gap-y-0.5"
              style={columnLayoutStyle}
              data-testid="dynamic-card-list-grid"
            >
              {/* Column headers */}
              {safeColumns.map(col => (
                <span
                  key={`header-${col.field}`}
                  className="min-w-0 border-b border-border/50 px-1.5 py-1 text-2xs font-medium text-muted-foreground uppercase truncate"
                >
                  {typeof col.label === 'string' ? col.label : col.field}
                </span>
              ))}
              {/* Rows */}
              {items.flatMap((item, idx) =>
                safeColumns.map(col => {
                  const val = isPlainRecord(item) ? formatDynamicValue(item[col.field]) : '-'
                  const cellKey = `${idx}-${col.field}`
                  if (col.format === 'badge') {
                    // Semantic badge color — adapts to both light and dark themes.
                    const badgeColor =
                      isPlainRecord(col.badgeColors) && typeof col.badgeColors[val] === 'string'
                        ? col.badgeColors[val]
                        : 'bg-muted text-muted-foreground'
                    return (
                      <div
                        key={cellKey}
                        className="min-w-0 px-1.5 py-1"
                        data-testid={idx === 0 ? 'dynamic-card-data-row' : undefined}
                      >
                        <span
                          className={cn(
                            'inline-flex max-w-full justify-self-start overflow-hidden text-ellipsis whitespace-nowrap rounded px-1 py-0.5 text-2xs',
                            badgeColor,
                          )}
                        >
                          {val}
                        </span>
                      </div>
                    )
                  }
                  return (
                    <span
                      key={cellKey}
                      className="min-w-0 px-1.5 py-1 truncate text-xs text-foreground"
                      data-testid={idx === 0 ? 'dynamic-card-data-row' : undefined}
                    >
                      {val}
                    </span>
                  )
                })
              )}
            </div>
          )}
        </div>
      )}

      {/* Pagination */}
      {needsPagination && (
        <div className="mt-2 pt-2 border-t border-border/50">
          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={totalItems}
            itemsPerPage={typeof itemsPerPage === 'number' ? itemsPerPage : totalItems}
            onPageChange={goToPage}
          />
        </div>
      )}
    </div>
  )
}
