import type { ComponentType, ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import AirGapDashboard from './AirGapDashboard'
import BAADashboard from './BAADashboard'
import ChangeControlAudit from './ChangeControlAudit'
import ComplianceFrameworks from './ComplianceFrameworks'
import ComplianceReports from './ComplianceReports'
import DataResidency from './DataResidency'
import FedRAMPDashboard from './FedRAMPDashboard'
import GxPDashboard from './GxPDashboard'
import HIPAADashboard from './HIPAADashboard'
import IncidentResponseDashboard from './IncidentResponseDashboard'
import LicenseComplianceDashboard from './LicenseComplianceDashboard'
import NISTDashboard from './NISTDashboard'
import OIDCDashboard from './OIDCDashboard'
import RBACAuditDashboard from './RBACAuditDashboard'
import RiskAppetiteDashboard from './RiskAppetiteDashboard'
import RiskMatrixDashboard from './RiskMatrixDashboard'
import RiskRegisterDashboard from './RiskRegisterDashboard'
import SBOMDashboard from './SBOMDashboard'
import SegregationOfDuties from './SegregationOfDuties'
import SessionDashboard from './SessionDashboard'
import SIEMDashboard from './SIEMDashboard'
import SigningStatusDashboard from './SigningStatusDashboard'
import SigstoreDashboard from './SigstoreDashboard'
import SLSADashboard from './SLSADashboard'
import STIGDashboard from './STIGDashboard'
import ThreatIntelDashboard from './ThreatIntelDashboard'

const request = vi.hoisted(() => vi.fn())
vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  authFetch: request,
  api: { get: request },
}))
vi.mock('../../lib/unified/dashboard/UnifiedDashboard', () => ({ UnifiedDashboard: () => null }))
vi.mock('../ui/RotatingTip', () => ({ RotatingTip: () => null }))
// Loads its tooltip lazily, which times out under fake timers
vi.mock('../shared/TechnicalAcronym', () => ({
  TechnicalAcronym: ({ children }: { children?: ReactNode }) => children,
  wrapAbbreviations: (text: string) => text,
}))

const AUTO_REFRESH_MS = 30_000
const LONGEST_INTERVAL_MS = 300_000
const INITIAL_LOAD_MS = 2_000

const offByDefault: Record<string, ComponentType> = {
  AirGapDashboard, BAADashboard, ChangeControlAudit, ComplianceFrameworks, ComplianceReports,
  DataResidency, FedRAMPDashboard, GxPDashboard, HIPAADashboard, IncidentResponseDashboard,
  NISTDashboard, OIDCDashboard, RBACAuditDashboard, RiskAppetiteDashboard, RiskMatrixDashboard,
  RiskRegisterDashboard, SBOMDashboard, SegregationOfDuties, SessionDashboard, SIEMDashboard,
  SigstoreDashboard, SLSADashboard, STIGDashboard, ThreatIntelDashboard,
}
const onByDefault: Record<string, ComponentType> = { LicenseComplianceDashboard, SigningStatusDashboard }

const emptyResponse = (url: string) => {
  if (url.includes('oidc/summary')) return { total_providers: 0, active_sessions: 0 }
  return /summary|score|posture|metrics/.test(url) ? null : []
}
const settle = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

describe('compliance dashboards auto-refresh', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    request.mockReset()
    request.mockImplementation(async (url: string) => {
      const data = emptyResponse(url)
      const response = new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })
      return Object.assign(response, { data })
    })
  })
  afterEach(() => { vi.useRealTimers() })

  it.each(Object.entries(offByDefault))('%s reloads its data only while the switch is on', async (_name, Dashboard) => {
    render(<MemoryRouter><Dashboard /></MemoryRouter>)
    await settle(INITIAL_LOAD_MS)
    const initialRequests = request.mock.calls.length
    expect(initialRequests).toBeGreaterThan(0)

    await settle(AUTO_REFRESH_MS)
    expect(request).toHaveBeenCalledTimes(initialRequests)

    fireEvent.click(screen.getByRole('checkbox', { name: /auto/i }))
    await settle(AUTO_REFRESH_MS)
    const afterRefresh = request.mock.calls.length
    expect(afterRefresh).toBeGreaterThan(initialRequests)

    fireEvent.click(screen.getByRole('checkbox', { name: /auto/i }))
    await settle(AUTO_REFRESH_MS)
    expect(request).toHaveBeenCalledTimes(afterRefresh)
  })

  it.each(Object.entries(onByDefault))('%s stops reloading when the switch is turned off', async (_name, Dashboard) => {
    render(<MemoryRouter><Dashboard /></MemoryRouter>)
    await settle(INITIAL_LOAD_MS)
    const initialRequests = request.mock.calls.length
    await settle(LONGEST_INTERVAL_MS)
    const afterRefresh = request.mock.calls.length
    expect(afterRefresh).toBeGreaterThan(initialRequests)

    fireEvent.click(screen.getByRole('checkbox', { name: /auto/i }))
    await settle(LONGEST_INTERVAL_MS)
    expect(request).toHaveBeenCalledTimes(afterRefresh)
  })

  it('keeps the page on screen during a refresh', async () => {
    render(<MemoryRouter><RiskRegisterDashboard /></MemoryRouter>)
    expect(screen.getByText('Loading risk register…')).toBeInTheDocument()
    await settle(INITIAL_LOAD_MS)
    fireEvent.click(screen.getByRole('checkbox', { name: /auto/i }))

    request.mockImplementation(() => new Promise(() => {}))
    await settle(AUTO_REFRESH_MS)

    expect(screen.queryByText('Loading risk register…')).not.toBeInTheDocument()
    expect(screen.getByText('Risk Register')).toBeInTheDocument()
  })
})
