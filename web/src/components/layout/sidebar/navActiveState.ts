import type { NavSection } from '../SidebarShell.types'

/** Path part of a nav href: route matching ignores `?query` and `#hash`. */
function navHrefPath(href: string): string {
  return href.split(/[?#]/, 1)[0]
}

/**
 * Whether the nav item linking to `href` is active at `pathname`.
 *
 * Mirrors react-router's `NavLink` (case-insensitive, `end` = exact match only,
 * otherwise descendants match on a `/` boundary) so state derived here agrees
 * with the highlight `NavLink` renders on the row itself.
 */
export function isNavHrefActive(pathname: string, href: string, end: boolean): boolean {
  const location = pathname.toLowerCase()
  const target = navHrefPath(href).toLowerCase()
  if (location === target) return true
  if (end) return false
  const endSlashPosition = target !== '/' && target.endsWith('/') ? target.length - 1 : target.length
  return location.startsWith(target) && location.charAt(endSlashPosition) === '/'
}

/**
 * IDs of nav items that another nav item is nested under, such as
 * `/enterprise` when `/enterprise/hipaa` is also listed. Those items must
 * match their route exactly; otherwise the parent stays highlighted next to
 * the child that is actually open.
 */
export function getNestedParentItemIds(sections: NavSection[]): Set<string> {
  const items = (sections || []).flatMap(section => section.items || [])
  const paths = items.map(item => navHrefPath(item.href).toLowerCase())
  const parentIds = new Set<string>()
  items.forEach((item, index) => {
    const hasNestedChild = paths.some(child =>
      child !== paths[index] && isNavHrefActive(child, paths[index], false),
    )
    if (hasNestedChild) parentIds.add(item.id)
  })
  return parentIds
}
