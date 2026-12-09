import { useState } from 'react'
import type { StellarNotification, StellarSolve, StellarWatch } from '../../types/stellar'
import { WatchCard } from './WatchCard'
import type { PendingAction } from './EventCard'
import { WatchDetailModal } from './WatchDetailModal'
import { clickableCardKeyboardProps } from '../../lib/cards/clickableCardKeyboardProps'

const SPACER_STYLE = { flex: 1 } as const
const DIM_TEXT_STYLE = { fontSize: 10, color: 'var(--s-text-dim)' } as const

interface Props {
  watches: StellarWatch[]
  onResolve: (id: string) => void
  onDismiss: (id: string) => void
  onSnooze: (id: string, minutes: number) => void
  onAction?: (prompt: string, action?: PendingAction) => void
  allNotifications?: StellarNotification[]
  solves?: StellarSolve[]
}

export function WatchesPanel({ watches, onResolve, onDismiss, onSnooze, onAction, allNotifications, solves }: Props) {
  const [collapsed, setCollapsed] = useState(false)
  const [detailWatch, setDetailWatch] = useState<StellarWatch | null>(null)
  const active = (watches || []).filter(w => w.status === 'active')

  if (active.length === 0) return null // hide panel entirely when nothing watched

  return (
    <div style={{
      borderBottom: '1px solid var(--s-border)',
      flexShrink: 0,
    }}>
      {/* Title row */}
      <div
        onClick={() => setCollapsed(c => !c)}
        {...clickableCardKeyboardProps(() => setCollapsed(c => !c))}
        className="flex items-center gap-1.5 px-3 py-2"
        style={{
          cursor: 'pointer',
          userSelect: 'none',
        }}
      >
        <span style={{
          fontFamily: 'var(--s-mono)',
          fontSize: 10,
          fontWeight: 600,
          letterSpacing: '0.1em',
          textTransform: 'uppercase',
          color: 'var(--s-text-muted)',
        }}>
          Watching
        </span>
        <span className="px-1.5" style={{
          fontFamily: 'var(--s-mono)',
          fontSize: 10,
          color: 'var(--s-info)',
          background: 'color-mix(in srgb, var(--s-info) 10%, transparent)',
          border: '1px solid color-mix(in srgb, var(--s-info) 25%, transparent)',
          borderRadius: 10,
        }}>
          {active.length}
        </span>
        <div style={SPACER_STYLE} />
        <span style={DIM_TEXT_STYLE}>
          {collapsed ? '▾' : '▴'}
        </span>
      </div>

      {!collapsed && (
        <div className="px-2 pb-2">
          {active.map(w => (
            <WatchCard
              key={w.id}
              watch={w}
              allNotifications={allNotifications}
              solves={solves}
              onResolve={onResolve}
              onDismiss={onDismiss}
              onSnooze={onSnooze}
              onAction={onAction}
              onOpenDetail={setDetailWatch}
            />
          ))}
        </div>
      )}

      {detailWatch && (
        <WatchDetailModal
          watch={detailWatch}
          allNotifications={allNotifications || []}
          solves={solves || []}
          onClose={() => setDetailWatch(null)}
          onResolve={onResolve}
          onDismiss={onDismiss}
          onSnooze={onSnooze}
          onAction={onAction}
        />
      )}
    </div>
  )
}