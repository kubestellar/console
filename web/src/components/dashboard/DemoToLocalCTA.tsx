import { COPY_FEEDBACK_TIMEOUT_MS } from '../../lib/constants'
/**
 * Demo-to-Local CTA — shown on console.kubestellar.io to convert demo visitors.
 *
 * GA4 funnel data shows 104 users visit via console.kubestellar.io but 100%
 * abandon at Step 2 (Agent Connected) — they can't connect an agent from
 * the demo site. This CTA provides a clear path to a local install.
 */

import { useState, useEffect, useRef } from 'react'
import { useModalState } from '../../lib/modals'
import { Terminal, Copy, Check, X, Rocket, KeyRound } from 'lucide-react'
import { SetupInstructionsDialog } from '../setup/SetupInstructionsDialog'
import { isNetlifyDeployment, getDemoMode, hasRealToken } from '../../lib/demoMode'
import { safeGetItem, safeSetItem } from '../../lib/utils/localStorage'
import {
  STORAGE_KEY_DEMO_CTA_DISMISSED,
  STORAGE_KEY_HINTS_SUPPRESSED,
} from '../../lib/constants/storage'
import { emitDemoToLocalShown, emitDemoToLocalActioned, emitInstallCommandCopied } from '../../lib/analytics'
import { copyToClipboard } from '../../lib/clipboard'
import { useToast } from '../ui/Toast'
import { useTranslation } from 'react-i18next'

const NETLIFY_INSTALL_COMMAND = 'curl -sSL https://raw.githubusercontent.com/kubestellar/console/main/start.sh | bash'

/** How many seconds the "Copied!" confirmation shows */

export function DemoToLocalCTA() {
  const { showToast } = useToast()
  const { t } = useTranslation()
  const [dismissed, setDismissed] = useState(
    () => safeGetItem(STORAGE_KEY_DEMO_CTA_DISMISSED) === 'true'
  )
  const [hintsSuppressed] = useState(
    () => safeGetItem(STORAGE_KEY_HINTS_SUPPRESSED) === 'true'
  )
  const [copied, setCopied] = useState(false)
  const { isOpen: showSetupDialog, open: openSetupDialog, close: closeSetupDialog } = useModalState()
  const emittedRef = useRef(false)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Localhost without OAuth = user ran start.sh but hasn't configured GitHub OAuth yet
  const isLocalNoOAuth = !isNetlifyDeployment && getDemoMode() && !hasRealToken()
  // Fully set up local developers don't need onboarding CTAs — the same info
  // is available in the profile dropdown's Developer panel.
  const shouldShow =
    (isNetlifyDeployment || isLocalNoOAuth) &&
    !dismissed &&
    !hintsSuppressed

  useEffect(() => {
    if (shouldShow && isNetlifyDeployment && !emittedRef.current) {
      emittedRef.current = true
      emitDemoToLocalShown()
    }
  }, [shouldShow])

  // Clean up pending copy-feedback timer on unmount (#4663)
  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    }
  }, [])

  if (!shouldShow) return null

  const handleDismiss = () => {
    setDismissed(true)
    safeSetItem(STORAGE_KEY_DEMO_CTA_DISMISSED, 'true')
  }

  const handleCopy = async () => {
    try {
      await copyToClipboard(NETLIFY_INSTALL_COMMAND)
      setCopied(true)
      emitDemoToLocalActioned('copy_command')
      emitInstallCommandCopied('demo_to_local', NETLIFY_INSTALL_COMMAND)
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => setCopied(false), COPY_FEEDBACK_TIMEOUT_MS)
    } catch {
      // Clipboard API not available — select the text instead
      showToast(t('common.errors.clipboardFailed', 'Failed to copy to clipboard'), 'error')
      const el = document.querySelector('[data-install-command]') as HTMLElement
      if (el) {
        const range = document.createRange()
        range.selectNodeContents(el)
        window.getSelection()?.removeAllRanges()
        window.getSelection()?.addRange(range)
      }
    }
  }

  const handleSetupOAuth = () => {
    emitDemoToLocalActioned('setup_oauth')
    openSetupDialog()
  }

  // ── Localhost without OAuth — prompt to set up GitHub OAuth ──
  if (isLocalNoOAuth) {
    return (
      <div className="mb-4 rounded-xl border border-purple-500/20 bg-linear-to-br from-purple-500/5 via-blue-500/5 to-transparent p-4 animate-in slide-in-from-top-2 duration-300">
        <div className="flex items-start justify-between mb-3">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-purple-400" />
            <div>
              <p className="text-sm font-semibold text-foreground">
                Set up GitHub OAuth to sign in
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                You&apos;re viewing demo data &mdash; configure GitHub OAuth to authenticate and connect your clusters
              </p>
            </div>
          </div>
          <button
            onClick={handleDismiss}
            className="p-1 min-h-11 min-w-11 rounded hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors shrink-0"
            aria-label="Dismiss"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          onClick={handleSetupOAuth}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-purple-500/20 text-purple-400 hover:bg-purple-500/30 text-sm font-medium transition-colors"
        >
          <Rocket className="w-4 h-4" />
          Setup Guide
        </button>

        <SetupInstructionsDialog
          isOpen={showSetupDialog}
          onClose={closeSetupDialog}
        />
      </div>
    )
  }

  // ── State 1: Netlify — prompt to install locally ──
  return (
    <div className="mb-4 rounded-xl border border-blue-500/20 bg-linear-to-br from-blue-500/5 via-cyan-500/5 to-transparent p-4 animate-in slide-in-from-top-2 duration-300">
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-center gap-2">
          <Terminal className="w-4 h-4 text-blue-400" />
          <div>
            <p className="text-sm font-semibold text-foreground">
              Install KubeStellar Console locally to connect your clusters
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              You&apos;re viewing demo data &mdash; install locally to monitor your real clusters
            </p>
          </div>
        </div>
        <button
          onClick={handleDismiss}
          className="p-1 min-h-11 min-w-11 rounded hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors shrink-0"
          aria-label="Dismiss"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Install command with copy button */}
      <div className="flex items-center gap-2 mb-3">
        <code
          data-install-command
          className="flex-1 px-3 py-2 text-xs font-mono bg-secondary/50 rounded-lg border border-border/50 text-foreground overflow-x-auto whitespace-nowrap"
        >
          {NETLIFY_INSTALL_COMMAND}
        </code>
        <button
          onClick={handleCopy}
          className={`p-2 rounded-lg border transition-all shrink-0 ${
            copied
              ? 'bg-green-500/20 border-green-500/30 text-green-400'
              : 'bg-secondary/50 border-border/50 hover:border-blue-500/30 text-muted-foreground hover:text-foreground'
          }`}
          title={copied ? 'Copied!' : 'Copy install command'}
        >
          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
        </button>
      </div>

      <div className="flex items-center gap-3 text-xs">
        <span className="text-muted-foreground">
          Requires macOS, Linux, or WSL
        </span>
        <button
          onClick={handleSetupOAuth}
          className="flex items-center gap-1 text-blue-400 hover:text-blue-300 transition-colors"
        >
          Full setup guide <Rocket className="w-3 h-3" />
        </button>
      </div>

      <SetupInstructionsDialog
        isOpen={showSetupDialog}
        onClose={closeSetupDialog}
      />
    </div>
  )
}
