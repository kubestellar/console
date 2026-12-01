import { Layers, Server } from 'lucide-react'
import type { ComponentType } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '../../../lib/cn'
import { ClusterBadge } from '../../ui/ClusterBadge'

type SeverityStyle = {
  bg: string
  text: string
  border: string
  icon: ComponentType<{ className?: string }>
}

interface DriftDrillDownHeaderProps {
  cluster: string
  namespace?: string
  driftSeverity: string
  severityStyle: SeverityStyle
  onNamespaceClick?: () => void
  onClusterClick: () => void
}

export function DriftDrillDownHeader({
  cluster,
  namespace,
  driftSeverity,
  severityStyle,
  onNamespaceClick,
  onClusterClick,
}: DriftDrillDownHeaderProps) {
  const { t } = useTranslation()
  const SeverityIcon = severityStyle.icon

  return (
    <div className="px-6 pt-6 pb-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-6 text-sm">
          {namespace && onNamespaceClick && (
            <button
              onClick={onNamespaceClick}
              className="flex items-center gap-2 hover:bg-purple-500/10 border border-transparent hover:border-purple-500/30 px-3 py-1.5 rounded-lg transition-all group cursor-pointer"
            >
              <Layers className="w-4 h-4 text-purple-400" />
              <span className="text-muted-foreground">{t('drilldown.fields.namespace')}</span>
              <span className="font-mono text-purple-400 group-hover:text-purple-300 transition-colors">{namespace}</span>
              <svg className="w-3 h-3 text-purple-400/70 group-hover:text-purple-400 transition-colors" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </button>
          )}
          <button
            onClick={onClusterClick}
            className="flex items-center gap-2 hover:bg-blue-500/10 border border-transparent hover:border-blue-500/30 px-3 py-1.5 rounded-lg transition-all group cursor-pointer"
          >
            <Server className="w-4 h-4 text-blue-400" />
            <span className="text-muted-foreground">{t('drilldown.fields.cluster')}</span>
            <ClusterBadge cluster={cluster.split('/').pop() || cluster} size="sm" />
            <svg className="w-3 h-3 text-blue-400/70 group-hover:text-blue-400 transition-colors" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </div>

        <span className={cn('px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1', severityStyle.bg, severityStyle.text, 'border', severityStyle.border)}>
          <SeverityIcon className="w-3 h-3" />
          {driftSeverity === 'None' || driftSeverity === 'Synced' ? 'In Sync' : 'Drifted'}
        </span>
      </div>
    </div>
  )
}

interface DriftTabBarProps {
  tabs: { id: string; label: string; icon: ComponentType<{ className?: string }> }[]
  activeTab: string
  onSelect: (tab: string) => void
}

export function DriftTabBar({ tabs, activeTab, onSelect }: DriftTabBarProps) {
  return (
    <div className="border-b border-border px-6">
      <div className="flex gap-1">
        {tabs.map((tab) => {
          const Icon = tab.icon
          return (
            <button
              key={tab.id}
              onClick={() => onSelect(tab.id)}
              className={cn(
                'px-4 py-2 text-sm font-medium flex items-center gap-2 border-b-2 transition-colors',
                activeTab === tab.id
                  ? 'text-primary border-primary'
                  : 'text-muted-foreground border-transparent hover:text-foreground hover:border-border'
              )}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}



