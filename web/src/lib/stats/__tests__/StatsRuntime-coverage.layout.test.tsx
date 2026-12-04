/**
 * Coverage-focused tests for StatsRuntime.tsx — layout and value-source
 * behavior: hidden blocks, grid columns, default valueSource getter,
 * registry value getter, parseStatsYAML stub, and defaultExpanded.
 * Split from StatsRuntime-coverage.test.tsx (oversized-file work).
 */
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import {
  StatsRuntime,
  registerStatValueGetter,
  parseStatsYAML,
} from '../StatsRuntime'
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
  }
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

// ============================================================================
// Hidden blocks (visible=false)
// ============================================================================

describe('StatsRuntime hidden blocks', () => {
  it('does not render blocks with visible=false', () => {
    const def: StatsDefinition = {
      type: 'hidden-test',
      blocks: [
        makeBlock('visible-1'),
        makeBlock('hidden-1', { visible: false }),
        makeBlock('visible-2'),
      ],
    }
    const getStatValue = (id: string): StatBlockValue => ({ value: id })

    render(<StatsRuntime definition={def} getStatValue={getStatValue} />)

    expect(screen.getByText('Block visible-1')).toBeInTheDocument()
    expect(screen.getByText('Block visible-2')).toBeInTheDocument()
    expect(screen.queryByText('Block hidden-1')).toBeNull()
  })
})

// ============================================================================
// Grid columns
// ============================================================================

describe('StatsRuntime grid columns', () => {
  it('uses grid.columns when specified in definition', () => {
    const def = makeDefinition(3, { grid: { columns: 3 } })
    const getStatValue = (): StatBlockValue => ({ value: 1 })

    const { container } = render(
      <StatsRuntime definition={def} getStatValue={getStatValue} />
    )

    const grid = container.querySelector('.grid')
    expect(grid?.className).toContain('md:grid-cols-3')
  })

  it('uses 4 columns for <= 4 blocks', () => {
    const def = makeDefinition(4)
    const getStatValue = (): StatBlockValue => ({ value: 1 })

    const { container } = render(
      <StatsRuntime definition={def} getStatValue={getStatValue} />
    )

    const grid = container.querySelector('.grid')
    expect(grid?.className).toContain('md:grid-cols-4')
  })

  it('uses 5 columns for 5 blocks', () => {
    const def = makeDefinition(5)
    const getStatValue = (): StatBlockValue => ({ value: 1 })

    const { container } = render(
      <StatsRuntime definition={def} getStatValue={getStatValue} />
    )

    const grid = container.querySelector('.grid')
    expect(grid?.className).toContain('md:grid-cols-5')
  })

  it('uses 6 columns for 6 blocks', () => {
    const def = makeDefinition(6)
    const getStatValue = (): StatBlockValue => ({ value: 1 })

    const { container } = render(
      <StatsRuntime definition={def} getStatValue={getStatValue} />
    )

    const grid = container.querySelector('.grid')
    expect(grid?.className).toContain('lg:grid-cols-6')
  })

  it('uses 8 columns for 7-8 blocks', () => {
    const def = makeDefinition(8)
    const getStatValue = (): StatBlockValue => ({ value: 1 })

    const { container } = render(
      <StatsRuntime definition={def} getStatValue={getStatValue} />
    )

    const grid = container.querySelector('.grid')
    expect(grid?.className).toContain('lg:grid-cols-8')
  })

  it('uses 10 columns for > 8 blocks', () => {
    const def = makeDefinition(10)
    const getStatValue = (): StatBlockValue => ({ value: 1 })

    const { container } = render(
      <StatsRuntime definition={def} getStatValue={getStatValue} />
    )

    const grid = container.querySelector('.grid')
    expect(grid?.className).toContain('lg:grid-cols-10')
  })
})

// ============================================================================
// Default value getter (valueSource)
// ============================================================================

describe('StatsRuntime default valueSource getter', () => {
  it('extracts value from data using field', () => {
    const def: StatsDefinition = {
      type: 'value-source-test',
      blocks: [
        makeBlock('clusters', {
          valueSource: { field: 'clusterCount' },
        }),
      ],
    }

    render(
      <StatsRuntime
        definition={def}
        data={{ clusterCount: 42 }}
      />
    )

    expect(screen.getByText('42')).toBeInTheDocument()
  })

  it('applies format to numeric values', () => {
    const def: StatsDefinition = {
      type: 'format-test',
      blocks: [
        makeBlock('memory', {
          valueSource: { field: 'memoryUsage', format: 'percent' },
        }),
      ],
    }

    render(
      <StatsRuntime
        definition={def}
        data={{ memoryUsage: 75 }}
      />
    )

    expect(screen.getByText('75%')).toBeInTheDocument()
  })

  it('applies prefix and suffix', () => {
    const def: StatsDefinition = {
      type: 'prefix-suffix-test',
      blocks: [
        makeBlock('cost', {
          valueSource: { field: 'cost', prefix: '$', suffix: '/mo' },
        }),
      ],
    }

    render(
      <StatsRuntime
        definition={def}
        data={{ cost: 150 }}
      />
    )

    expect(screen.getByText('$150/mo')).toBeInTheDocument()
  })

  it('shows sublabel from sublabelField', () => {
    const def: StatsDefinition = {
      type: 'sublabel-test',
      blocks: [
        makeBlock('pods', {
          valueSource: { field: 'podCount', sublabelField: 'podStatus' },
        }),
      ],
    }

    render(
      <StatsRuntime
        definition={def}
        data={{ podCount: 10, podStatus: '8 running' }}
      />
    )

    expect(screen.getByText('10')).toBeInTheDocument()
    expect(screen.getByText('8 running')).toBeInTheDocument()
  })

  it('returns dash when block has no valueSource', () => {
    const def: StatsDefinition = {
      type: 'no-source-test',
      blocks: [makeBlock('empty')],
    }

    render(<StatsRuntime definition={def} data={{}} />)

    expect(screen.getByText('-')).toBeInTheDocument()
  })

  it('returns dash when data is undefined', () => {
    const def: StatsDefinition = {
      type: 'no-data-test',
      blocks: [
        makeBlock('item', { valueSource: { field: 'count' } }),
      ],
    }

    render(<StatsRuntime definition={def} />)

    expect(screen.getByText('-')).toBeInTheDocument()
  })

  it('converts non-numeric values to string', () => {
    const def: StatsDefinition = {
      type: 'string-val-test',
      blocks: [
        makeBlock('status', {
          valueSource: { field: 'status' },
        }),
      ],
    }

    render(
      <StatsRuntime
        definition={def}
        data={{ status: 'Healthy' }}
      />
    )

    expect(screen.getByText('Healthy')).toBeInTheDocument()
  })

  it('shows dash for null/undefined field values', () => {
    const def: StatsDefinition = {
      type: 'null-field-test',
      blocks: [
        makeBlock('missing', {
          valueSource: { field: 'nonexistent' },
        }),
      ],
    }

    render(
      <StatsRuntime
        definition={def}
        data={{ other: 'value' }}
      />
    )

    // String(undefined ?? '-') = '-'
    expect(screen.getByText('-')).toBeInTheDocument()
  })
})

// ============================================================================
// Registry-based value getter
// ============================================================================

describe('StatsRuntime registry value getter', () => {
  it('uses registered value getter when no custom getter provided', () => {
    const REGISTRY_TYPE = 'registry-getter-test'

    registerStatValueGetter(REGISTRY_TYPE, (blockId) => ({
      value: blockId === 'block-0' ? 'From Registry' : '-',
    }))

    const def = makeDefinition(1, { type: REGISTRY_TYPE })

    render(<StatsRuntime definition={def} data={{}} />)

    expect(screen.getByText('From Registry')).toBeInTheDocument()
  })
})

// ============================================================================
// parseStatsYAML
// ============================================================================

describe('parseStatsYAML', () => {
  it('throws descriptive error', () => {
    expect(() => parseStatsYAML('type: foo')).toThrow('YAML parsing not yet implemented')
  })
})

// ============================================================================
// defaultExpanded prop
// ============================================================================

describe('StatsRuntime defaultExpanded', () => {
  it('starts collapsed when defaultExpanded=false', () => {
    const def = makeDefinition(1)
    const getStatValue = (): StatBlockValue => ({ value: 77 })

    render(
      <StatsRuntime
        definition={def}
        getStatValue={getStatValue}
        defaultExpanded={false}
      />
    )

    expect(screen.queryByText('77')).toBeNull()
  })
})
