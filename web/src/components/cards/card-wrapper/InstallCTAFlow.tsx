import { useState } from 'react'
import { Loader2, Sparkles, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { CARD_INSTALL_MAP } from '../../../lib/cards/cardInstallMap'
import { loadMissionPrompt } from '../multi-tenancy/missionLoader'
import { ClusterSelectionDialog } from '../../missions/ClusterSelectionDialog'
import { ConfirmMissionPromptDialog } from '../../missions/ConfirmMissionPromptDialog'
import { useMissions } from '../../../hooks/useMissions'
import { useLocalAgent } from '../../../hooks/useLocalAgent'
import { useModalState, useModalNavigation } from '../../../lib/modals'
import { useDemoMode } from '../../../hooks/useDemoMode'

/** Timeout for fetching KB guide data (ms) */
const KB_FETCH_TIMEOUT_MS = 10_000

export interface InstallCTAFlowProps {
  cardType: string
  title: string
}

/**
 * Demo data install CTA button and its associated dialog chain:
 * 1. "Install for live data" button
 * 2. ClusterSelectionDialog (when agent connected)
 * 3. ConfirmMissionPromptDialog (review/edit prompt)
 * 4. Manual install guide modal (when agent not connected)
 *
 * This component subscribes to demo mode state to hide itself when demo mode
 * is toggled off, ensuring the CTA doesn't persist after switching to live data.
 */
export function InstallCTAFlow({ cardType, title }: InstallCTAFlowProps) {
  const { t } = useTranslation(['cards', 'common'])
  const { startMission, openSidebar } = useMissions()
  const { status: agentStatus } = useLocalAgent()
  const isAgentConnected = agentStatus === 'connected'
  const { isDemoMode } = useDemoMode()
  const { isOpen: showClusterSelect, open: openClusterSelect, close: closeClusterSelect } = useModalState()
  const [showInstallGuide, setShowInstallGuide] = useState<{
    mission: { mission?: { title?: string; description?: string; steps?: { title?: string; description?: string }[] } }
  } | null>(null)
  const [pendingMission, setPendingMission] = useState<{
    prompt: string
    clusters: string[]
  } | null>(null)
  // #25718 — the manual install-guide modal is a backdrop dialog rendered
  // inline (not BaseModal), so it needs the shared keyboard-navigation hook
  // for Escape-to-close; backdrop clicks already close it.
  useModalNavigation({
    isOpen: showInstallGuide !== null,
    onClose: () => setShowInstallGuide(null),
    enableEscape: true,
    enableBackspace: false,
  })
  const [isPreparingInstall, setIsPreparingInstall] = useState(false)
  const [installError, setInstallError] = useState<string | null>(null)

  // Hide the CTA when demo mode is off
  if (!isDemoMode) {
    return null
  }

  const installInfo = CARD_INSTALL_MAP[cardType]

  const installProjectName = installInfo?.project ?? t('cards:installFlow.componentsFallback', 'components')
  const installCtaLabel = isPreparingInstall
    ? t('cards:installFlow.loading', 'Loading install flow…')
    : t('cards:installFlow.cta', { defaultValue: 'Install {{project}} for live data', project: installProjectName })

  const handleClick = async () => {
    if (isPreparingInstall) return
    setInstallError(null)
    if (isAgentConnected && installInfo) {
      openClusterSelect()
    } else if (installInfo) {
      setIsPreparingInstall(true)
      try {
        const resp = await fetch(`/console-kb/${installInfo.kbPaths[0]}`, { signal: AbortSignal.timeout(KB_FETCH_TIMEOUT_MS) })
        if (!resp.ok) throw new Error('Failed to load install guide')
        setShowInstallGuide({ mission: await resp.json() })
      } catch {
        setInstallError(t('cards:installGuideLoadFailed', 'Could not load the install guide. Try again.'))
      } finally {
        setIsPreparingInstall(false)
      }
    } else {
      startMission({
        title: `Set up ${title} for live data`,
        description: `Install and configure the components needed for live data`,
        type: 'deploy',
        initialPrompt: `The user is viewing the "${title}" dashboard card which is currently showing demo data. Help them install and configure whatever is needed to get live data for this card.`,
      })
      openSidebar()
    }
  }

  return (
    <>
      {/* Install CTA button — rendered by CardWrapper as a pinned footer
          outside the card's scroll container. */}
      <div className="border-t border-yellow-500/10 pt-2">
        <button
          onClick={(e) => { e.stopPropagation(); void handleClick() }}
          disabled={isPreparingInstall}
          className="flex w-full flex-wrap items-center justify-center gap-1.5 rounded px-2 py-1.5 text-center text-xs text-yellow-400/80 transition-colors hover:bg-yellow-500/10 hover:text-yellow-300 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isPreparingInstall ? <Loader2 className="h-3 w-3 shrink-0 animate-spin" /> : <Sparkles className="h-3 w-3 shrink-0" />}
          <span className="min-w-0 whitespace-normal break-words">{installCtaLabel}</span>
        </button>
        {installError && <p className="mt-2 text-xs text-red-300">{installError} <button type="button" className="underline underline-offset-2" onClick={() => void handleClick()}>{t('common:actions.retry')}</button></p>}
      </div>

      {/* Cluster selection dialog (agent available) */}
      {showClusterSelect && installInfo && (
        <ClusterSelectionDialog
          isOpen={showClusterSelect}
          onCancel={closeClusterSelect}
          onSelect={async (clusters) => {
            closeClusterSelect()
            setInstallError(null)
            setIsPreparingInstall(true)
            try {
              const prompt = await loadMissionPrompt(
                installInfo.missionKey,
                `Install and configure ${installInfo.project} for live data on the "${title}" dashboard card.`,
                installInfo.kbPaths,
              )
              const safeClusters = clusters || []
              const clusterContext = safeClusters.length > 0
                // clusters[0] is intentional: used only when length === 1 (singular message)
                ? `\n\n**Target cluster(s):** ${safeClusters.join(', ')}\n\nPlease install on ${safeClusters.length === 1 ? `cluster "${safeClusters[0]}"` : `the following clusters: ${safeClusters.join(', ')}`}.`
                : ''
              setPendingMission({ prompt: prompt + clusterContext, clusters })
            } catch {
              setInstallError(t('cards:installGuidePrepareFailed', 'Could not prepare the install flow. Try again.'))
            } finally {
              setIsPreparingInstall(false)
            }
          }}
          missionTitle={`Install ${installInfo.project}`}
        />
      )}

      {/* Confirm/edit AI mission prompt (#5913) */}
      {pendingMission && installInfo && (
        <ConfirmMissionPromptDialog
          isOpen={!!pendingMission}
          missionTitle={`Install ${installInfo.project}`}
          missionDescription={`Install and configure ${installInfo.project}`}
          initialPrompt={pendingMission.prompt}
          onCancel={() => setPendingMission(null)}
          onConfirm={(editedPrompt) => {
            const { clusters } = pendingMission
            setPendingMission(null)
            startMission({
              title: `Install ${installInfo.project}`,
              description: `Install and configure ${installInfo.project}`,
              type: 'deploy',
              cluster: (clusters || []).length > 0 ? (clusters || []).join(',') : undefined,
              initialPrompt: editedPrompt,
              skipReview: true,
            })
            openSidebar()
          }}
        />
      )}

      {/* Manual install guide modal (no agent) */}
      {showInstallGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs" role="presentation" onClick={() => setShowInstallGuide(null)}>
          <div className="bg-card border border-border rounded-xl shadow-2xl max-w-lg w-full mx-4 max-h-[80vh] overflow-y-auto p-6" role="dialog" aria-modal="true" aria-labelledby="install-guide-title" onClick={e => e.stopPropagation()}>
            <div className="flex flex-wrap items-center justify-between gap-y-2 mb-4">
              <h3 id="install-guide-title" className="text-lg font-semibold">{showInstallGuide.mission.mission?.title ?? `Install ${installInfo?.project ?? 'Component'}`}</h3>
              <button onClick={() => setShowInstallGuide(null)} className="p-3 min-h-[44px] min-w-[44px] flex items-center justify-center hover:bg-secondary rounded" aria-label={t('common:actions.close')}><X className="w-4 h-4" /></button>
            </div>
            {showInstallGuide.mission.mission?.description && (
              <p className="text-sm text-muted-foreground mb-4">{showInstallGuide.mission.mission.description}</p>
            )}
            <ol className="space-y-4">
              {(showInstallGuide.mission.mission?.steps ?? []).map((step: { title?: string; description?: string }, i: number) => (
                <li key={i} className="flex gap-3">
                  <span className="shrink-0 w-6 h-6 rounded-full bg-purple-500/20 text-purple-400 text-xs flex items-center justify-center font-medium">{i + 1}</span>
                  <div className="flex-1 min-w-0">
                    {step.title && <p className="text-sm font-medium mb-1">{step.title}</p>}
                    {step.description && <div className="text-sm text-muted-foreground whitespace-pre-wrap">{step.description}</div>}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </>
  )
}
