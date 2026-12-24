import { useState } from 'react'
import { ChevronDown, ChevronRight, CheckCircle2, XCircle, AlertTriangle, MinusCircle, Shield } from 'lucide-react'
import type { Framework, ControlResult, ComplianceCheck } from '../../hooks/useComplianceFrameworks'

/** Presentational sub-components of the ComplianceFrameworks page
 *  (status/severity badges, the score ring, the check row, the control
 *  accordion, and the framework picker card), split out of
 *  ComplianceFrameworks.tsx along its natural seams the same way
 *  SBOMDashboard.styles.tsx and SLSADashboard.styles.tsx hold their
 *  page's presentational parts (#26439). */

/* ────────── status badge helpers ────────── */

const STATUS_CONFIG: Record<string, { icon: typeof CheckCircle2; color: string; label: string }> = {
  pass:    { icon: CheckCircle2,  color: 'text-emerald-400', label: 'Pass' },
  fail:    { icon: XCircle,       color: 'text-red-400',     label: 'Fail' },
  partial: { icon: AlertTriangle, color: 'text-yellow-400',  label: 'Partial' },
  error:   { icon: MinusCircle,   color: 'text-orange-400',  label: 'Error' },
  skipped: { icon: MinusCircle,   color: 'text-muted-foreground', label: 'Skipped' },
}

export function StatusBadge({ status }: { status: string }) {
  const cfg = STATUS_CONFIG[status] ?? STATUS_CONFIG.skipped
  const Icon = cfg.icon
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium ${cfg.color}`}>
      <Icon className="w-3.5 h-3.5" />
      {cfg.label}
    </span>
  )
}

export function SeverityBadge({ severity }: { severity: string }) {
  const colors: Record<string, string> = {
    critical: 'bg-red-500/20 text-red-400 border-red-500/30',
    high:     'bg-orange-500/20 text-orange-400 border-orange-500/30',
    medium:   'bg-yellow-500/20 text-yellow-400 border-yellow-500/30',
    low:      'bg-secondary text-muted-foreground border-border',
  }
  return (
    <span className={`px-1.5 py-0.5 text-xs font-medium rounded border ${colors[severity] ?? colors.low}`}>
      {severity.toUpperCase()}
    </span>
  )
}

/* ────────── score ring ────────── */

export function ScoreRing({ score }: { score: number }) {
  const r = 36
  const c = 2 * Math.PI * r
  const pct = Math.min(Math.max(score, 0), 100)
  const offset = c - (pct / 100) * c
  const ringColor = pct >= 80 ? 'text-emerald-400' : pct >= 50 ? 'text-yellow-400' : 'text-red-400'

  return (
    <div className="relative inline-flex items-center justify-center w-28 h-28">
      <svg className="transform -rotate-90" width={80} height={80}>
        <circle cx={40} cy={40} r={r} className="stroke-secondary" strokeWidth={6} fill="none" />
        <circle
          cx={40} cy={40} r={r}
          stroke="currentColor"
          strokeWidth={6}
          fill="none"
          strokeDasharray={c}
          strokeDashoffset={offset}
          strokeLinecap="round"
          className={`transition-all duration-700 ${ringColor}`}
        />
      </svg>
      <span className="absolute text-lg font-bold text-foreground">{pct.toFixed(0)}%</span>
    </div>
  )
}

/* ────────── check row ────────── */

export function CheckRow({ check }: { check: ComplianceCheck }) {
  return (
    <div className="flex items-start gap-3 py-2 px-3 rounded-md bg-secondary/50 hover:bg-secondary transition-colors">
      <StatusBadge status={check.status} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-foreground truncate">{check.name}</span>
          <SeverityBadge severity={check.severity} />
        </div>
        {check.message && <p className="text-xs text-muted-foreground mt-0.5">{check.message}</p>}
        {check.status !== 'pass' && check.remediation && (
          <p className="text-xs text-blue-400 mt-0.5">💡 {check.remediation}</p>
        )}
      </div>
    </div>
  )
}

/* ────────── control accordion ────────── */

export function ControlAccordion({ control }: { control: ControlResult }) {
  const [open, setOpen] = useState(control.status !== 'pass')
  const Icon = open ? ChevronDown : ChevronRight

  return (
    <div className="border border-border rounded-lg overflow-hidden">
      <button
        className="w-full flex items-center gap-3 px-4 py-3 bg-card hover:bg-secondary/50 transition-colors text-left"
        onClick={() => setOpen(v => !v)}
        type="button"
      >
        <Icon className="w-4 h-4 text-muted-foreground shrink-0" />
        <StatusBadge status={control.status} />
        <span className="text-sm font-medium text-foreground flex-1 truncate">{control.id}: {control.name}</span>
        <span className="text-xs text-muted-foreground">{control.checks.length} checks</span>
      </button>
      {open && (
        <div className="px-4 py-2 space-y-1.5 bg-secondary/30">
          {control.checks.map(ch => <CheckRow key={ch.id} check={ch} />)}
        </div>
      )}
    </div>
  )
}

/* ────────── framework card ────────── */

export function FrameworkCard({ fw, selected, onSelect, isFirst = false }: { fw: Framework; selected: boolean; onSelect: () => void; isFirst?: boolean }) {
  return (
    <button
      className={`text-left p-4 rounded-lg border transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/70 ${
        selected
          ? 'border-blue-500/60 bg-blue-500/10 shadow-lg shadow-blue-500/5'
          : 'border-border bg-card hover:border-blue-500/30'
      }`}
      onClick={onSelect}
      type="button"
      aria-pressed={selected}
      tabIndex={selected || isFirst ? 0 : -1}
    >
      <div className="flex items-center gap-2 mb-1">
        <Shield className="w-4 h-4 text-blue-400" />
        <span className="text-sm font-semibold text-foreground">{fw.name}</span>
      </div>
      <p className="text-xs text-muted-foreground line-clamp-2 mb-2">{fw.description}</p>
      <div className="flex gap-3 text-xs text-muted-foreground">
        <span>{fw.controls} controls</span>
        <span>{fw.checks} checks</span>
        <span className="capitalize">{fw.category}</span>
      </div>
    </button>
  )
}
