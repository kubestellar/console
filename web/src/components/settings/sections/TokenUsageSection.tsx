import { useState, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Save, Coins, RefreshCw } from 'lucide-react'
import { StatusBadge } from '../../../components/ui/StatusBadge'
import { Button } from '../../../components/ui/Button'
import { ConfirmDialog } from '../../../lib/modals/ConfirmDialog'
import { getTokenAlertLevel, type TokenUsage, type TokenAlertLevel } from '../../../hooks/useTokenUsage'
import { UI_FEEDBACK_TIMEOUT_MS } from '../../../lib/constants/network'
import { STATUS_BORDER_COLORS } from '../../../lib/constants/status-colors'

interface TokenUsageSectionProps {
  usage: TokenUsage
  updateSettings: (settings: Partial<Omit<TokenUsage, 'used' | 'resetDate'>>) => void
  resetUsage: () => void
  isDemoData: boolean
}

// Demo-mode styles (issue #26509): the demo indicator reads the same warning
// palette the alert levels use, named once so the class strings live in one place.
const STATUS_TEXT_STYLES = { demo: 'text-yellow-400' } as const
const STATUS_BAR_STYLES = { demo: 'bg-yellow-500' } as const

const TOKEN_ALERT_TEXT_STYLES: Record<TokenAlertLevel, string> = {
  normal: 'text-green-400',
  warning: 'text-yellow-400',
  critical: 'text-red-400',
  stopped: 'text-red-400 font-medium',
}

const TOKEN_ALERT_BAR_STYLES: Record<TokenAlertLevel, string> = {
  normal: 'bg-green-500',
  warning: 'bg-yellow-500',
  critical: 'bg-red-500',
  stopped: 'bg-red-500',
}

/** Minimum allowable token limit (0 disables all AI operations). */
const MIN_TOKEN_LIMIT = 0
/** Token limit value that effectively disables all AI operations. */
const DISABLED_TOKEN_LIMIT = 0
/** Maximum allowable monthly token limit for spinbutton accessibility (aria-valuemax). */
const MAX_MONTHLY_TOKEN_LIMIT = 1_000_000_000
/** Percentage bounds for alert thresholds. */
const MIN_THRESHOLD_PERCENT = 0
const MAX_THRESHOLD_PERCENT = 100
/** Integer step for numeric form inputs. */
const INTEGER_INPUT_STEP = 1
/** Base-10 radix for integer parsing. */
const DECIMAL_RADIX = 10

/** Clamp and sanitize a numeric input value to a non-negative integer within [0, max]. */
function sanitizeNonNegativeInteger(value: string | number, max: number): number {
  const parsed = typeof value === 'number' ? Math.trunc(value) : parseInt(value, DECIMAL_RADIX)
  if (Number.isNaN(parsed)) return MIN_TOKEN_LIMIT
  return Math.min(Math.max(MIN_TOKEN_LIMIT, parsed), max)
}

export function TokenUsageSection({ usage, updateSettings, resetUsage, isDemoData }: TokenUsageSectionProps) {
  const { t } = useTranslation()
  const [tokenLimit, setTokenLimit] = useState(() =>
    sanitizeNonNegativeInteger(usage.limit, MAX_MONTHLY_TOKEN_LIMIT),
  )
  const [warningThreshold, setWarningThreshold] = useState(() =>
    sanitizeNonNegativeInteger(Math.round(usage.warningThreshold * MAX_THRESHOLD_PERCENT), MAX_THRESHOLD_PERCENT),
  )
  const [criticalThreshold, setCriticalThreshold] = useState(() =>
    sanitizeNonNegativeInteger(Math.round(usage.criticalThreshold * MAX_THRESHOLD_PERCENT), MAX_THRESHOLD_PERCENT),
  )
  const [saved, setSaved] = useState(false)
  const [thresholdError, setThresholdError] = useState<string | null>(null)
  // Replaces window.confirm for zero-limit destructive action (#8870)
  const [showZeroLimitConfirm, setShowZeroLimitConfirm] = useState(false)
  const savedTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined)
  const usagePercent = usage.limit > 0
    ? Math.min((usage.used / usage.limit) * MAX_THRESHOLD_PERCENT, MAX_THRESHOLD_PERCENT)
    : MIN_THRESHOLD_PERCENT
  const alertLevel = getTokenAlertLevel(usage)
  const usageBarClass = isDemoData ? STATUS_BAR_STYLES.demo : TOKEN_ALERT_BAR_STYLES[alertLevel]
  const usageTextClass = isDemoData ? STATUS_TEXT_STYLES.demo : TOKEN_ALERT_TEXT_STYLES[alertLevel]

  useEffect(() => {
    return () => clearTimeout(savedTimerRef.current)
  }, [])

  const commitSave = () => {
    const sanitizedLimit = sanitizeNonNegativeInteger(tokenLimit, MAX_MONTHLY_TOKEN_LIMIT)
    const sanitizedWarning = sanitizeNonNegativeInteger(warningThreshold, MAX_THRESHOLD_PERCENT)
    const sanitizedCritical = sanitizeNonNegativeInteger(criticalThreshold, MAX_THRESHOLD_PERCENT)
    updateSettings({
      limit: sanitizedLimit,
      warningThreshold: sanitizedWarning / MAX_THRESHOLD_PERCENT,
      criticalThreshold: sanitizedCritical / MAX_THRESHOLD_PERCENT,
    })
    setSaved(true)
    clearTimeout(savedTimerRef.current)
    savedTimerRef.current = setTimeout(() => setSaved(false), UI_FEEDBACK_TIMEOUT_MS)
  }

  const handleSaveTokenSettings = () => {
    const sanitizedLimit = sanitizeNonNegativeInteger(tokenLimit, MAX_MONTHLY_TOKEN_LIMIT)
    const sanitizedWarning = sanitizeNonNegativeInteger(warningThreshold, MAX_THRESHOLD_PERCENT)
    const sanitizedCritical = sanitizeNonNegativeInteger(criticalThreshold, MAX_THRESHOLD_PERCENT)

    // #8869: warning must be strictly less than critical, otherwise alert semantics invert
    if (sanitizedWarning >= sanitizedCritical) {
      setThresholdError(t('settings.tokens.validation.warningMustBeLower'))
      return
    }
    setThresholdError(null)

    // #8870: a limit of 0 silently disables all AI operations; require explicit confirmation
    // Uses themed ConfirmDialog instead of window.confirm for accessibility.
    if (sanitizedLimit === DISABLED_TOKEN_LIMIT) {
      setShowZeroLimitConfirm(true)
      return
    }

    commitSave()
  }

  return (
    <div id="token-usage-settings" className={`glass rounded-xl p-6 ${isDemoData ? `border ${STATUS_BORDER_COLORS.warning}` : ''}`}>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-secondary">
            <Coins className="w-5 h-5 text-muted-foreground" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-medium text-foreground">{t('settings.tokens.title')}</h2>
              {isDemoData && (
                <StatusBadge color="yellow" variant="outline" role="img" aria-label={t('settings.tokens.demoBadgeAriaLabel')}>
                  {t('settings.tokens.demoBadge')}
                </StatusBadge>
              )}
            </div>
            <p className="text-sm text-muted-foreground">{t('settings.tokens.subtitle')}</p>
          </div>
        </div>
        <Button
          variant="ghost"
          size="md"
          icon={<RefreshCw className="w-4 h-4" />}
          onClick={resetUsage}
        >
          {t('settings.tokens.resetUsage')}
        </Button>
      </div>

      {isDemoData && (
        <div className="mb-4 p-3 rounded-lg bg-yellow-500/10 border border-yellow-500/20">
          <p className="text-sm text-yellow-400/90">
            <strong className="font-medium">{t('settings.tokens.demoModeLabel')}</strong> {t('settings.tokens.demoModeMessage')}
          </p>
        </div>
      )}

      <div className="space-y-4">
        {/* Current usage */}
        <div className="p-4 rounded-lg bg-secondary/30">
          <div className="flex justify-between mb-2">
            <span className="text-sm text-muted-foreground">{t('settings.tokens.currentUsage')}</span>
            <span className="text-sm font-mono text-foreground">
              {usage.used.toLocaleString()} / {usage.limit.toLocaleString()} {t('settings.tokens.tokensLabel')}
            </span>
          </div>
          <div className="relative">
            <div className="h-2 bg-secondary rounded-full overflow-hidden">
              <div
                className={`h-full transition-all ${usageBarClass}`}
                style={{ width: `${usagePercent}%` }}
              />
            </div>
            <div className="flex justify-between mt-1">
              <span className={`text-xs font-medium ${usageTextClass}`}>
                {t('settings.tokens.percentUsed', { percent: usagePercent.toFixed(1) })}
              </span>
              <span className="text-xs text-muted-foreground">
                {t('settings.tokens.remaining', { count: Math.max(usage.limit - usage.used, 0).toLocaleString() })}
              </span>
            </div>
          </div>
        </div>

        {/* Settings */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label htmlFor="token-limit" className="block text-sm text-muted-foreground mb-1">{t('settings.tokens.monthlyLimit')}</label>
            <input
              id="token-limit"
              type="number"
              value={tokenLimit}
              onChange={(e) => setTokenLimit(sanitizeNonNegativeInteger(e.target.value, MAX_MONTHLY_TOKEN_LIMIT))}
              min={MIN_TOKEN_LIMIT}
              max={MAX_MONTHLY_TOKEN_LIMIT}
              step={INTEGER_INPUT_STEP}
              aria-label={t('settings.tokens.monthlyLimit')}
              className="w-full px-3 py-2 rounded-lg bg-secondary border border-border text-foreground text-sm"
            />
            <p className="mt-1 text-xs text-muted-foreground">
              {t('settings.tokens.monthlyLimitHint')}
            </p>
          </div>
          <div>
            <label htmlFor="warning-threshold" className="block text-sm text-muted-foreground mb-1">{t('settings.tokens.warningAt')}</label>
            <div className="relative">
              <input
                id="warning-threshold"
                type="number"
                value={warningThreshold}
                onChange={(e) => setWarningThreshold(sanitizeNonNegativeInteger(e.target.value, MAX_THRESHOLD_PERCENT))}
                min={MIN_THRESHOLD_PERCENT}
                max={MAX_THRESHOLD_PERCENT}
                step={INTEGER_INPUT_STEP}
                aria-label="Warning threshold percentage"
                className="w-full pl-3 pr-10 py-2 rounded-lg bg-secondary border border-border text-foreground text-sm"
              />
              <span className="absolute right-8 top-1/2 -translate-y-1/2 text-yellow-400 text-sm pointer-events-none" aria-hidden="true">%</span>
            </div>
            <p className="mt-1 text-xs text-yellow-400/70">
              {t('settings.tokens.warningAtHint', { percent: warningThreshold })}
            </p>
          </div>
          <div>
            <label htmlFor="critical-threshold" className="block text-sm text-muted-foreground mb-1">{t('settings.tokens.criticalAt')}</label>
            <div className="relative">
              <input
                id="critical-threshold"
                type="number"
                value={criticalThreshold}
                onChange={(e) => setCriticalThreshold(sanitizeNonNegativeInteger(e.target.value, MAX_THRESHOLD_PERCENT))}
                min={MIN_THRESHOLD_PERCENT}
                max={MAX_THRESHOLD_PERCENT}
                step={INTEGER_INPUT_STEP}
                aria-label="Critical threshold percentage"
                className="w-full pl-3 pr-10 py-2 rounded-lg bg-secondary border border-border text-foreground text-sm"
              />
              <span className="absolute right-8 top-1/2 -translate-y-1/2 text-red-400 text-sm pointer-events-none" aria-hidden="true">%</span>
            </div>
            <p className="mt-1 text-xs text-red-400/70">
              {t('settings.tokens.criticalAtHint', { percent: criticalThreshold })}
            </p>
          </div>
        </div>

        {thresholdError && (
          <p role="alert" className="text-sm text-red-400">
            {thresholdError}
          </p>
        )}

        <button
          onClick={handleSaveTokenSettings}
          disabled={saved}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-purple-500 text-white hover:bg-purple-600 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Save className="w-4 h-4" />
          {saved ? t('settings.tokens.saved') : t('settings.tokens.saveSettings')}
        </button>
      </div>

      <ConfirmDialog
        isOpen={showZeroLimitConfirm}
        onClose={() => setShowZeroLimitConfirm(false)}
        onConfirm={() => { setShowZeroLimitConfirm(false); commitSave() }}
        title={t('settings.tokens.validation.limitZeroTitle')}
        message={t('settings.tokens.validation.limitZeroConfirm')}
        confirmLabel={t('settings.tokens.validation.limitZeroConfirmLabel')}
        variant="warning"
      />
    </div>
  )
}
