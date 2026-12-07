import { describe, it, expect } from 'vitest'
import { ISSUES_URL } from '../Marketplace.constants'

describe('Marketplace.constants ISSUES_URL', () => {
  it('queries by the "help wanted" label so the Contribute links land on the open help-wanted queue', () => {
    // The URL is opened directly by the Contribute button on help-wanted
    // tiles (MarketplaceCard/MarketplaceRow) and the CNCF progress banner's
    // Browse Issues link. An earlier revision used `field.label:help wanted`,
    // which is not a valid GitHub issue-search qualifier: the query parses as
    // the two terms `field.label:help` and `wanted`, matches nothing, and
    // every Contribute click landed on an empty issue list while the queue
    // had open items. The query must use the label: qualifier with the
    // multi-word label quoted.
    const parsed = new URL(ISSUES_URL)
    expect(parsed.searchParams.get('q')).toBe('is:issue is:open label:"help wanted"')
  })

  it('targets the marketplace repository issues page', () => {
    const parsed = new URL(ISSUES_URL)
    expect(parsed.hostname).toBe('github.com')
    expect(parsed.pathname).toBe('/kubestellar/console-marketplace/issues')
  })
})
