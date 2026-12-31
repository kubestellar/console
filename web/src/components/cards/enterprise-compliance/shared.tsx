/**
 * Shared plumbing for Enterprise Compliance cards.
 *
 * Lightweight summary cards for the Console Studio that link to full dashboards.
 * Each card fetches summary data and renders a compact view.
 */
import { RefreshCcw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { StatusBadge } from '../../ui/StatusBadge'
import { SCORE_GOOD, SCORE_WARN, SCORE_BAD, RING_BG, SCORE_THRESHOLDS, DEFAULT_RING_SIZE } from '../EnterpriseComplianceCards.constants'

export function ScoreRing({ score, size = DEFAULT_RING_SIZE, isDemoData }: { score: number; size?: number; isDemoData?: boolean }) {
  const r = (size - 8) / 2
  const circ = 2 * Math.PI * r
  const offset = circ - (score / 100) * circ
  const color = score >= SCORE_THRESHOLDS.GOOD ? SCORE_GOOD : score >= SCORE_THRESHOLDS.WARN ? SCORE_WARN : SCORE_BAD
  return (
    <svg width={size} height={size} className="shrink-0" data-demo={isDemoData || undefined}>
      <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={RING_BG} strokeWidth={6} />
      <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={color} strokeWidth={6}
        strokeDasharray={circ} strokeDashoffset={offset} strokeLinecap="round"
        transform={`rotate(-90 ${size/2} ${size/2})`} data-testid="score-ring-progress" />
      <text x="50%" y="50%" textAnchor="middle" dy=".35em" fill="currentColor" fontSize={size/4} fontWeight="bold">
        {score}%
      </text>
    </svg>
  )
}

export function CardShell({ title, icon: Icon, children, onClick, isDemoData }: {
  title: React.ReactNode; icon: React.ComponentType<{ className?: string }>; children: React.ReactNode; onClick?: () => void; isDemoData?: boolean
}) {
  const { t } = useTranslation(['common', 'cards'])
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={typeof title === 'string' ? title : undefined}
      onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.currentTarget.click() } }}
      className={`h-full flex flex-col ${onClick ? 'cursor-pointer hover:bg-secondary transition-colors min-h-11 min-w-11' : ''}`}
      onClick={onClick}
      data-demo={isDemoData || undefined}
    >
      <div className="flex items-center gap-2 mb-3">
        <Icon className="w-4 h-4 text-blue-400 shrink-0" />
        <span className="text-sm font-medium text-foreground truncate">{title}</span>
        {isDemoData && <StatusBadge color="yellow" size="xs">{t('common:common.demo')}</StatusBadge>}
        <RefreshCcw className="w-3 h-3 animate-spin text-muted-foreground ml-auto" aria-hidden="true" />
      </div>
      <div className="flex-1 min-h-0">{children}</div>
    </div>
  )
}

export function MiniStat({ label, value, color = 'text-foreground', isDemoData }: { label: string; value: string | number; color?: string; isDemoData?: boolean }) {
  return (
    <div data-demo={isDemoData || undefined}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-lg font-bold ${color}`}>{value}</p>
    </div>
  )
}

/** Demo data for enterprise compliance cards */
export const ENTERPRISE_COMPLIANCE_DEMO_DATA = {
  hipaa: {
    overall_score: 87,
    safeguards_passed: 142,
    safeguards_failed: 21,
    phi_namespaces: 4,
    encrypted_flows: 96,
  },
  gxp: {
    chain_integrity: true,
    total_records: 1247,
    total_signatures: 892,
    pending_signatures: 3,
  },
  baa: {
    total_agreements: 28,
    active_agreements: 25,
    expiring_soon: 2,
    expired: 1,
  },
  nist: {
    overall_score: 82,
    controls_passed: 234,
    controls_failed: 41,
    controls_not_applicable: 15,
  },
  stig: {
    overall_score: 75,
    cat1_findings: 2,
    cat2_findings: 8,
    cat3_findings: 14,
  },
  airgap: {
    isolated_networks: 3,
    data_diode_status: 'operational',
    last_sync: '2h ago',
  },
  fedramp: {
    overall_score: 88,
    controls_baseline: 325,
    controls_implemented: 286,
    pois_submitted: 12,
  },
  siem: {
    events_per_sec: 12500,
    alerts_24h: 47,
    critical_alerts: 3,
    mean_time_to_detect: '4m',
  },
  incident_response: {
    open_incidents: 2,
    mttr_hours: 1.5,
    playbooks_active: 15,
    last_exercise: '3d ago',
  },
  threat_intel: {
    feeds_active: 8,
    iocs_matched_24h: 23,
    blocked_ips: 142,
    threat_score: 34,
  },
  oidc: {
    identity_providers: 3,
    federated_users: 247,
    mfa_enrollment: '94%',
    last_login: '5m ago',
  },
  rbac: {
    roles_defined: 42,
    bindings_active: 156,
    policy_violations: 0,
    last_audit: '1d ago',
  },
  session_mgmt: {
    active_sessions: 89,
    avg_duration_min: 45,
    idle_timeouts: 12,
    concurrent_limit: 200,
  },
  sbom: {
    components_tracked: 1247,
    vulnerabilities_found: 23,
    critical_vulns: 2,
    last_scan: '6h ago',
  },
  sigstore: {
    signed_artifacts: 892,
    verification_rate: '99.8%',
    keyless_signatures: 445,
    last_verification: '1h ago',
  },
  slsa: {
    level_3_builds: 67,
    provenance_verified: '98%',
    supply_chain_score: 85,
    last_attestation: '2h ago',
  },
  risk_matrix: {
    critical: 2,
    high: 8,
    medium: 24,
    low: 41,
  },
  risk_register: {
    total_risks: 75,
    mitigated: 52,
    accepted: 12,
    open: 11,
  },
  risk_appetite: {
    tolerance_threshold: 'Medium',
    current_exposure: 'Low',
    risk_capacity: '75%',
    last_review: '1w ago',
  },
} as const
