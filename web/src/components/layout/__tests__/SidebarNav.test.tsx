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

function renderNav(pathname: string) {
  return render(
    <MemoryRouter initialEntries={[pathname]}>
      <SidebarNav
        navSections={NAV_SECTIONS}
        isCollapsed={false}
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
})
