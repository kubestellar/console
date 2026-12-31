import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { SidebarNav } from '../SidebarNav'
import type { NavSection } from '../SidebarShell.types'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string, fallback?: string) => fallback ?? key }),
}))

const NAV_SECTIONS: NavSection[] = [
  {
    id: 'overview',
    label: 'Overview',
    collapsible: true,
    items: [{ id: 'enterprise-home', label: 'Enterprise Home', href: '/enterprise', icon: 'Building2' }],
  },
  {
    id: 'healthcare',
    label: 'Healthcare',
    collapsible: true,
    items: [{ id: 'hipaa', label: 'HIPAA Compliance', href: '/enterprise/hipaa', icon: 'Heart' }],
  },
]

const PRIMARY_AND_SECONDARY_SECTIONS: NavSection[] = [
  {
    id: 'primary',
    items: [
      { id: 'dashboard', label: 'Dashboard', href: '/', icon: 'LayoutDashboard' },
      { id: 'workloads', label: 'Workloads', href: '/workloads', icon: 'Box' },
    ],
  },
  {
    id: 'secondary',
    items: [
      { id: 'settings', label: 'Settings', href: '/settings', icon: 'Settings' },
    ],
  },
]

function renderNav(pathname: string, options: { isCollapsed?: boolean; sections?: NavSection[] } = {}) {
  const { isCollapsed = false, sections = NAV_SECTIONS } = options
  return render(
    <MemoryRouter initialEntries={[pathname]}>
      <SidebarNav
        navSections={sections}
        isCollapsed={isCollapsed}
        canDrag={false}
        editingItemId={null}
        editingName=""
        draggedItem={null}
        dragOverItem={null}
        dragSection={null}
        onDragStart={vi.fn()}
        onDragEnd={vi.fn()}
        onDragEnter={vi.fn()}
        onDragLeave={vi.fn()}
        onDragOver={vi.fn()}
        onDrop={vi.fn()}
        onDoubleClick={vi.fn()}
        onSaveRename={vi.fn()}
        onCancelRename={vi.fn()}
        onRenameChange={vi.fn()}
        onRemove={vi.fn()}
        showAddMore={false}
        onAddMore={vi.fn()}
      />
    </MemoryRouter>,
  )
}

function navLink(label: string) {
  return screen.getByRole('link', { name: new RegExp(label) })
}

describe('SidebarNav active state', () => {
  it('highlights only the nested item, not the parent item whose route it extends', () => {
    renderNav('/enterprise/hipaa')

    expect(navLink('HIPAA Compliance')).toHaveAttribute('aria-current', 'page')
    expect(navLink('Enterprise Home')).not.toHaveAttribute('aria-current')
  })

  it('still highlights the parent item on its own route', () => {
    renderNav('/enterprise')

    expect(navLink('Enterprise Home')).toHaveAttribute('aria-current', 'page')
    expect(navLink('HIPAA Compliance')).not.toHaveAttribute('aria-current')
  })

  it('moves the highlight to a collapsed group header that hides the active item', async () => {
    const user = userEvent.setup()
    renderNav('/enterprise/hipaa')

    const healthcare = screen.getByTestId('sidebar-healthcare-header')
    const overview = screen.getByTestId('sidebar-overview-header')
    expect(healthcare).not.toHaveAttribute('data-active')

    await user.click(healthcare)
    expect(screen.queryByRole('link', { name: /HIPAA Compliance/ })).not.toBeInTheDocument()
    expect(healthcare).toHaveAttribute('data-active', 'true')

    await user.click(overview)
    expect(overview).not.toHaveAttribute('data-active')

    await user.click(healthcare)
    expect(healthcare).not.toHaveAttribute('data-active')
    expect(navLink('HIPAA Compliance')).toHaveAttribute('aria-current', 'page')
  })

  it('sets aria-expanded on collapsible section headers', async () => {
    const user = userEvent.setup()
    renderNav('/enterprise/hipaa')

    const healthcare = screen.getByTestId('sidebar-healthcare-header')
    expect(healthcare).toHaveAttribute('aria-expanded', 'true')

    await user.click(healthcare)
    expect(healthcare).toHaveAttribute('aria-expanded', 'false')

    await user.click(healthcare)
    expect(healthcare).toHaveAttribute('aria-expanded', 'true')
  })
})

describe('SidebarNav collapsed state ARIA attributes', () => {
  it('exposes aria-label matching each route title and hides decorative icons when collapsed', () => {
    renderNav('/workloads', { isCollapsed: true, sections: PRIMARY_AND_SECONDARY_SECTIONS })

    const dashboardLink = screen.getByRole('link', { name: 'Dashboard' })
    const workloadsLink = screen.getByRole('link', { name: 'Workloads' })
    const settingsLink = screen.getByRole('link', { name: 'Settings' })

    expect(dashboardLink).toHaveAttribute('aria-label', 'Dashboard')
    expect(workloadsLink).toHaveAttribute('aria-label', 'Workloads')
    expect(settingsLink).toHaveAttribute('aria-label', 'Settings')

    for (const link of [dashboardLink, workloadsLink, settingsLink]) {
      const icon = link.querySelector('svg')
      expect(icon).toHaveAttribute('aria-hidden', 'true')
    }
  })

  it('sets aria-current="page" only on the active link in collapsed mode', () => {
    renderNav('/workloads', { isCollapsed: true, sections: PRIMARY_AND_SECONDARY_SECTIONS })

    expect(screen.getByRole('link', { name: 'Workloads' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('link', { name: 'Settings' })).not.toHaveAttribute('aria-current')
  })

  it('marks the root dashboard link active on "/" and omits aria-label when expanded', () => {
    renderNav('/', { isCollapsed: false, sections: PRIMARY_AND_SECONDARY_SECTIONS })

    const dashboardLink = navLink('Dashboard')
    const workloadsLink = navLink('Workloads')
    const settingsLink = navLink('Settings')

    expect(dashboardLink).toHaveAttribute('aria-current', 'page')
    expect(workloadsLink).not.toHaveAttribute('aria-current')
    expect(settingsLink).not.toHaveAttribute('aria-current')

    expect(dashboardLink).not.toHaveAttribute('aria-label')
    expect(workloadsLink).not.toHaveAttribute('aria-label')
    expect(settingsLink).not.toHaveAttribute('aria-label')

    for (const link of [dashboardLink, workloadsLink, settingsLink]) {
      const icon = link.querySelector('svg')
      expect(icon).toHaveAttribute('aria-hidden', 'true')
    }
  })

  it('assigns distinct aria-labels to primary and secondary nav landmarks', () => {
    renderNav('/', { isCollapsed: true, sections: PRIMARY_AND_SECONDARY_SECTIONS })

    expect(screen.getByTestId('sidebar-primary-nav')).toHaveAttribute('aria-label', 'Primary Navigation')
    expect(screen.getByTestId('sidebar-secondary-nav')).toHaveAttribute('aria-label', 'Secondary Navigation')
  })
})
