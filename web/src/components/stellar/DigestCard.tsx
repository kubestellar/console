import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { StellarNotification, StellarSolve } from '../../types/stellar'
import { RefreshIndicator } from '../ui/RefreshIndicator'
import { Button } from '../ui/Button'

const TEXT_MUTED_STYLE = { color: 'var(--s-text-muted)' } as const
const TEXT_DIM_STYLE = { color: 'var(--s-text-dim)' } as const
const FLEX_SPACER_STYLE = { flex: 1 } as const
const BOLD_STYLE = { fontWeight: 600 } as const
const BODY_TEXT_STYLE = { color: 'var(--s-text)', lineHeight: 1.5 } as const
const ICON_BUTTON_MUTED_STYLE = { background: 'none', border: 'none', cursor: 'pointer', color: 'var(--s-text-muted)' } as const
const ICON_BUTTON_DIM_STYLE = { background: 'none', border: 'none', cursor: 'pointer', color: 'var(--s-text-dim)' } as const

interface DigestCardProps {
  notification: StellarNotification
  solves: StellarSolve[]
  onDismiss: () => void
  onOpenEvent?: (eventId: string) => void
}

/**
 * DigestCard renders the once-a-day "overnight recap" notification pinned at
 * the top of the events panel. Expansion reveals the underlying solve list so
 * the operator can drill into individual outcomes — JARVIS would not leave
 * them counting on faith.
 */
export function DigestCard({ notification, solves, onDismiss, onOpenEvent }: DigestCardProps) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)

  // Pull a recent window of solves to render in the expanded list. The server
  // includes counts in the notification body, but the rich detail is whatever
  // the client has cached locally — so the expansion is best-effort.
  const since = Date.now() - 24 * 3600_000
  const window = (solves || []).filter(s => new Date(s.startedAt).getTime() >= since)
  const resolved = window.filter(s => s.status === 'resolved')
  const escalated = window.filter(s => s.status === 'escalated')
  const paused = window.filter(s => s.status === 'exhausted')

  return (
    <div className="mx-1 mb-2.5 mt-1.5 px-3 py-2.5" style={{
      borderLeft: '3px solid var(--s-info)',
      background: 'color-mix(in srgb, var(--s-info) 8%, transparent)',
      border: '1px solid color-mix(in srgb, var(--s-info) 25%, transparent)',
      borderRadius: 'var(--s-r)',
    }}>
      <div className="flex items-center gap-2">
        <span className="text-sm">⭐</span>
        <span
          className="font-mono text-xs"
          style={{
            fontWeight: 700,
            letterSpacing: '0.1em',
            textTransform: 'uppercase',
            color: 'var(--s-info)',
          }}
        >{t('stellar.digest.dailyRecap')}</span>
        <RefreshIndicator
          isRefreshing={false}
          lastUpdated={new Date(notification.createdAt)}
          size="xs"
          className="mr-1"
        />
        <div style={FLEX_SPACER_STYLE} />
        <Button
          variant="ghost"
          onClick={() => setExpanded(e => !e)}
          className="text-xs"
          style={ICON_BUTTON_MUTED_STYLE}
        >{expanded ? '▼' : '▶'}</Button>
        <Button
          variant="ghost"
          onClick={onDismiss}
          title={t('actions.dismiss')}
          className="text-xs"
          style={ICON_BUTTON_DIM_STYLE}
        >✕</Button>
      </div>
      <div className="mt-1.5 text-xs" style={BODY_TEXT_STYLE}>
        {notification.body}
      </div>

      {expanded && (
        <div className="mt-2 flex flex-col gap-1.5">
          <DigestGroup label={t('stellar.digest.autoFixed')} color="var(--s-success)" items={resolved} onOpen={onOpenEvent} />
          <DigestGroup label={t('stellar.digest.escalated')} color="var(--s-warning)" items={escalated} onOpen={onOpenEvent} />
          <DigestGroup label={t('stellar.digest.pausedAtBudget')} color="var(--s-warning)" items={paused} onOpen={onOpenEvent} />
        </div>
      )}
    </div>
  )
}

function DigestGroup({
  label, color, items, onOpen,
}: {
  label: string
  color: string
  items: StellarSolve[]
  onOpen?: (eventId: string) => void
}) {
  const { t } = useTranslation()

  if (items.length === 0) return null
  return (
    <div>
      <div
        className="font-mono text-xs"
        style={{
          fontWeight: 700,
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          color,
          marginBottom: 0,
        }}
      >
        {label} ({items.length})
      </div>
      <div className="flex flex-col gap-0.5">
        {items.map(item => (
          <Button
            variant="ghost"
            key={item.id}
            onClick={() => item.eventId && onOpen?.(item.eventId)}
            className="flex items-baseline gap-2 px-1.5 py-1 text-xs"
            style={{
              background: 'none', border: '1px solid var(--s-border-muted)',
              borderRadius: 'var(--s-rs)', textAlign: 'left',
              cursor: item.eventId ? 'pointer' : 'default', color: 'var(--s-text)',
            }}
          >
            <span className="font-mono text-xs" style={TEXT_MUTED_STYLE}>
              {item.cluster}/{item.namespace}
            </span>
            <span style={BOLD_STYLE}>{item.workload || '—'}</span>
            <span style={FLEX_SPACER_STYLE} />
            <span className="text-xs" style={TEXT_DIM_STYLE}>
              {t('stellar.digest.actionCount', { count: item.actionsTaken })}
            </span>
          </Button>
        ))}
      </div>
    </div>
  )
}
