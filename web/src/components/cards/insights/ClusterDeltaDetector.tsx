import { useState, useMemo } from 'react'
import { GitCompare, ChevronRight } from 'lucide-react'
import { LazyEChart } from '../../charts/LazyEChart'
import { useMultiClusterInsights } from '../../../hooks/useMultiClusterInsights'
import { useCardLoadingState } from '../CardDataContext'
import { useGlobalFilters } from '../../../hooks/useGlobalFilters'
import { InsightSourceBadge } from './InsightSourceBadge'
import { StatusBadge } from '../../ui/StatusBadge'
import { CardControlsRow } from '../../../lib/cards/CardComponents'
import { filterInsightsByCluster, useInsightSort, INSIGHT_SORT_OPTIONS, type InsightSortField } from './insightSortUtils'
import { CHART_GRID_STROKE, CHART_TOOLTIP_CONTENT_STYLE, CHART_TOOLTIP_FONT_SIZE_COMPACT, CHART_TICK_COLOR, CHART_HEIGHT_SM, CHART_TOOLTIP_TEXT_COLOR, CHART_AXIS_FONT_SIZE_SM } from '../../../lib/constants/ui'
import { InsightDetailModal } from './InsightDetailModal'
import type { MultiClusterInsight } from '../../../types/insights'

const CHART_STYLE = { height: CHART_HEIGHT_SM, width: '100%' } as const


/** Palette for multi-cluster bars (extends beyond 2 clusters, fixes #6873) */
const CLUSTER_COLORS = ['#3b82f6', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899', '#84cc16'] // ai-quality-ignore: chart/SVG color, raw value required

const SIGNIFICANCE_COLORS: Record<string, string> = {
  high: 'border-red-500/30 bg-red-500/5',
  medium: 'border-yellow-500/30 bg-yellow-500/5',
  low: 'border-border bg-secondary/30' }

export function ClusterDeltaDetector() {
  const { insightsByCategory, isLoading, isRefreshing, isDemoData, isFailed, consecutiveFailures } = useMultiClusterInsights()
  const { selectedClusters, isAllClustersSelected } = useGlobalFilters()

  const deltaInsightsRaw = filterInsightsByCluster(insightsByCategory['cluster-delta'], selectedClusters, isAllClustersSelected)
  const {
    sorted: deltaInsights,
    sortBy, setSortBy, sortDirection, setSortDirection, limit, setLimit } = useInsightSort(deltaInsightsRaw)

  const hasData = deltaInsightsRaw.length > 0
  useCardLoadingState({
    isLoading: isLoading && !hasData,
    isRefreshing,
    hasAnyData: hasData,
    isDemoData,
    isFailed,
    consecutiveFailures })

  // Use first insight's clusters as default selection
  const [selectedInsight, setSelectedInsight] = useState(0)
  const insight = deltaInsights[selectedInsight] || deltaInsights[0]
  const [modalInsight, setModalInsight] = useState<MultiClusterInsight | null>(null)

  const numericDeltas = (() => {
    if (!insight?.deltas) return []
    return (insight.deltas || [])
      .filter(d => typeof d.clusterA.value === 'number' && typeof d.clusterB.value === 'number')
      .map(d => ({
        dimension: d.dimension,
        [d.clusterA.name]: d.clusterA.value as number,
        [d.clusterB.name]: d.clusterB.value as number,
        significance: d.significance }))
  })()

  const nonNumericDeltas = (() => {
    if (!insight?.deltas) return []
    return (insight.deltas || []).filter(
      d => typeof d.clusterA.value === 'string' || typeof d.clusterB.value === 'string',
    )
  })()

  // Collect ALL unique cluster names from deltas, not just the first two (#6873)
  const allClusters = useMemo(() => {
    if (!insight?.deltas) return []
    const names = new Set<string>()
    for (const d of insight.deltas || []) {
      if (typeof d.clusterA.value === 'number') names.add(d.clusterA.name)
      if (typeof d.clusterB.value === 'number') names.add(d.clusterB.name)
    }
    return Array.from(names)
  }, [insight])

  const chartOption = useMemo(() => {
    if (numericDeltas.length === 0 || allClusters.length < 2) return {}
    return {
      backgroundColor: 'transparent',
      grid: { left: 30, right: 10, top: 5, bottom: 20 },
      xAxis: {
        type: 'category' as const,
        data: [...new Set(numericDeltas.map(d => d.dimension))],
        axisLabel: { fontSize: CHART_AXIS_FONT_SIZE_SM, color: CHART_TICK_COLOR },
        axisTick: { show: false },
        axisLine: { show: false },
      },
      yAxis: {
        type: 'value' as const,
        axisLabel: { fontSize: CHART_AXIS_FONT_SIZE_SM, color: CHART_TICK_COLOR },
        axisTick: { show: false },
        axisLine: { show: false },
        splitLine: { lineStyle: { color: CHART_GRID_STROKE, type: 'dashed' as const } },
      },
      tooltip: {
        trigger: 'axis' as const,
        backgroundColor: (CHART_TOOLTIP_CONTENT_STYLE as Record<string, unknown>).backgroundColor as string,
        borderColor: (CHART_TOOLTIP_CONTENT_STYLE as Record<string, unknown>).borderColor as string,
        textStyle: { color: CHART_TOOLTIP_TEXT_COLOR, fontSize: Number(CHART_TOOLTIP_FONT_SIZE_COMPACT.replace('px', '')) },
      },
      series: allClusters.map((clusterName, idx) => ({
        name: clusterName,
        type: 'bar' as const,
        data: [...new Set(numericDeltas.map(d => d.dimension))].map(dim => {
          const match = numericDeltas.find(d => d.dimension === dim && (d as Record<string, unknown>)[clusterName] !== undefined)
          return match ? (match as Record<string, unknown>)[clusterName] as number : null
        }),
        itemStyle: { color: CLUSTER_COLORS[idx % CLUSTER_COLORS.length], borderRadius: [4, 4, 0, 0] },
      })),
    }
  }, [numericDeltas, allClusters])

  if (!isLoading && deltaInsightsRaw.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-muted-foreground py-8">
        <GitCompare className="w-8 h-8 mb-2 opacity-50" />
        <p className="text-sm">No cluster deltas detected</p>
        <p className="text-xs mt-1">Shared workloads are consistent across clusters</p>
      </div>
    )
  }

  return (
    <div className="space-y-3 p-1">
      <CardControlsRow
        cardControls={{
          limit,
          onLimitChange: setLimit,
          sortBy,
          sortOptions: INSIGHT_SORT_OPTIONS,
          onSortChange: (v) => setSortBy(v as InsightSortField),
          sortDirection,
          onSortDirectionChange: setSortDirection }}
      />

      {/* Workload selector */}
      {deltaInsights.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {(deltaInsights || []).map((ins, i) => (
            <button
              key={ins.id}
              onClick={() => setSelectedInsight(i)}
              className={`text-2xs px-2 py-1 rounded whitespace-nowrap ${
                i === selectedInsight
                  ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
                  : 'bg-secondary/50 text-muted-foreground hover:bg-secondary'
              }`}
            >
              {String((ins.relatedResources || [])[0] || ins.title)}
            </button>
          ))}
        </div>
      )}

      {insight && (
        <>
          <div className="flex items-center gap-2">
            <InsightSourceBadge source={insight.source} confidence={insight.confidence} />
            <StatusBadge
              color={insight.severity === 'critical' ? 'red' : insight.severity === 'warning' ? 'yellow' : 'blue'}
              size="xs"
            >
              {insight.severity}
            </StatusBadge>
            <span className="text-xs text-muted-foreground flex-1">{insight.description}</span>
          </div>

          {/* Legend — show all clusters, not just first two (#6873) */}
          {allClusters.length >= 2 && (
            <div className="flex items-center gap-4 flex-wrap">
              {allClusters.map((name, idx) => (
                <div key={name} className="flex items-center gap-1">
                  <div
                    className="w-2.5 h-2.5 shrink-0 rounded-sm border border-foreground/50 bg-current bg-clip-padding"
                    style={{ color: CLUSTER_COLORS[idx % CLUSTER_COLORS.length] }}
                  />
                  <span className="text-2xs text-muted-foreground">{name}</span>
                </div>
              ))}
            </div>
          )}

          {/* Numeric deltas as bar chart */}
          {numericDeltas.length > 0 && allClusters.length >= 2 && (
            <div className="h-32">
              <LazyEChart
                option={chartOption}
                style={CHART_STYLE}
                notMerge={true}
                opts={{ renderer: 'svg' }}
              />
            </div>
          )}

          {/* Non-numeric deltas as list */}
          {nonNumericDeltas.length > 0 && (
            <div className="space-y-1">
              {(nonNumericDeltas || []).map((delta, i) => (
                <div
                  key={`${delta.dimension}-${i}`}
                  className={`rounded-lg border p-2 ${SIGNIFICANCE_COLORS[delta.significance] || SIGNIFICANCE_COLORS.low}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-y-2">
                    <span className="text-xs font-medium">{delta.dimension}</span>
                    <StatusBadge
                      color={delta.significance === 'high' ? 'red' : delta.significance === 'medium' ? 'yellow' : 'gray'}
                      size="xs"
                    >
                      {delta.significance}
                    </StatusBadge>
                  </div>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="text-2xs text-blue-400">{delta.clusterA.name}: {String(delta.clusterA.value)}</span>
                    <span className="text-2xs text-muted-foreground">vs</span>
                    <span className="text-2xs text-yellow-400">{delta.clusterB.name}: {String(delta.clusterB.value)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* AI remediation */}
          {insight.remediation && (
            <div className="bg-blue-500/5 border border-blue-500/20 rounded-lg p-2 mt-1">
              <div className="flex items-center gap-1 mb-1">
                <StatusBadge color="blue" size="xs">AI Suggestion</StatusBadge>
              </div>
              <p className="text-xs text-muted-foreground">{insight.remediation}</p>
            </div>
          )}

          {/* View details link */}
          <button
            onClick={() => setModalInsight(insight)}
            className="group flex items-center gap-1 text-2xs text-muted-foreground hover:text-foreground transition-colors mt-1"
          >
            View details
            <ChevronRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity" />
          </button>
        </>
      )}

      <InsightDetailModal
        isOpen={!!modalInsight}
        onClose={() => setModalInsight(null)}
        insight={modalInsight}
      />
    </div>
  )
}
