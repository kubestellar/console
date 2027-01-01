import type { RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { Server, Clock, Layers, TrendingUp } from 'lucide-react'
import { CardClusterFilter } from '../../lib/cards/CardComponents'
import type { ClusterWithHealth } from '../../lib/cards/cardHooks'
import type { ChartMode, TimeRange } from './ClusterMetrics.data'

interface TimeRangeOption {
  value: TimeRange
  label: string
}

interface ClusterMetricsControlsBarProps {
  localClusterFilter: string[]
  filteredClusterCount: number
  availableClusters: ClusterWithHealth[]
  onToggleCluster: (cluster: string) => void
  onClearCluster: () => void
  showClusterFilter: boolean
  setShowClusterFilter: (open: boolean) => void
  clusterFilterRef: RefObject<HTMLDivElement | null>
  timeRange: TimeRange
  timeRangeOptions: TimeRangeOption[]
  onTimeRangeChange: (range: TimeRange) => void
  chartMode: ChartMode
  onChartModeChange: (mode: ChartMode) => void
}

export function ClusterMetricsControlsBar({
  localClusterFilter,
  filteredClusterCount,
  availableClusters,
  onToggleCluster,
  onClearCluster,
  showClusterFilter,
  setShowClusterFilter,
  clusterFilterRef,
  timeRange,
  timeRangeOptions,
  onTimeRangeChange,
  chartMode,
  onChartModeChange,
}: ClusterMetricsControlsBarProps) {
  const { t } = useTranslation(['cards'])

  return (
    <div className="flex flex-wrap @lg:flex-nowrap items-center gap-2 mb-3">
      {localClusterFilter.length > 0 && (
        <span className="flex items-center gap-1 text-xs text-muted-foreground bg-secondary/50 px-1.5 py-0.5 rounded">
          <Server className="w-3 h-3" />
          {filteredClusterCount}/{availableClusters.length}
        </span>
      )}

      <div className="flex items-center gap-1">
        <Clock className="w-3 h-3 text-muted-foreground" />
        {/* eslint-disable-next-line no-restricted-syntax -- moved verbatim from ClusterMetrics.tsx to preserve layout */}
        <select
          value={timeRange}
          onChange={(e) => onTimeRangeChange(e.target.value as TimeRange)}
          className="px-2 py-1 text-xs rounded-lg bg-secondary border border-border text-foreground cursor-pointer"
          title={t('cards:clusterMetrics.selectTimeRange')}
        >
          {timeRangeOptions.map(opt => (
            <option key={opt.value} value={opt.value}>{opt.label}</option>
          ))}
        </select>
      </div>

      <CardClusterFilter
        availableClusters={availableClusters}
        selectedClusters={localClusterFilter}
        onToggle={onToggleCluster}
        onClear={onClearCluster}
        isOpen={showClusterFilter}
        setIsOpen={setShowClusterFilter}
        containerRef={clusterFilterRef}
        minClusters={1}
      />

      {filteredClusterCount >= 1 && (
        <div className="flex items-center gap-1 ml-auto">
          <button
            onClick={() => onChartModeChange('total')}
            className={`flex items-center gap-1 px-2 py-1 text-xs rounded-lg transition-colors ${
              chartMode === 'total'
                ? 'bg-purple-500/20 text-purple-400'
                : 'text-muted-foreground hover:text-foreground hover:bg-secondary/50'
            }`}
            title={t('cards:clusterMetrics.showTotal')}
          >
            <TrendingUp className="w-3 h-3" />
            {t('cards:clusterMetrics.total')}
          </button>
          <button
            onClick={() => onChartModeChange('per-cluster')}
            className={`flex items-center gap-1 px-2 py-1 text-xs rounded-lg transition-colors ${
              chartMode === 'per-cluster'
                ? 'bg-purple-500/20 text-purple-400'
                : 'text-muted-foreground hover:text-foreground hover:bg-secondary/50'
            }`}
            title={t('cards:clusterMetrics.showPerCluster')}
          >
            <Layers className="w-3 h-3" />
            {t('cards:clusterMetrics.perCluster')}
          </button>
        </div>
      )}
    </div>
  )
}
