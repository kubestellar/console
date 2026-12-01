import { AlertTriangle, CheckCircle, Diff, FileText, Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cn } from '../../../lib/cn'
import type { DriftChange } from './drift-drilldown'

interface DriftChangesTabProps {
  changes: DriftChange[] | null
  changesLoading: boolean
  changesError: string | null
  onChangeClick: (change: DriftChange) => void
  getChangeTypeStyle: (type: string) => { bg: string; text: string; label: string }
}

export function DriftChangesTab({
  changes,
  changesLoading,
  changesError,
  onChangeClick,
  getChangeTypeStyle,
}: DriftChangesTabProps) {
  const { t } = useTranslation()

  return (
    <div className="space-y-4">
      <h4 className="text-sm font-medium text-foreground">Drifted Resources ({changes?.length || 0})</h4>
      {changesError && (
        <div className="flex items-center gap-2 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span className="text-sm">{changesError}</span>
        </div>
      )}
      {changesLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
        </div>
      ) : changes && changes.length > 0 ? (
        <div className="space-y-2">
          {changes.map((change, i) => {
            const changeStyle = getChangeTypeStyle(change.changeType)
            const isClickable = (change.kind === 'Pod' || change.kind === 'Deployment') && !!change.namespace
            return (
              <div
                key={i}
                {...(isClickable ? { role: 'button' as const, tabIndex: 0 } : {})}
                onClick={() => onChangeClick(change)}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && isClickable) {
                    e.preventDefault()
                    onChangeClick(change)
                  }
                }}
                className={cn(
                  'flex items-center justify-between p-3 rounded-lg border border-border bg-card/50',
                  (change.kind === 'Pod' || change.kind === 'Deployment') && change.namespace
                    ? 'cursor-pointer hover:bg-card/80 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-400'
                    : ''
                )}
              >
                <div className="flex items-center gap-3">
                  <span className={cn('px-2 py-0.5 rounded text-xs font-medium', changeStyle.bg, changeStyle.text)}>
                    {changeStyle.label}
                  </span>
                  <div>
                    <span className="text-sm font-medium text-foreground">{change.kind}/{change.name}</span>
                    {change.namespace && <span className="text-xs text-muted-foreground ml-2">({change.namespace})</span>}
                  </div>
                </div>
                {(change.kind === 'Pod' || change.kind === 'Deployment') && change.namespace && (
                  <svg className="w-4 h-4 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        <div className="text-center py-12 text-muted-foreground">
          <CheckCircle className="w-12 h-12 mx-auto mb-3 opacity-50 text-green-400" />
          <p className="text-green-400">{t('drilldown.drift.noDrifted')}</p>
          <p className="text-xs mt-1">{t('drilldown.drift.allMatch')}</p>
        </div>
      )}
    </div>
  )
}

interface DriftDiffTabProps {
  selectedChange: DriftChange | null
}

export function DriftDiffTab({ selectedChange }: DriftDiffTabProps) {
  const { t } = useTranslation()

  return (
    <div className="space-y-4">
      <h4 className="text-sm font-medium text-foreground">{t('drilldown.drift.configDiff')}</h4>
      {selectedChange ? (
        <div className="space-y-4">
          <div className="p-3 rounded-lg bg-secondary/50">
            <span className="text-sm text-foreground">
              {selectedChange.kind}/{selectedChange.name}
              {selectedChange.namespace && ` in ${selectedChange.namespace}`}
            </span>
          </div>
          {selectedChange.diff ? (
            <div className="p-4 rounded-lg border border-border bg-card/50">
              <pre className="text-sm font-mono whitespace-pre-wrap overflow-x-auto">{selectedChange.diff}</pre>
            </div>
          ) : selectedChange.fields && selectedChange.fields.length > 0 ? (
            <div className="space-y-2">
              {selectedChange.fields.map((field, i) => (
                <div key={i} className="p-3 rounded-lg border border-border bg-card/50">
                  <div className="text-xs text-muted-foreground mb-2 font-mono">{field.path}</div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <span className="text-xs text-muted-foreground">Git:</span>
                      <pre className="text-sm text-green-400 mt-1">{field.gitValue}</pre>
                    </div>
                    <div>
                      <span className="text-xs text-muted-foreground">{t('drilldown.fields.cluster')}</span>
                      <pre className="text-sm text-red-400 mt-1">{field.clusterValue}</pre>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-12 text-muted-foreground">
              <FileText className="w-12 h-12 mx-auto mb-3 opacity-50" />
              <p>{t('drilldown.drift.diffNotAvailable')}</p>
              <p className="text-xs mt-1">{t('drilldown.drift.selectResourceChanges')}</p>
            </div>
          )}
        </div>
      ) : (
        <div className="text-center py-12 text-muted-foreground">
          <Diff className="w-12 h-12 mx-auto mb-3 opacity-50" />
          <p>{t('drilldown.drift.selectResourceDiff')}</p>
          <p className="text-xs mt-1">{t('drilldown.drift.chooseDrifted')}</p>
        </div>
      )}
    </div>
  )
}
