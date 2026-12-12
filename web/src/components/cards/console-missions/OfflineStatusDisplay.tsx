import { Info, RefreshCw, Sparkles, TrendingUp } from 'lucide-react'
import { cn } from '../../../lib/cn'
import { StatGrid } from '../../ui/StatGrid'
import type { TFunction } from 'i18next'

interface OfflineStatusDisplayProps {
  currentClusterIssueCount: number
  firstCurrentIssueCluster: string | null
  gpuIssueCount: number
  firstGpuIssueCluster: string | null
  totalPredicted: number
  aiEnabled: boolean
  isAnalyzing: boolean
  aiPredictionCount: number
  criticalPredicted: number
  heuristicPredictionCount: number
  thresholds: {
    highRestartCount: number
    cpuPressure: number
    memoryPressure: number
  }
  predictionIntervalMinutes: number
  isDemoData?: boolean
  onDrillToCluster: (cluster: string) => void
  onTriggerAnalysis: () => void
  t: TFunction<['cards', 'common']>
}

export function OfflineStatusDisplay({
  currentClusterIssueCount,
  firstCurrentIssueCluster,
  gpuIssueCount,
  firstGpuIssueCluster,
  totalPredicted,
  aiEnabled,
  isAnalyzing,
  aiPredictionCount,
  criticalPredicted,
  heuristicPredictionCount,
  thresholds,
  predictionIntervalMinutes,
  isDemoData,
  onDrillToCluster,
  onTriggerAnalysis,
  t,
}: OfflineStatusDisplayProps) {
  return (
    <StatGrid cols={3} gap={2} className="mb-4" data-demo={isDemoData || undefined}>
      <div
        role={firstCurrentIssueCluster ? 'button' : undefined}
        tabIndex={firstCurrentIssueCluster ? 0 : undefined}
        onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.currentTarget.click() } }}
        className={cn(
          'p-2 rounded-lg border',
          currentClusterIssueCount > 0
            ? 'bg-red-500/10 border-red-500/20'
            : 'bg-green-500/10 border-green-500/20',
          firstCurrentIssueCluster && 'cursor-pointer hover:bg-red-500/20 transition-colors'
        )}
        onClick={() => {
          if (firstCurrentIssueCluster) {
            onDrillToCluster(firstCurrentIssueCluster)
          }
        }}
        title={currentClusterIssueCount > 0
          ? t('common:healthCheck.issuesTooltip', '{{count}} issues detected', { count: currentClusterIssueCount })
          : t('cards:consoleOfflineDetection.allHealthy', 'All Healthy')}
      >
        <div className="text-xl font-bold text-foreground">{currentClusterIssueCount}</div>
        <div className={cn('text-2xs', currentClusterIssueCount > 0 ? 'text-red-400' : 'text-green-400')}>
          {t('common:common.issues', { defaultValue: 'Issues' })}
        </div>
      </div>
      <div
        role={firstGpuIssueCluster ? 'button' : undefined}
        tabIndex={firstGpuIssueCluster ? 0 : undefined}
        onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.currentTarget.click() } }}
        className={cn(
          'p-2 rounded-lg border',
          gpuIssueCount > 0
            ? 'bg-yellow-500/10 border-yellow-500/20'
            : 'bg-green-500/10 border-green-500/20',
          firstGpuIssueCluster && 'cursor-pointer hover:bg-yellow-500/20 transition-colors'
        )}
        onClick={() => {
          if (firstGpuIssueCluster) {
            onDrillToCluster(firstGpuIssueCluster)
          }
        }}
        title={gpuIssueCount > 0 ? `${gpuIssueCount} GPU issue${gpuIssueCount !== 1 ? 's' : ''} - Click to view` : 'All GPUs available'}
      >
        <div className="text-xl font-bold text-foreground">{gpuIssueCount}</div>
        <div className={cn('text-2xs', gpuIssueCount > 0 ? 'text-yellow-400' : 'text-green-400')}>
          {t('cards:consoleOfflineDetection.gpuIssues', 'GPU Issues')}
        </div>
      </div>
      <div
        role={aiEnabled && !isAnalyzing ? 'button' : undefined}
        tabIndex={aiEnabled && !isAnalyzing ? 0 : undefined}
        onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.currentTarget.click() } }}
        className={cn(
          'p-2 rounded-lg border',
          totalPredicted > 0 ? 'bg-blue-500/10 border-blue-500/20' : 'bg-green-500/10 border-green-500/20',
          aiEnabled && !isAnalyzing && 'cursor-pointer hover:bg-blue-500/20 transition-colors'
        )}
        onClick={aiEnabled && !isAnalyzing ? () => onTriggerAnalysis() : undefined}
        title={`Predictive Failure Detection:

Heuristic Rules (instant):
 Pods with ${thresholds.highRestartCount}+ restarts → likely to crash
 Clusters with >${thresholds.cpuPressure}% CPU → throttling risk
 Clusters with >${thresholds.memoryPressure}% memory → OOM risk
 GPU nodes at full capacity → no headroom

AI Analysis (${aiEnabled ? `every ${predictionIntervalMinutes}m` : 'disabled'}):
${aiEnabled ? '• Trend detection over time\n• Correlated failure patterns\n• Anomaly detection' : '• Enable in Settings > Predictions'}

${totalPredicted > 0 ? `Current: ${heuristicPredictionCount} heuristic, ${aiPredictionCount} AI${criticalPredicted > 0 ? ` (${criticalPredicted} critical)` : ''}` : 'No predicted risks detected'}
${aiEnabled ? '\nClick to run AI analysis now' : ''}`}
      >
        <div className="flex items-center gap-1">
          {aiPredictionCount > 0 ? (
            <Sparkles className="w-3 h-3 text-blue-400" />
          ) : (
            <TrendingUp className={cn('w-3 h-3', totalPredicted > 0 ? 'text-blue-400' : 'text-green-400')} />
          )}
          <span className="text-xl font-bold text-foreground">{totalPredicted}</span>
          {isAnalyzing && (
            <RefreshCw className="w-3 h-3 text-blue-400 animate-spin" />
          )}
        </div>
        <div className={cn(
          'text-2xs flex items-center gap-1',
          totalPredicted > 0 ? 'text-blue-400' : 'text-green-400'
        )}>
          {t('cards:consoleOfflineDetection.predicted', 'Predicted')}
          <Info className="w-3 h-3 opacity-60" />
        </div>
      </div>
    </StatGrid>
  )
}
