import { useState, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import {
  FLEX_MIN_WIDTH_STYLE,
  type BatchEvent,
  getStatusIcon,
  getStatusColor,
  formatElapsedSeconds,
} from './BatchMonitorModal.utils'

interface EventRowProps {
  event: BatchEvent
}

const FAILURE_REASON_STYLE = { fontSize: 10, color: 'var(--s-critical)' } as const
// EventRow renders once per batch event (batch.events.map), so these
// style objects are hoisted the same way FAILURE_REASON_STYLE already
// was: a fresh inline object per row per render defeats React's
// element reuse (issue #26109's re-render finding).
const EVENT_STEP_LABEL_STYLE = { fontFamily: 'var(--s-mono)', fontSize: 10, color: 'var(--s-text-muted)' } as const
const EVENT_ELAPSED_STYLE = { fontFamily: 'var(--s-mono)', fontSize: 10, color: 'var(--s-text-dim)', flexShrink: 0 } as const
const EVENT_NAME_STYLE = { fontSize: 12, fontWeight: 500, color: 'var(--s-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as const
const STEPS_HEADER_STYLE = { fontFamily: 'var(--s-mono)', fontSize: 10, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--s-text-muted)' } as const
const STEP_OUTPUT_STYLE = { fontFamily: 'var(--s-mono)', fontSize: 10, color: 'var(--s-text-muted)', wordBreak: 'break-all' } as const
const STEP_ERROR_STYLE = { fontFamily: 'var(--s-mono)', fontSize: 10, color: 'var(--s-critical)' } as const

export function EventRow({ event }: EventRowProps) {
  const [expanded, setExpanded] = useState(false)
  const { t } = useTranslation()

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      if (event.steps.length > 0) setExpanded(x => !x)
    }
  }, [event.steps.length])

  const hasSteps = event.steps.length > 0

  return (
    <div
      style={{
        border: '1px solid var(--s-border)',
        borderRadius: 'var(--s-rs)',
        background: event.status === 'in_progress' ? 'rgba(var(--s-info-rgb), 0.05)' : 'var(--s-surface-1)',
        overflow: 'hidden',
      }}
    >
      {/* Main row */}
      <div
        role={hasSteps ? 'button' : undefined}
        tabIndex={hasSteps ? 0 : undefined}
        aria-expanded={hasSteps ? expanded : undefined}
        onClick={hasSteps ? () => setExpanded(x => !x) : undefined}
        onKeyDown={hasSteps ? handleKeyDown : undefined}
        className="flex items-center gap-2.5 px-3 py-2.5"
        style={{
          cursor: hasSteps ? 'pointer' : 'default',
          userSelect: 'none',
        }}
      >
        <span
          aria-hidden="true"
          style={{
            fontSize: 14,
            color: getStatusColor(event.status),
            flexShrink: 0,
          }}
        >
          {getStatusIcon(event.status)}
        </span>

        <div style={FLEX_MIN_WIDTH_STYLE}>
          <div className="mb-0.5" style={EVENT_NAME_STYLE}>
            {event.name}
          </div>
          {event.step && (
            <div style={EVENT_STEP_LABEL_STYLE}>
              {event.step}
            </div>
          )}
          {event.failureReason && (
            <div className="mt-0.5" style={FAILURE_REASON_STYLE}>
              {event.failureReason}
            </div>
          )}
        </div>

        <div style={EVENT_ELAPSED_STYLE}>
          {formatElapsedSeconds(event.durationSeconds)}
        </div>

        {hasSteps && (
          <span
            aria-hidden="true"
            style={{
              fontSize: 10,
              color: 'var(--s-text-dim)',
              flexShrink: 0,
              transition: 'transform 0.15s',
              transform: expanded ? 'rotate(180deg)' : 'rotate(0deg)',
            }}
          >
            ▾
          </span>
        )}
      </div>

      {/* Expanded steps */}
      {expanded && hasSteps && (
        <div className="flex flex-col gap-2 px-3 pb-3 pl-6 pt-2.5" style={{
          borderTop: '1px solid var(--s-border)',
        }}>
          <div className="mb-1" style={STEPS_HEADER_STYLE}>
            {t('stellar.batch.resolutionSteps')}
          </div>
          {event.steps.map((step, i) => (
            <div key={i} className="flex items-start gap-2">
              <span className="mt-px" style={{
                fontSize: 12,
                flexShrink: 0,
                color: step.status === 'completed' ? 'var(--s-success)'
                  : step.status === 'failed' ? 'var(--s-critical)'
                  : step.status === 'in_progress' ? 'var(--s-info)'
                  : 'var(--s-text-dim)',
              }}>
                {step.status === 'completed' ? '✓'
                  : step.status === 'failed' ? '✗'
                  : step.status === 'in_progress' ? '⊙'
                  : '○'}
              </span>
              <div style={FLEX_MIN_WIDTH_STYLE}>
                <div style={{
                  fontSize: 11,
                  color: step.status === 'pending' ? 'var(--s-text-dim)' : 'var(--s-text)',
                  fontWeight: step.status === 'in_progress' ? 600 : 400,
                }}>
                  {step.name}
                </div>
                {step.output && (
                  <div className="mt-0.5" style={STEP_OUTPUT_STYLE}>
                    {step.output}
                  </div>
                )}
                {step.error && (
                  <div className="mt-0.5" style={STEP_ERROR_STYLE}>
                    {step.error}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
