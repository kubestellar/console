/**
 * ComplianceFrameworks — Named regulatory compliance framework evaluation page.
 *
 * Shows PCI-DSS 4.0, SOC 2 Type II, and other frameworks with per-control
 * pass/fail results and an overall compliance score.
 *
 * NOTE (#9769): This component previously called `useClusters()` directly
 * just to populate the cluster dropdown. That heavyweight hook subscribes
 * to the shared cluster cache and triggers re-renders on every cache update
 * (health checks, WS pings, etc.). Combined with VersionCheckProvider
 * cascading re-renders through EnterpriseLayout, this produced React error
 * #185 ("Cannot update a component while rendering a different component").
 * Fix: replaced useClusters() with a lightweight `useClusterNames()` hook
 * that subscribes via useSyncExternalStore and only re-renders when the
 * actual list of cluster names changes.
 */
import { useState, useMemo, useEffect, useCallback, memo } from 'react'
import { Shield, Loader2 } from 'lucide-react'
import { UnifiedDashboard } from '../../lib/unified/dashboard/UnifiedDashboard'
import { complianceFrameworksDashboardConfig } from '../../config/dashboards/compliance-frameworks'
import { useComplianceFrameworks, useFrameworkEvaluation } from '../../hooks/useComplianceFrameworks'
import { DashboardHeader } from '../shared/DashboardHeader'
import { RotatingTip } from '../ui/RotatingTip'
import { RefreshIndicator } from '../ui/RefreshIndicator'
import { useTranslation } from 'react-i18next'
import { moveFocusByKey } from '../../lib/a11y/rovingFocus'
import { useAutoRefresh, useFirstLoad } from './useAutoRefresh'
import { ScoreRing, ControlAccordion, FrameworkCard } from './ComplianceFrameworks.parts'
import { useClusterNames } from './ComplianceFrameworks.hooks'

/* ────────── main page ────────── */

export const ComplianceFrameworksContent = memo(function ComplianceFrameworksContent() {
  const { t } = useTranslation()
  const { frameworks, isLoading: fwLoading, error: fwError, refetch } = useComplianceFrameworks()
  const clusterNames = useClusterNames()
  const { result, isEvaluating, error: evalError, evaluate } = useFrameworkEvaluation()

  const [selectedFwId, setSelectedFwId] = useState<string | null>(null)
  const [selectedCluster, setSelectedCluster] = useState<string>('')
  const [autoRefresh, setAutoRefresh] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)

  // Stable ID of the first framework — avoids re-running the effect when the
  // frameworks array gets a new reference but its contents haven't changed.
  const firstFwId = frameworks.length > 0 ? frameworks[0].id : null

  // Record timestamp when evaluation result arrives so the freshness indicator updates
  useEffect(() => {
    if (result) setLastUpdated(new Date())
  }, [result])

  // Auto-select first framework when loaded
  useEffect(() => {
    if (!selectedFwId && firstFwId) {
      setSelectedFwId(firstFwId)
    }
  }, [firstFwId, selectedFwId])

  const firstClusterName = clusterNames.length > 0 ? clusterNames[0] : null

  // Auto-select first cluster
  useEffect(() => {
    if (!selectedCluster && firstClusterName) {
      setSelectedCluster(firstClusterName)
    }
  }, [firstClusterName, selectedCluster])

  const selectedFw = useMemo(() => {
    if (selectedFwId) return frameworks.find(f => f.id === selectedFwId) ?? null
    return null
  }, [frameworks, selectedFwId])

  const handleEvaluate = useCallback(() => {
    if (selectedFw && selectedCluster) {
      evaluate(selectedFw.id, selectedCluster)
    }
  }, [selectedFw, selectedCluster, evaluate])

  /* ────────── render ────────── */

  useAutoRefresh(autoRefresh, refetch)
  const isFirstLoad = useFirstLoad(fwLoading, fwError)

  if (isFirstLoad) {
    return (
      <div className="flex items-center justify-center h-64 text-muted-foreground">
        <Loader2 className="w-6 h-6 animate-spin mr-2" />
        {t('compliance.loadingFrameworks')}
      </div>
    )
  }

  if (fwError) {
    return (
      <div className="p-6 text-red-400">
        <p className="font-medium">{t('compliance.failedToLoad')}</p>
        <p className="text-sm mt-1">{fwError}</p>
        <button onClick={refetch} className="mt-3 text-sm text-blue-400 hover:underline" type="button">
          {t('compliance.retry')}
        </button>
      </div>
    )
  }

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      <DashboardHeader
        title={t('compliance.title')}
        subtitle={t('compliance.subtitle')}
        isFetching={fwLoading}
        onRefresh={refetch}
        autoRefresh={autoRefresh}
        onAutoRefreshChange={setAutoRefresh}
        autoRefreshId="frameworks-auto-refresh"
        rightExtra={<RotatingTip page="compliance" />}
      />

      {/* Framework picker — arrow key navigation (#21301) */}
      <div
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
        role="group"
        aria-label={t('compliance.selectFramework', 'Select a compliance framework')}
        onKeyDown={(e) => {
          moveFocusByKey(e, { selector: 'button:not([disabled])', orientation: 'both' })
        }}
      >
        {frameworks.map((fw, index) => (
          <FrameworkCard
            key={fw.id}
            fw={fw}
            selected={fw.id === selectedFwId}
            onSelect={() => setSelectedFwId(fw.id)}
            isFirst={index === 0}
          />
        ))}
      </div>

      {/* Evaluate bar */}
      {selectedFw && (
        <div className="flex items-center gap-4 p-4 rounded-lg border border-border bg-card">
          <span className="text-sm text-foreground font-medium whitespace-nowrap">
            Evaluate <span className="text-blue-400">{selectedFw.name}</span> on:
          </span>
          <select
            value={selectedCluster}
            onChange={e => setSelectedCluster(e.target.value)}
            className="flex-1 max-w-xs bg-secondary text-foreground text-sm rounded-md border border-border px-3 py-1.5 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
          >
            {clusterNames.length === 0 && <option value="">{t('compliance.noClustersAvailable')}</option>}
            {clusterNames.map(name => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
          <button
            onClick={handleEvaluate}
            disabled={isEvaluating || !selectedCluster}
            className="px-4 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:bg-secondary disabled:text-muted-foreground text-white text-sm font-medium rounded-md transition-colors flex items-center gap-2"
            type="button"
          >
            {isEvaluating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Shield className="w-4 h-4" />}
            {isEvaluating ? t('compliance.evaluating') : t('compliance.runEvaluation')}
          </button>
        </div>
      )}

      {/* Error */}
      {evalError && (
        <div className="p-4 rounded-lg bg-red-500/10 border border-red-500/20 text-sm text-red-400">
          {evalError}
        </div>
      )}

      {/* Results */}
      {result && (
        <div className="space-y-6">
          {/* Score summary */}
          <div className="flex items-center gap-8 p-6 rounded-lg border border-border bg-card">
            <ScoreRing score={result.score} />
            <div className="space-y-2">
              <h2 className="text-lg font-bold text-foreground">{result.framework_name}</h2>
              <p className="text-sm text-muted-foreground">
                Cluster: <span className="text-foreground">{result.cluster}</span>
              </p>
              <div className="flex gap-4 text-sm">
                <span className="text-emerald-400">✓ {result.passed} passed</span>
                <span className="text-red-400">✗ {result.failed} failed</span>
                <span className="text-yellow-400">◐ {result.partial} partial</span>
                {result.skipped > 0 && <span className="text-muted-foreground">— {result.skipped} skipped</span>}
              </div>
              <p className="text-xs text-muted-foreground">
                Evaluated at {new Date(result.evaluated_at).toLocaleString()}
              </p>
              <RefreshIndicator
                isRefreshing={isEvaluating}
                lastUpdated={lastUpdated}
                size="xs"
                className="mt-1"
              />
            </div>
          </div>

          {/* Control-by-control results */}
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
              Controls ({result.controls.length})
            </h3>
            {result.controls.map(ctrl => (
              <ControlAccordion key={ctrl.id} control={ctrl} />
            ))}
          </div>
        </div>
      )}

      {/* Empty state */}
      {!result && !isEvaluating && selectedFw && (
        <div className="text-center py-12 text-muted-foreground">
          <Shield className="w-12 h-12 mx-auto mb-3 opacity-30" />
          <p className="text-sm">Select a framework and cluster, then click <strong>Run Evaluation</strong></p>
        </div>
      )}
    </div>
  )
})

export default function ComplianceFrameworks() {
  return (<>
    <ComplianceFrameworksContent />
    <UnifiedDashboard config={complianceFrameworksDashboardConfig} />
  </>)
}
