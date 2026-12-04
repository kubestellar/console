import { describe, expect, it } from 'vitest'
import { getNestedParentItemIds, isNavHrefActive } from './navActiveState'
import type { NavSection } from '../SidebarShell.types'

function section(id: string, hrefs: string[]): NavSection {
  return { id, items: hrefs.map(href => ({ id: href, label: href, href, icon: 'Box' })) }
}

describe('isNavHrefActive', () => {
  it('matches descendants on a path boundary unless end is set', () => {
    expect(isNavHrefActive('/enterprise/hipaa', '/enterprise', false)).toBe(true)
    expect(isNavHrefActive('/enterprise/hipaa', '/enterprise', true)).toBe(false)
    expect(isNavHrefActive('/enterprise', '/enterprise', true)).toBe(true)
    expect(isNavHrefActive('/enterprise-x', '/enterprise', false)).toBe(false)
  })

  it('treats the root link as exact, like NavLink', () => {
    expect(isNavHrefActive('/', '/', false)).toBe(true)
    expect(isNavHrefActive('/clusters', '/', false)).toBe(false)
  })

  it('ignores case and the query or hash of the href', () => {
    expect(isNavHrefActive('/Enterprise/HIPAA', '/enterprise/hipaa', true)).toBe(true)
    expect(isNavHrefActive('/compute', '/compute?tab=gpu', true)).toBe(true)
  })
})

describe('getNestedParentItemIds', () => {
  it('flags only items another item is nested under, across sections', () => {
    const ids = getNestedParentItemIds([
      section('overview', ['/', '/enterprise', '/compute']),
      section('healthcare', ['/enterprise/hipaa', '/enterprise-legacy']),
    ])
    expect([...ids]).toEqual(['/enterprise'])
  })

  it('does not flag items that share the same href', () => {
    expect(getNestedParentItemIds([section('a', ['/clusters']), section('b', ['/clusters'])]).size).toBe(0)
  })
})
