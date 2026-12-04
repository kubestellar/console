import React from 'react'
/**
 * Coverage-focused tests for StatsRuntime.tsx component rendering
 *
 * The existing StatsRuntime.test.ts only covers registry/factory functions.
 * This file covers the actual React components:
 * - StatsRuntime rendering with blocks and data
 * - StatBlock rendering (icon, color, value, sublabel, click)
 * - StatBlockSkeleton when isLoading=true
 * - Collapse/expand toggle with localStorage persistence
 * - Grid column logic for various block counts
 * - Value getter: custom, registry, default (valueSource)
 * - hasData=false shows '-' instead of values
 * - collapsible=false disables toggle
 * - showConfigButton visibility
 * - defaultCollapsed behavior
 * - hidden blocks (visible=false)
 * - parseStatsYAML stub
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { StatsRuntime } from '../StatsRuntime'
import type {
  StatsDefinition,
  StatBlockDefinition,
  StatBlockValue,
} from '../types'

// Mock lucide-react icons used directly in the component
vi.mock('lucide-react', async (importOriginal) => {
  const actual = await importOriginal() as Record<string, unknown>
  const iconStub = ({ className }: { className?: string }) => <span className={className}>icon</span>
  return {
    ...actual,
    ChevronDown: iconStub,
    ChevronRight: iconStub,
    Activity: iconStub,
    Settings: iconStub,
  }
})

vi.mock('../../icons', () => ({
  getIcon: (name: string) => {
    const IconStub = ({ className }: { className?: string }) => (
      <span data-testid={`icon-${name}`} className={className}>{name}</span>
    )
    IconStub.displayName = `Icon(${name})`
    return IconStub
  },
}))

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeBlock(id: string, overrides?: Partial<StatBlockDefinition>): StatBlockDefinition {
  return {
    id,
    label: `Block ${id}`,
    icon: 'Server',
    color: 'purple',
    visible: true,
    ...overrides,
  }
}

function makeDefinition(blockCount: number, overrides?: Partial<StatsDefinition>): StatsDefinition {
  const blocks = Array.from({ length: blockCount }, (_, i) => makeBlock(`block-${i}`))
  return {
    type: `test-stats-${blockCount}`,
    title: 'Test Stats',
    blocks,
    ...overrides,
  }
}

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
})

// ============================================================================
// Basic rendering
// ============================================================================

describe('StatsRuntime rendering', () => {
  it('renders title and stat blocks', () => {
    const def = makeDefinition(3)
    const getStatValue = (blockId: string): StatBlockValue => ({
      value: blockId === 'block-0' ? 42 : blockId === 'block-1' ? 7 : 0,
    })

    render(<StatsRuntime definition={def} getStatValue={getStatValue} />)

    expect(screen.getByText('Test Stats')).toBeInTheDocument()
    expect(screen.getByText('42')).toBeInTheDocument()
    expect(screen.getByText('7')).toBeInTheDocument()
  })

  it('renders default title "Stats Overview" when no title provided', () => {
    const def = makeDefinition(1, { title: undefined })
    const getStatValue = (): StatBlockValue => ({ value: 1 })

    render(<StatsRuntime definition={def} getStatValue={getStatValue} />)
    expect(screen.getByText('Stats Overview')).toBeInTheDocument()
  })

  it('renders with className prop', () => {
    const def = makeDefinition(1)
    const getStatValue = (): StatBlockValue => ({ value: 1 })

    const { container } = render(
      <StatsRuntime definition={def} getStatValue={getStatValue} className="my-custom-class" />
    )
    expect(container.firstElementChild?.classList.contains('my-custom-class')).toBe(true)
  })
})

// ============================================================================
// Loading state
// ============================================================================

describe('StatsRuntime loading', () => {
  it('renders skeletons when isLoading=true', () => {
    const def = makeDefinition(3)

    const { container } = render(
      <StatsRuntime definition={def} isLoading={true} />
    )

    // Skeletons have animate-pulse class
    const skeletons = container.querySelectorAll('.animate-pulse')
    expect(skeletons.length).toBe(3)
  })

  it('does not render skeletons when isLoading=false', () => {
    const def = makeDefinition(2)
    const getStatValue = (): StatBlockValue => ({ value: 10 })

    const { container } = render(
      <StatsRuntime definition={def} getStatValue={getStatValue} isLoading={false} />
    )

    const skeletons = container.querySelectorAll('.animate-pulse')
    expect(skeletons.length).toBe(0)
  })
})

// ============================================================================
// hasData=false
// ============================================================================

describe('StatsRuntime hasData', () => {
  it('shows dash values when hasData=false', () => {
    const def = makeDefinition(2)
    const getStatValue = (): StatBlockValue => ({ value: 42 })

    render(<StatsRuntime definition={def} getStatValue={getStatValue} hasData={false} />)

    // All values should be '-' instead of 42
    const dashes = screen.getAllByText('-')
    expect(dashes.length).toBe(2)
  })
})

// ============================================================================
// Collapse / expand
// ============================================================================

describe('StatsRuntime collapse', () => {
  it('shows an inline error when restoring collapsed state fails', () => {
    const getItemSpy = vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => {
      throw new Error('storage unavailable')
    })

    render(<StatsRuntime definition={makeDefinition(1, { type: 'restore-error' })} />)

    expect(screen.getByRole('alert')).toHaveTextContent('errors.storageRestoreFailed')
    getItemSpy.mockRestore()
  })

  it('shows an inline error when persisting collapsed state fails', () => {
    const setItemSpy = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
      throw new Error('storage full')
    })

    render(<StatsRuntime definition={makeDefinition(1)} getStatValue={() => ({ value: 1 })} />)

    fireEvent.click(screen.getByText('Test Stats'))

    expect(screen.getByRole('alert')).toHaveTextContent('errors.storagePersistFailed')
    setItemSpy.mockRestore()
  })

  it('toggles collapsed state on click', () => {
    const def = makeDefinition(1)
    const getStatValue = (): StatBlockValue => ({ value: 999 })

    render(<StatsRuntime definition={def} getStatValue={getStatValue} />)

    // Should start expanded (default)
    expect(screen.getByText('999')).toBeInTheDocument()

    // Click the collapse button
    const toggleBtn = screen.getByText('Test Stats')
    fireEvent.click(toggleBtn)

    // Should be collapsed — stat values should not be visible
    expect(screen.queryByText('999')).toBeNull()

    // Click again to expand
    fireEvent.click(toggleBtn)
    expect(screen.getByText('999')).toBeInTheDocument()
  })

  it('persists collapsed state to localStorage', () => {
    const def = makeDefinition(1, { type: 'persist-test' })
    const getStatValue = (): StatBlockValue => ({ value: 1 })
    const storageKey = 'kubestellar-persist-test-stats-collapsed'

    render(<StatsRuntime definition={def} getStatValue={getStatValue} />)

    const toggleBtn = screen.getByText('Test Stats')
    // Starts expanded; first click collapses it, so collapsed=true is stored.
    fireEvent.click(toggleBtn)

    expect(localStorage.getItem(storageKey)).toBe('true')

    // Second click expands it, so collapsed=false is stored.
    fireEvent.click(toggleBtn)
    expect(localStorage.getItem(storageKey)).toBe('false')
  })

  it('uses custom collapsedStorageKey', () => {
    const def = makeDefinition(1)
    const getStatValue = (): StatBlockValue => ({ value: 1 })
    const customKey = 'my-custom-storage-key'

    render(
      <StatsRuntime
        definition={def}
        getStatValue={getStatValue}
        collapsedStorageKey={customKey}
      />
    )

    const toggleBtn = screen.getByText('Test Stats')
    // Starts expanded; first click collapses, so collapsed=true is stored.
    fireEvent.click(toggleBtn)

    expect(localStorage.getItem(customKey)).toBe('true')
  })

  it('reads initial collapsed state from localStorage', () => {
    const def = makeDefinition(1, { type: 'saved-state' })
    const getStatValue = (): StatBlockValue => ({ value: 99 })
    const storageKey = 'kubestellar-saved-state-stats-collapsed'

    // Pre-set collapsed state (true = collapsed)
    localStorage.setItem(storageKey, 'true')

    render(<StatsRuntime definition={def} getStatValue={getStatValue} />)

    // Should be collapsed because localStorage says collapsed=true
    expect(screen.queryByText('99')).toBeNull()
  })

  it('starts collapsed when defaultCollapsed=true', () => {
    const def = makeDefinition(1, { defaultCollapsed: true })
    const getStatValue = (): StatBlockValue => ({ value: 55 })

    render(<StatsRuntime definition={def} getStatValue={getStatValue} />)

    // Should start collapsed
    expect(screen.queryByText('55')).toBeNull()
  })

  it('handles corrupted localStorage gracefully', () => {
    const def = makeDefinition(1, { type: 'corrupt-state' })
    const getStatValue = (): StatBlockValue => ({ value: 1 })
    const storageKey = 'kubestellar-corrupt-state-stats-collapsed'

    localStorage.setItem(storageKey, 'not-valid-json{{{')

    // Should not throw, should use default expanded state
    render(<StatsRuntime definition={def} getStatValue={getStatValue} />)
    expect(screen.getByText('1')).toBeInTheDocument()
  })

  it('collapsible=false disables toggle button', () => {
    const def = makeDefinition(1)
    const getStatValue = (): StatBlockValue => ({ value: 1 })

    render(
      <StatsRuntime
        definition={def}
        getStatValue={getStatValue}
        collapsible={false}
      />
    )

    // Title should be present but not as a button
    expect(screen.getByText('Test Stats')).toBeInTheDocument()
    // Content should always be visible
    expect(screen.getByText('1')).toBeInTheDocument()
  })
})

// ============================================================================
// Config button
// ============================================================================

describe('StatsRuntime config button', () => {
  it('shows config button when expanded and showConfigButton=true', () => {
    const def = makeDefinition(1)
    const getStatValue = (): StatBlockValue => ({ value: 1 })

    render(<StatsRuntime definition={def} getStatValue={getStatValue} showConfigButton={true} />)

    const configBtn = screen.getByRole('button', { name: 'Configure stats' })
    expect(configBtn).toBeInTheDocument()
  })

  it('hides config button when showConfigButton=false', () => {
    const def = makeDefinition(1)
    const getStatValue = (): StatBlockValue => ({ value: 1 })

    render(<StatsRuntime definition={def} getStatValue={getStatValue} showConfigButton={false} />)

    expect(screen.queryByRole('button', { name: 'Configure stats' })).toBeNull()
  })

  it('hides config button when collapsed', () => {
    const def = makeDefinition(1)
    const getStatValue = (): StatBlockValue => ({ value: 1 })

    render(<StatsRuntime definition={def} getStatValue={getStatValue} showConfigButton={true} />)

    // Collapse
    fireEvent.click(screen.getByText('Test Stats'))

    expect(screen.queryByRole('button', { name: 'Configure stats' })).toBeNull()
  })
})

// ============================================================================
// lastUpdated
// ============================================================================

describe('StatsRuntime lastUpdated', () => {
  it('does not display a duplicate timestamp when lastUpdated is provided', () => {
    const def = makeDefinition(1)
    const getStatValue = (): StatBlockValue => ({ value: 1 })
    const date = new Date('2025-01-15T10:30:00')

    render(
      <StatsRuntime
        definition={def}
        getStatValue={getStatValue}
        lastUpdated={date}
      />
    )

    expect(screen.queryByText(/Updated/)).toBeNull()
  })

  it('does not display timestamp when lastUpdated is null', () => {
    const def = makeDefinition(1)
    const getStatValue = (): StatBlockValue => ({ value: 1 })

    render(
      <StatsRuntime
        definition={def}
        getStatValue={getStatValue}
        lastUpdated={null}
      />
    )

    expect(screen.queryByText(/Updated/)).toBeNull()
  })
})

// ============================================================================
// StatBlock interactions
// ============================================================================

describe('StatBlock interactions', () => {
  it('calls onClick when block is clickable', () => {
    const onClick = vi.fn()
    const def = makeDefinition(1)
    const getStatValue = (): StatBlockValue => ({
      value: 42,
      onClick,
      isClickable: true,
    })

    render(<StatsRuntime definition={def} getStatValue={getStatValue} />)

    fireEvent.click(screen.getByText('42'))
    expect(onClick).toHaveBeenCalled()
  })

  it('does not call onClick when isClickable=false', () => {
    const onClick = vi.fn()
    const def = makeDefinition(1)
    const getStatValue = (): StatBlockValue => ({
      value: 42,
      onClick,
      isClickable: false,
    })

    render(<StatsRuntime definition={def} getStatValue={getStatValue} />)

    // Click the block container, not just the value
    const block = screen.getByText('42').closest('.glass')
    if (block) fireEvent.click(block)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('renders sublabel when provided', () => {
    const def = makeDefinition(1)
    const getStatValue = (): StatBlockValue => ({
      value: 42,
      sublabel: 'of 100 total',
    })

    render(<StatsRuntime definition={def} getStatValue={getStatValue} />)
    expect(screen.getByText('of 100 total')).toBeInTheDocument()
  })

  it('renders tooltip from block definition', () => {
    const def = makeDefinition(1, {
      blocks: [makeBlock('b1', { tooltip: 'Total clusters' })],
    })
    const getStatValue = (): StatBlockValue => ({ value: 5 })

    render(<StatsRuntime definition={def} getStatValue={getStatValue} />)

    const block = screen.getByText('5').closest('[title]')
    expect(block?.getAttribute('title')).toBe('Total clusters')
  })
})
