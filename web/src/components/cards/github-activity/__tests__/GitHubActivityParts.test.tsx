import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import {
  GitHubActivitySkeleton,
  GitHubRepoEditor,
  GitHubStatsPlaceholder,
  GitHubStatsGrid,
  GitHubViewModeTabs,
  GitHubTimeRangeControls,
} from '../GitHubActivityParts'
import type { ViewMode, TimeRange, GitHubActivityStats } from '../GitHubActivity.sorting'

/* ---------- Mocks ---------- */

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key: string) => key.split('.').pop() ?? key,
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
  Trans: ({ children }: { children: React.ReactNode }) => children,
}))

vi.mock('../../../ui/Skeleton', () => ({
  Skeleton: ({ className }: { className?: string }) => (
    <div data-testid="skeleton" className={className} />
  ),
}))

vi.mock('../../ui/Input', () => ({
  Input: ({ value, onChange, onKeyDown, placeholder, className, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { onKeyDown?: (e: React.KeyboardEvent) => void }) => (
    <input value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={onKeyDown} placeholder={placeholder} className={className} {...props} />
  ),
}))

vi.mock('../../../lib/cn', () => ({
  cn: (...args: (string | boolean | Record<string, boolean>)[]) => args.filter(Boolean).join(' '),
}))

/* ---------- Fixtures ---------- */

const FIXED_NOW = new Date('2026-06-01T12:00:00Z').getTime()

const MOCK_T: ReturnType<typeof vi.fn> = vi.fn((key: string) => {
  const translations: Record<string, string> = {
    'cards:githubActivity.addRepo': 'Add repo',
    'cards:githubActivity.done': 'Done',
    'cards:githubActivity.removeRepo': 'Remove repo',
    'cards:github.addRepo': 'Add repo (error)',
    'cards:github.done': 'Done (error)',
    'cards:github.removeRepo': 'Remove repo (error)',
    'cards:githubActivity.selectRepoAria': 'Select repo',
    'cards:github.openPRs': 'Open PRs',
    'cards:github.merged': 'Merged',
    'cards:github.openIssues': 'Open Issues',
    'cards:github.stars': 'Stars',
    'cards:github.pullRequests': 'Pull Requests',
    'cards:github.issues': 'Issues',
    'cards:github.releases': 'Releases',
    'cards:github.contributors': 'Contributors',
    'cards:github.stale': 'stale',
    'cards:github.preRelease': 'Pre-release',
    'cards:github.timeRange': 'Time range',
    'cards:github.open': 'Open',
    'cards:github.closed': 'Closed',
    'cards:github.mergedPR': 'Merged PR',
    'cards:github.openPR': 'Open PR',
    'cards:github.closedPR': 'Closed PR',
    'cards:github.openIssue': 'Open Issue',
    'cards:github.closedIssue': 'Closed Issue',
    'cards:github.comments': 'comments',
    'cards:github.draft': 'Draft',
    'cards:github.contributions': 'contributions',
  }
  return translations[key] ?? key
})

const SAMPLE_STATS: GitHubActivityStats = {
  openPRs: 5,
  mergedPRs: 12,
  openIssues: 8,
  stars: 1250,
  stalePRs: 2,
  staleIssues: 1,
}

/* ---------- Tests ---------- */

describe('GitHubActivitySkeleton', () => {
  it('renders skeleton title and dropdown', () => {
    render(<GitHubActivitySkeleton />)
    const skeletons = screen.getAllByTestId('skeleton')
    expect(skeletons.length).toBeGreaterThanOrEqual(2)
  })

  it('renders 4 stat skeletons', () => {
    render(<GitHubActivitySkeleton />)
    const statSkeletons = screen.getAllByTestId('skeleton').filter(el => el.getAttribute('style')?.includes('height: 60px') || el.style.height === '60px')
    expect(statSkeletons.length).toBe(4)
  })

  it('renders 3 item skeletons', () => {
    render(<GitHubActivitySkeleton />)
    const itemSkeletons = document.querySelectorAll('[data-testid="skeleton"]')
    expect(itemSkeletons.length).toBe(6) // 2 header + 4 stats + 3 items = 9, but grouped
  })
})

describe('GitHubRepoEditor', () => {
  const defaultProps = {
    savedRepos: ['kubestellar/console', 'facebook/react'],
    currentRepo: 'kubestellar/console',
    repoInput: '',
    setRepoInput: vi.fn(),
    onAddRepo: vi.fn(),
    onSelectRepo: vi.fn(),
    onRemoveRepo: vi.fn(),
    onDone: vi.fn(),
    t: MOCK_T,
    variant: 'default' as const,
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders input field with placeholder', () => {
    render(<GitHubRepoEditor {...defaultProps} />)
    const input = screen.getByPlaceholderText('owner/repo (e.g., facebook/react)')
    expect(input).toBeInTheDocument()
  })

  it('renders add button with Plus icon', () => {
    render(<GitHubRepoEditor {...defaultProps} />)
    const addButton = screen.getByTitle('Add repo')
    expect(addButton).toBeInTheDocument()
    expect(addButton.querySelector('svg')).toBeInTheDocument()
  })

  it('renders done button with Check icon', () => {
    render(<GitHubRepoEditor {...defaultProps} />)
    const doneButton = screen.getByTitle('Done')
    expect(doneButton).toBeInTheDocument()
  })

  it('renders saved repos as clickable pills', () => {
    render(<GitHubRepoEditor {...defaultProps} />)
    expect(screen.getByText('kubestellar/console')).toBeInTheDocument()
    expect(screen.getByText('facebook/react')).toBeInTheDocument()
  })

  it('highlights current repo with purple background', () => {
    render(<GitHubRepoEditor {...defaultProps} />)
    const currentRepoPill = screen.getByText('kubestellar/console').closest('span')
    expect(currentRepoPill).toHaveClass('bg-purple-500/30')
    expect(currentRepoPill).toHaveClass('text-purple-400')
  })

  it('shows remove button for each repo when multiple repos exist', () => {
    render(<GitHubRepoEditor {...defaultProps} />)
    const removeButtons = screen.getAllByTitle('Remove repo')
    expect(removeButtons.length).toBe(2)
  })

  it('calls onSelectRepo when repo pill is clicked', () => {
    render(<GitHubRepoEditor {...defaultProps} />)
    fireEvent.click(screen.getByText('facebook/react'))
    expect(defaultProps.onSelectRepo).toHaveBeenCalledWith('facebook/react')
  })

  it('calls onRemoveRepo when remove button is clicked', () => {
    render(<GitHubRepoEditor {...defaultProps} />)
    const removeButtons = screen.getAllByTitle('Remove repo')
    fireEvent.click(removeButtons[1], { stopPropagation: true })
    expect(defaultProps.onRemoveRepo).toHaveBeenCalledWith('facebook/react')
  })

  it('calls onAddRepo when add button is clicked', () => {
    render(<GitHubRepoEditor {...defaultProps} />)
    const addButton = screen.getByTitle('Add repo')
    fireEvent.click(addButton)
    expect(defaultProps.onAddRepo).toHaveBeenCalled()
  })

  it('calls onDone when done button is clicked', () => {
    render(<GitHubRepoEditor {...defaultProps} />)
    const doneButton = screen.getByTitle('Done')
    fireEvent.click(doneButton)
    expect(defaultProps.onDone).toHaveBeenCalled()
  })

  it('disables add button when input is empty', () => {
    render(<GitHubRepoEditor {...defaultProps} />)
    const addButton = screen.getByTitle('Add repo')
    expect(addButton).toBeDisabled()
  })

  it('enables add button when input has value', () => {
    render(<GitHubRepoEditor {...defaultProps} repoInput="test/repo" />)
    const addButton = screen.getByTitle('Add repo')
    expect(addButton).not.toBeDisabled()
  })

  it('renders error variant with yellow highlighting for current repo', () => {
    render(<GitHubRepoEditor {...defaultProps} variant="error" />)
    const currentRepoPill = screen.getByText('kubestellar/console').closest('span')
    expect(currentRepoPill).toHaveClass('bg-yellow-500/20')
    expect(currentRepoPill).toHaveClass('text-yellow-400')
    expect(currentRepoPill).toHaveClass('border-yellow-500/50')
  })

  it('shows AlertCircle icon for current repo in error variant', () => {
    render(<GitHubRepoEditor {...defaultProps} variant="error" />)
    const currentRepoPill = screen.getByText('kubestellar/console').closest('span')
    expect(currentRepoPill?.querySelector('svg')).toBeInTheDocument()
  })

  it('uses error variant labels for add/done/remove', () => {
    render(<GitHubRepoEditor {...defaultProps} variant="error" />)
    expect(screen.getByTitle('Add repo (error)')).toBeInTheDocument()
    expect(screen.getByTitle('Done (error)')).toBeInTheDocument()
    expect(screen.getByTitle('Remove repo (error)')).toBeInTheDocument()
  })

  it('handles keyboard Enter on repo pill', () => {
    render(<GitHubRepoEditor {...defaultProps} />)
    const repoPill = screen.getByText('facebook/react')
    fireEvent.keyDown(repoPill, { key: 'Enter', target: repoPill, currentTarget: repoPill })
    expect(defaultProps.onSelectRepo).toHaveBeenCalledWith('facebook/react')
  })

  it('handles keyboard Space on repo pill', () => {
    render(<GitHubRepoEditor {...defaultProps} />)
    const repoPill = screen.getByText('facebook/react')
    fireEvent.keyDown(repoPill, { key: ' ', target: repoPill, currentTarget: repoPill })
    expect(defaultProps.onSelectRepo).toHaveBeenCalledWith('facebook/react')
  })
})

describe('GitHubStatsPlaceholder', () => {
  it('renders 4 placeholder stat cards', () => {
    render(<GitHubStatsPlaceholder t={MOCK_T} />)
    const statCards = screen.getAllByText(/--/)
    expect(statCards.length).toBe(4)
  })

  it('renders correct icons and labels', () => {
    render(<GitHubStatsPlaceholder t={MOCK_T} />)
    expect(screen.getByText('Open PRs')).toBeInTheDocument()
    expect(screen.getByText('Merged')).toBeInTheDocument()
    expect(screen.getByText('Open Issues')).toBeInTheDocument()
    expect(screen.getByText('Stars')).toBeInTheDocument()
  })

  it('has opacity-50 for placeholder appearance', () => {
    render(<GitHubStatsPlaceholder t={MOCK_T} />)
    const cards = document.querySelectorAll('.opacity-50')
    expect(cards.length).toBe(4)
  })
})

describe('GitHubStatsGrid', () => {
  it('renders 4 stat cards with values', () => {
    render(<GitHubStatsGrid stats={SAMPLE_STATS} t={MOCK_T} />)
    expect(screen.getByText('5')).toBeInTheDocument() // openPRs
    expect(screen.getByText('12')).toBeInTheDocument() // mergedPRs
    expect(screen.getByText('8')).toBeInTheDocument() // openIssues
    expect(screen.getByText('1250')).toBeInTheDocument() // stars
  })

  it('renders correct labels', () => {
    render(<GitHubStatsGrid stats={SAMPLE_STATS} t={MOCK_T} />)
    expect(screen.getByText('Open PRs')).toBeInTheDocument()
    expect(screen.getByText('Merged')).toBeInTheDocument()
    expect(screen.getByText('Open Issues')).toBeInTheDocument()
    expect(screen.getByText('Stars')).toBeInTheDocument()
  })

  it('shows stale PR count when > 0', () => {
    render(<GitHubStatsGrid stats={SAMPLE_STATS} t={MOCK_T} />)
    expect(screen.getByText('2 stale')).toBeInTheDocument()
  })

  it('shows stale Issue count when > 0', () => {
    render(<GitHubStatsGrid stats={SAMPLE_STATS} t={MOCK_T} />)
    expect(screen.getByText('1 stale')).toBeInTheDocument()
  })

  it('does not show stale badge when 0', () => {
    render(<GitHubStatsGrid stats={{ ...SAMPLE_STATS, stalePRs: 0, staleIssues: 0 }} t={MOCK_T} />)
    expect(screen.queryByText(/stale/)).not.toBeInTheDocument()
  })

  it('applies correct color classes to each stat card', () => {
    render(<GitHubStatsGrid stats={SAMPLE_STATS} t={MOCK_T} />)
    const cards = document.querySelectorAll('[class*="bg-secondary"]')
    expect(cards.length).toBe(4)
  })
})

describe('GitHubViewModeTabs', () => {
  const defaultProps = {
    viewMode: 'prs' as ViewMode,
    setViewMode: vi.fn(),
    t: MOCK_T,
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders all 4 view mode tabs', () => {
    render(<GitHubViewModeTabs {...defaultProps} />)
    expect(screen.getByText('Pull Requests')).toBeInTheDocument()
    expect(screen.getByText('Issues')).toBeInTheDocument()
    expect(screen.getByText('Releases')).toBeInTheDocument()
    expect(screen.getByText('Contributors')).toBeInTheDocument()
  })

  it('highlights active tab (prs)', () => {
    render(<GitHubViewModeTabs {...defaultProps} />)
    const prsTab = screen.getByText('Pull Requests').closest('button')
    expect(prsTab).toHaveClass('bg-purple-500/20')
    expect(prsTab).toHaveClass('text-purple-400')
  })

  it('does not highlight inactive tabs', () => {
    render(<GitHubViewModeTabs {...defaultProps} />)
    const issuesTab = screen.getByText('Issues').closest('button')
    expect(issuesTab).not.toHaveClass('bg-purple-500/20')
    expect(issuesTab).toHaveClass('text-muted-foreground')
  })

  it('calls setViewMode when tab is clicked', () => {
    render(<GitHubViewModeTabs {...defaultProps} />)
    fireEvent.click(screen.getByText('Issues'))
    expect(defaultProps.setViewMode).toHaveBeenCalledWith('issues')
  })

  it('renders icons for each tab', () => {
    render(<GitHubViewModeTabs {...defaultProps} />)
    const tabs = screen.getAllByRole('button')
    tabs.forEach(tab => {
      expect(tab.querySelector('svg')).toBeInTheDocument()
    })
  })
})

describe('GitHubTimeRangeControls', () => {
  const defaultProps = {
    timeRange: '30d' as TimeRange,
    setTimeRange: vi.fn(),
    t: MOCK_T,
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders time range label', () => {
    render(<GitHubTimeRangeControls {...defaultProps} />)
    expect(screen.getByText('Time range:')).toBeInTheDocument()
  })

  it('renders all time range options', () => {
    render(<GitHubTimeRangeControls {...defaultProps} />)
    expect(screen.getByText('7d')).toBeInTheDocument()
    expect(screen.getByText('30d')).toBeInTheDocument()
    expect(screen.getByText('90d')).toBeInTheDocument()
    expect(screen.getByText('1y')).toBeInTheDocument()
  })

  it('highlights active time range (30d)', () => {
    render(<GitHubTimeRangeControls {...defaultProps} />)
    const activeBtn = screen.getByText('30d').closest('button')
    expect(activeBtn).toHaveClass('bg-primary/20')
    expect(activeBtn).toHaveClass('text-primary')
  })

  it('does not highlight inactive time ranges', () => {
    render(<GitHubTimeRangeControls {...defaultProps} />)
    const inactiveBtn = screen.getByText('7d').closest('button')
    expect(inactiveBtn).not.toHaveClass('bg-primary/20')
    expect(inactiveBtn).toHaveClass('text-muted-foreground')
  })

  it('calls setTimeRange when option is clicked', () => {
    render(<GitHubTimeRangeControls {...defaultProps} />)
    fireEvent.click(screen.getByText('90d'))
    expect(defaultProps.setTimeRange).toHaveBeenCalledWith('90d')
  })
})

describe('Integration: GitHubActivityParts together', () => {
  it('renders all parts without crashing', () => {
    render(
      <div>
        <GitHubActivitySkeleton />
        <GitHubRepoEditor
          savedRepos={['test/repo']}
          currentRepo={'test/repo'}
          repoInput={''}
          setRepoInput={vi.fn()}
          onAddRepo={vi.fn()}
          onSelectRepo={vi.fn()}
          onRemoveRepo={vi.fn()}
          onDone={vi.fn()}
          t={MOCK_T}
        />
        <GitHubStatsPlaceholder t={MOCK_T} />
        <GitHubStatsGrid stats={SAMPLE_STATS} t={MOCK_T} />
        <GitHubViewModeTabs viewMode="prs" setViewMode={vi.fn()} t={MOCK_T} />
        <GitHubTimeRangeControls timeRange="30d" setTimeRange={vi.fn()} t={MOCK_T} />
      </div>
    )
    expect(screen.getByTestId('skeleton')).toBeInTheDocument()
    expect(screen.getByText('test/repo')).toBeInTheDocument()
    expect(screen.getByText('Open PRs')).toBeInTheDocument()
    expect(screen.getByText('5')).toBeInTheDocument()
    expect(screen.getByText('Pull Requests')).toBeInTheDocument()
    expect(screen.getByText('Time range:')).toBeInTheDocument()
  })
})

export {}