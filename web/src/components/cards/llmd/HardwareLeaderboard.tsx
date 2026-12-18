/**
 * HardwareLeaderboard — Sortable ranked table comparing configurations
 *
 * Uses unified controls: CardSearch for search, CardControls for sort,
 * Pagination for paginated display (10 per page default).
 * Columns: Rank, Hardware, Model, Config, Throughput/GPU,
 * TTFT p50, TPOT p50, p99 Latency, Score, llm-d Advantage %.
 * Top 3 get medal styling.
 */
import { useState, useMemo, type CSSProperties } from 'react'
import { Trophy, ChevronUp, ChevronDown, ArrowUpDown } from 'lucide-react'
import { useReportCardDataState } from '../CardDataContext'
import { useCachedBenchmarkReports } from '../../../hooks/useBenchmarkData'
import {
  generateLeaderboardRows,
  CONFIG_COLORS,
  type LeaderboardRow } from '../../../lib/llmd/benchmarkMockData'
import { CardSearch, useCardSearch } from '../../ui/CardSearch'
import { CardControls, type SortDirection } from '../../ui/CardControls'
import { usePagination, Pagination } from '../../ui/Pagination'
import { useTranslation } from 'react-i18next'
import { clickableCellKeyboardProps } from '../../../lib/cards/clickableCellKeyboardProps'

type SortKey = keyof Pick<LeaderboardRow, 'score' | 'throughputPerGpu' | 'ttftP50Ms' | 'tpotP50Ms' | 'p99LatencyMs' | 'llmdAdvantage'>

const DEFAULT_PAGE_SIZE = 10

const MEDAL = ['', '\uD83E\uDD47', '\uD83E\uDD48', '\uD83E\uDD49'] // gold, silver, bronze

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'score', label: 'Score' },
  { value: 'throughputPerGpu', label: 'Throughput/GPU' },
  { value: 'ttftP50Ms', label: 'TTFT p50' },
  { value: 'tpotP50Ms', label: 'TPOT p50' },
  { value: 'p99LatencyMs', label: 'p99 Latency' },
  { value: 'llmdAdvantage', label: 'Advantage' },
]

const COLUMNS: { key: SortKey; label: string; width: string }[] = [
  { key: 'throughputPerGpu', label: 'Throughput/GPU', width: 'w-[100px]' },
  { key: 'ttftP50Ms', label: 'TTFT p50', width: 'w-[80px]' },
  { key: 'tpotP50Ms', label: 'TPOT p50', width: 'w-[80px]' },
  { key: 'p99LatencyMs', label: 'p99 Latency', width: 'w-[80px]' },
  { key: 'score', label: 'Score', width: 'w-[70px]' },
  { key: 'llmdAdvantage', label: 'Advantage', width: 'w-[80px]' },
]

function SortIcon({ active, dir }: { active: boolean; dir: SortDirection }) {
  if (!active) return <ArrowUpDown size={11} className="text-muted-foreground" />
  return dir === 'desc'
    ? <ChevronDown size={12} className="text-blue-400" />
    : <ChevronUp size={12} className="text-blue-400" />
}

export function HardwareLeaderboard() {
  const { t } = useTranslation()
  const { data: reports, isDemoFallback, isFailed, consecutiveFailures, isLoading, isRefreshing, lastRefresh } = useCachedBenchmarkReports()
  // Use hook data directly — it already returns cached live data or demo fallback.
  // Calling generateBenchmarkReports() here would bypass the warm cache (#3397).
  const effectiveReports = reports ?? []
  useReportCardDataState({
    isDemoData: isDemoFallback,
    isFailed,
    consecutiveFailures,
    isLoading,
    isRefreshing,
    hasData: effectiveReports.length > 0,
    lastUpdated: lastRefresh ? new Date(lastRefresh) : null,
  })

  const [sortKey, setSortKey] = useState<SortKey>('score')
  const [sortDir, setSortDir] = useState<SortDirection>('desc')
  const [modelFilter, setModelFilter] = useState<string>('all')
  const { searchQuery, setSearchQuery } = useCardSearch()

  const allRows = generateLeaderboardRows(effectiveReports)

  const models = [...new Set(allRows.map(r => r.model))]

  const sortedRows = useMemo(() => {
    let filtered = modelFilter === 'all' ? allRows : allRows.filter(r => r.model === modelFilter)
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase()
      filtered = filtered.filter(r =>
        r.hardware.toLowerCase().includes(q) ||
        r.model.toLowerCase().includes(q) ||
        r.config.toLowerCase().includes(q)
      )
    }
    filtered = [...filtered].sort((a, b) => {
      const av = a[sortKey] ?? -Infinity
      const bv = b[sortKey] ?? -Infinity
      return sortDir === 'desc' ? (bv as number) - (av as number) : (av as number) - (bv as number)
    })
    return filtered.map((r, i) => ({ ...r, rank: i + 1 }))
  }, [allRows, sortKey, sortDir, modelFilter, searchQuery])

  const {
    paginatedItems: rows,
    currentPage,
    totalPages,
    totalItems,
    itemsPerPage,
    goToPage,
    setPerPage,
    needsPagination } = usePagination(sortedRows, DEFAULT_PAGE_SIZE, false)

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir(d => d === 'desc' ? 'asc' : 'desc')
    else { setSortKey(key); setSortDir('desc') }
  }

  return (
    <div className="p-4 h-full flex flex-col">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-y-2 mb-3">
        <div className="flex items-center gap-2">
          <Trophy size={16} className="text-yellow-400" />
          <span className="text-sm font-medium text-white">Hardware Leaderboard</span>
          <span className="text-xs text-muted-foreground">{totalItems} configs</span>
        </div>
        <div className="flex items-center gap-2">
          <CardSearch
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder={t('common.searchHardware')}
          />
          <CardControls
            showLimit={false}
            sortBy={sortKey}
            sortOptions={SORT_OPTIONS}
            onSortChange={setSortKey}
            sortDirection={sortDir}
            onSortDirectionChange={setSortDir}
          />
          <select
            value={modelFilter}
            onChange={e => setModelFilter(e.target.value)}
            className="bg-secondary border border-border rounded px-2 py-1 text-xs text-white"
          >
            <option value="all">{t('selectors.allModels')}</option>
            {models.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="flex-1 min-h-0 overflow-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-background backdrop-blur-xs z-10">
            <tr className="border-b border-border/50">
              <th className="text-left py-2 px-2 text-muted-foreground font-medium w-[36px]">#</th>
              <th className="text-left py-2 px-2 text-muted-foreground font-medium w-[70px]">Hardware</th>
              <th className="text-left py-2 px-2 text-muted-foreground font-medium w-[100px]">Model</th>
              <th className="text-left py-2 px-2 text-muted-foreground font-medium w-[90px]">Config</th>
              {COLUMNS.map(col => (
                <th
                  key={col.key}
                  scope="col"
                  aria-sort={sortKey === col.key ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                  onClick={() => toggleSort(col.key)}
                  {...clickableCellKeyboardProps(() => toggleSort(col.key))}
                  className={`text-right py-2 px-2 text-muted-foreground font-medium cursor-pointer hover:text-white transition-colors ${col.width}`}
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>{col.label}</span>
                    <SortIcon active={sortKey === col.key} dir={sortDir} />
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr
                key={row.rank}
                className={`border-b border-border/50 transition-colors hover:bg-secondary/30 ${
                  row.config !== 'standalone' ? 'bg-blue-500/3' : ''
                }`}
              >
                <td className="py-2 px-2 font-mono text-muted-foreground">
                  {row.rank <= 3 ? (
                    <span className="text-sm">{MEDAL[row.rank]}</span>
                  ) : (
                    row.rank
                  )}
                </td>
                <td className="py-2 px-2 text-white font-medium">{row.hardware}</td>
                <td className="py-2 px-2 text-foreground truncate max-w-[100px]">{row.model}</td>
                <td className="py-2 px-2">
                  {/* Issue 9071: inline `background`/`color` are data-driven accent
                   * colors from CONFIG_COLORS (per-configuration brand color).
                   * These are intentionally not theme-switched — the /20 alpha
                   * background + full-saturation foreground pairing reads on
                   * both light and dark by design. */}
                  <span
                    className="px-1.5 py-0.5 rounded text-2xs font-medium bg-(--config-color)/20 text-(--config-color)"
                    style={{ '--config-color': CONFIG_COLORS[row.config] } as CSSProperties}
                  >
                    {row.config}
                  </span>
                </td>
                <td className="py-2 px-2 text-right font-mono text-white">{row.throughputPerGpu.toLocaleString()}</td>
                <td className="py-2 px-2 text-right font-mono text-foreground">{row.ttftP50Ms.toFixed(1)}</td>
                <td className="py-2 px-2 text-right font-mono text-foreground">{row.tpotP50Ms.toFixed(2)}</td>
                <td className="py-2 px-2 text-right font-mono text-foreground">{row.p99LatencyMs.toLocaleString()}</td>
                <td className="py-2 px-2 text-right">
                  <span className={`font-mono font-bold ${
                    row.score >= 70 ? 'text-green-400' : row.score >= 50 ? 'text-yellow-400' : 'text-muted-foreground'
                  }`}>
                    {row.score.toFixed(1)}
                  </span>
                </td>
                <td className="py-2 px-2 text-right">
                  {row.llmdAdvantage != null ? (
                    <span className={`font-mono font-medium ${row.llmdAdvantage > 0 ? 'text-green-400' : 'text-red-400'}`}>
                      {row.llmdAdvantage > 0 ? '+' : ''}{row.llmdAdvantage}%
                    </span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {needsPagination && (
        <Pagination
          currentPage={currentPage}
          totalPages={totalPages}
          totalItems={totalItems}
          itemsPerPage={itemsPerPage}
          onPageChange={goToPage}
          onItemsPerPageChange={setPerPage}
          itemsPerPageOptions={[10, 20, 50]}
          className="mt-2 pt-2 border-t border-border/50 text-xs"
        />
      )}
    </div>
  )
}

export default HardwareLeaderboard
