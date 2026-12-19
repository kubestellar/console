import type { ComponentProps } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { GPUReservation } from '../../../hooks/useGPUReservations'
import { GPUReservationsModals } from '../GPUReservations.parts'

vi.mock('../../dashboard/AddCardModal', () => ({ AddCardModal: () => null }))
vi.mock('../../../hooks/useMCP', () => ({
  useNamespaces: () => ({ namespaces: ['ml'], isLoading: false, error: null, refetch: vi.fn() }),
  createOrUpdateResourceQuota: vi.fn(),
  deleteResourceQuota: vi.fn(),
  COMMON_RESOURCE_TYPES: [],
}))

const reservation = {
  id: 'r1', title: 'Training job', description: 'Nightly run', cluster: 'c1', namespace: 'ml', gpu_count: 4, gpu_type: 'A100',
  start_date: '2026-03-10T00:00:00Z', duration_hours: 48, notes: 'keep', status: 'active',
} as GPUReservation

const closed: ComponentProps<typeof GPUReservationsModals> = {
  t: key => key, showAddCardModal: false, closeAddCardModal: vi.fn(), handleAddDashboardCards: vi.fn(), dashboardCardTypes: [],
  showReservationForm: false, closeReservationForm: vi.fn(), editingReservation: null,
  gpuClusters: [{ name: 'c1', totalGPUs: 8, allocatedGPUs: 0, availableGPUs: 8, gpuTypes: ['A100'] }], rawNodes: [], user: null, prefillDate: null,
  gpuLiveMode: false, knownNamespacesByCluster: {}, apiCreateReservation: vi.fn(), apiUpdateReservation: vi.fn(), showToast: vi.fn(),
  deleteConfirmId: null, setDeleteConfirmId: vi.fn(), deleteConfirmReservation: null, handleDeleteReservation: vi.fn(), isDeleting: false,
}

// The page renders the modals closed first, and opens the form later
describe('initial values of the reservation form', () => {
  it('shows the values of the reservation that is edited', () => {
    const { rerender } = render(<GPUReservationsModals {...closed} />)
    rerender(<GPUReservationsModals {...closed} showReservationForm editingReservation={reservation} />)
    for (const value of ['Training job', 'Nightly run', '4', '2026-03-10', '48', 'keep']) {
      expect(screen.getByDisplayValue(value)).toBeInTheDocument()
    }
  })

  it('starts on the day chosen in the calendar', () => {
    const { rerender } = render(<GPUReservationsModals {...closed} />)
    rerender(<GPUReservationsModals {...closed} showReservationForm prefillDate="2026-03-24" />)
    expect(screen.getByDisplayValue('2026-03-24')).toBeInTheDocument()
  })

  it('is empty again for a new reservation after editing one', () => {
    const { rerender } = render(<GPUReservationsModals {...closed} showReservationForm editingReservation={reservation} />)
    rerender(<GPUReservationsModals {...closed} />)
    rerender(<GPUReservationsModals {...closed} showReservationForm />)
    expect(screen.queryByDisplayValue('Training job')).not.toBeInTheDocument()
  })
})
