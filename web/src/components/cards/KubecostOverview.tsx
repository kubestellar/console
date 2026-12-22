import { TrendingDown, AlertTriangle, ExternalLink, AlertCircle, PieChart, ChevronRight, CheckCircle, XCircle } from 'lucide-react'
import { useDrillDownActions } from '../../hooks/useDrillDown'
import { useReportCardDataState } from './CardDataContext'
import { useTranslation } from 'react-i18next'

interface KubecostOverviewProps {
  config?: {
    endpoint?: string
  }
}

// Demo data for Kubecost integration
const DEMO_COST_SUMMARY = {
  totalMonthly: 12450,
  cpuCost: 5200,
  memoryCost: 3100,
  storageCost: 1850,
  networkCost: 890,
  gpuCost: 1410,
  efficiency: 72,
  savings: 2340,
}

const DEMO_COST_TRENDS = [
  { label: 'CPU', value: DEMO_COST_SUMMARY.cpuCost, color: 'bg-blue-500', percent: 42 },
  { label: 'Memory', value: DEMO_COST_SUMMARY.memoryCost, color: 'bg-green-500', percent: 25 },
  { label: 'Storage', value: DEMO_COST_SUMMARY.storageCost, color: 'bg-purple-500', percent: 15 },
  { label: 'GPU', value: DEMO_COST_SUMMARY.gpuCost, color: 'bg-yellow-500', percent: 11 },
  { label: 'Network', value: DEMO_COST_SUMMARY.networkCost, color: 'bg-cyan-500', percent: 7 },
]

const DEMO_RECOMMENDATIONS = [
  { type: 'rightsize', description: 'Rightsize 12 over-provisioned workloads', savings: 890 },
  { type: 'idle', description: 'Remove 3 idle workloads', savings: 450 },
  { type: 'spot', description: 'Use spot instances for batch jobs', savings: 1000 },
]

const EFFICIENCY_HEALTH = (efficiency: number) => {
  if (efficiency >= 80) return { labelKey: 'kubecostOverview.healthStatusHealthy' as const, Icon: CheckCircle, color: 'text-green-400', bg: 'bg-green-500/10', border: 'border-green-500/20' }
  if (efficiency >= 60) return { labelKey: 'kubecostOverview.healthStatusModerate' as const, Icon: AlertTriangle, color: 'text-yellow-400', bg: 'bg-yellow-500/10', border: 'border-yellow-500/20' }
  return { labelKey: 'kubecostOverview.healthStatusCritical' as const, Icon: XCircle, color: 'text-red-400', bg: 'bg-red-500/10', border: 'border-red-500/20' }
}

export function KubecostOverview({ config: _config }: KubecostOverviewProps) {
  const { t } = useTranslation('cards')
  const { drillToCost } = useDrillDownActions()
  useReportCardDataState({ hasData: true, isFailed: false, consecutiveFailures: 0, isDemoData: false, isRefreshing: false })

  const efficiencyHealth = EFFICIENCY_HEALTH(DEMO_COST_SUMMARY.efficiency)
  const { Icon: HealthIcon } = efficiencyHealth

  return (
    <div className="h-full flex flex-col min-h-card content-loaded">
      {/* Controls */}
      <div className="flex items-center justify-end gap-1 mb-3">
        <a
          href="https://www.kubecost.com/"
          target="_blank"
          rel="noopener noreferrer"
          className="p-1 hover:bg-secondary rounded transition-colors text-muted-foreground hover:text-purple-400 min-h-11 min-w-11"
          title="Kubecost Website"
        >
          <ExternalLink className="w-4 h-4" />
        </a>
      </div>

      {/* Cost health status indicator */}
      <div className={`flex items-center gap-2 p-2 mb-3 rounded-lg ${efficiencyHealth.bg} border ${efficiencyHealth.border} text-xs`}>
        <HealthIcon className={`w-4 h-4 ${efficiencyHealth.color} shrink-0`} aria-hidden="true" />
        <div className="flex-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <span className={`font-medium ${efficiencyHealth.color}`}>{t(efficiencyHealth.labelKey)}</span>
          <span className="text-muted-foreground">{t('kubecostOverview.efficiencyLabel', { efficiency: DEMO_COST_SUMMARY.efficiency })}</span>
          <span className="text-muted-foreground">{t('kubecostOverview.recommendationsCount', { count: DEMO_RECOMMENDATIONS.length })}</span>
        </div>
      </div>

      {/* Integration notice */}
      <div className="flex items-start gap-2 p-2 mb-3 rounded-lg bg-green-500/10 border border-green-500/20 text-xs">
        <AlertCircle className="w-4 h-4 text-green-400 shrink-0 mt-0.5" />
        <div>
          <p className="text-green-400 font-medium">Kubecost Integration</p>
          <p className="text-muted-foreground">
            Install Kubecost for detailed cost allocation and optimization recommendations.{' '}
            <a href="https://docs.kubecost.com/install-and-configure/install/first-time-user-guide" target="_blank" rel="noopener noreferrer" className="text-purple-400 hover:underline inline-block py-2">
              Install guide →
            </a>
          </p>
        </div>
      </div>

      {/* Cost overview */}
      <div className="grid grid-cols-2 gap-2 mb-3">
        <div className="p-3 rounded-lg bg-linear-to-r from-green-500/20 to-green-500/20 border border-green-500/30">
          <p className="text-xs text-green-400 mb-1">{t('kubecostOverview.monthlyCost')}</p>
          <p className="text-xl font-bold text-foreground">${DEMO_COST_SUMMARY.totalMonthly.toLocaleString()}</p>
        </div>
        <div className="p-3 rounded-lg bg-linear-to-r from-purple-500/20 to-purple-500/20 border border-purple-500/30">
          <div className="flex items-center gap-1 mb-1">
            <p className="text-xs text-purple-400">Efficiency</p>
            <PieChart className="w-3 h-3 text-purple-400" />
          </div>
          <p className="text-xl font-bold text-foreground">{DEMO_COST_SUMMARY.efficiency}%</p>
        </div>
      </div>

      {/* Cost breakdown */}
      <div className="mb-3">
        <p className="text-xs text-muted-foreground font-medium mb-2">Cost Breakdown</p>
        <div className="h-3 rounded-full overflow-hidden flex">
          {DEMO_COST_TRENDS.map(trend => (
            <div
              key={trend.label}
              className={`${trend.color} first:rounded-l-full last:rounded-r-full`}
              style={{ width: `${trend.percent}%` }}
              title={`${trend.label}: $${trend.value}`}
            />
          ))}
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2">
          {DEMO_COST_TRENDS.map(trend => (
            <div key={trend.label} className="flex items-center gap-1 text-2xs">
              <div className={`w-2 h-2 rounded-full ${trend.color}`} />
              <span className="text-muted-foreground">{trend.label}: ${trend.value}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Savings recommendations */}
      <div className="flex-1 overflow-y-auto">
        <div className="flex flex-wrap items-center justify-between gap-y-2 mb-2">
          <p className="text-xs text-muted-foreground font-medium">{t('kubecostOverview.savingsRecommendations')}</p>
          <span className="flex items-center gap-1 text-xs text-green-400">
            <TrendingDown className="w-3 h-3" aria-hidden="true" />
            ${DEMO_COST_SUMMARY.savings}/mo potential
          </span>
        </div>
        <div className="space-y-2">
          {DEMO_RECOMMENDATIONS.map((rec, i) => (
            <div
              role="button"
              tabIndex={0}
              aria-label={t('cards:kubecostOverview.viewRecommendationAria', { description: rec.description })}
              onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.currentTarget.click() } }}
              key={i}
              onClick={() => drillToCost('all', {
                type: rec.type,
                description: rec.description,
                potentialSavings: rec.savings,
                source: 'kubecost',
              })}
              className="p-2 rounded-lg bg-secondary/30 hover:bg-secondary/50 transition-colors cursor-pointer group"
            >
              <div className="flex flex-wrap items-center justify-between gap-y-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-yellow-400" />
                  <span className="text-xs text-foreground group-hover:text-green-400">{rec.description}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-green-400 font-medium">-${rec.savings}</span>
                  <ChevronRight className="w-4 h-4 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Footer */}
      <div className="mt-3 pt-2 border-t border-border/50 flex flex-wrap items-center justify-between gap-y-2 text-xs text-muted-foreground">
        <span>{t('kubecostOverview.poweredBy')}</span>
        <a
          href="https://docs.kubecost.com/"
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1 text-purple-400 hover:text-purple-300 transition-colors"
        >
          <span>{t('kubecostOverview.docs')}</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </div>
  )
}
