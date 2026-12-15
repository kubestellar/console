/**
 * Tests for components/cards/cardRegistry.ts — pure-function and registry exports
 */
import { describe, it, expect, beforeEach } from 'vitest'
import * as dynamicRegistry from '../cardRegistry.dynamic'
import {
  CARD_COMPONENTS,
  CARD_DEFAULT_WIDTHS,
  DEMO_DATA_CARDS,
  LIVE_DATA_CARDS,
  getDefaultCardWidth,
  getCardComponent,
  isCardTypeRegistered,
  registerDynamicCardType,
  getRegisteredCardTypes,
} from '../cardRegistry'

describe('CARD_COMPONENTS', () => {
  it('is a non-empty object', () => {
    expect(typeof CARD_COMPONENTS).toBe('object')
    expect(Object.keys(CARD_COMPONENTS).length).toBeGreaterThan(0)
  })

  it('all values are functions or lazy objects (React components)', () => {
    for (const [key, comp] of Object.entries(CARD_COMPONENTS)) {
      // React.lazy returns an object; direct components are functions
      expect(['function', 'object']).toContain(typeof comp)
      expect(comp).not.toBeNull()
    }
  })

  it('includes cluster_health', () => {
    expect('cluster_health' in CARD_COMPONENTS).toBe(true)
  })

  it('includes dynamic_card', () => {
    expect('dynamic_card' in CARD_COMPONENTS).toBe(true)
  })
})

describe('CARD_DEFAULT_WIDTHS', () => {
  it('is a non-empty object', () => {
    expect(Object.keys(CARD_DEFAULT_WIDTHS).length).toBeGreaterThan(0)
  })

  it('all values are positive integers', () => {
    for (const [key, width] of Object.entries(CARD_DEFAULT_WIDTHS)) {
      expect(typeof width).toBe('number')
      expect(width).toBeGreaterThan(0)
      expect(Number.isInteger(width)).toBe(true)
    }
  })

  it('widths are between 1 and 12 (grid columns)', () => {
    for (const width of Object.values(CARD_DEFAULT_WIDTHS)) {
      expect(width).toBeGreaterThanOrEqual(1)
      expect(width).toBeLessThanOrEqual(12)
    }
  })
})

describe('DEMO_DATA_CARDS', () => {
  it('is a Set', () => {
    expect(DEMO_DATA_CARDS).toBeInstanceOf(Set)
  })

  it('has at least one entry', () => {
    expect(DEMO_DATA_CARDS.size).toBeGreaterThan(0)
  })

  it('all entries are strings', () => {
    for (const id of DEMO_DATA_CARDS) {
      expect(typeof id).toBe('string')
    }
  })
})

describe('LIVE_DATA_CARDS', () => {
  it('is a Set', () => {
    expect(LIVE_DATA_CARDS).toBeInstanceOf(Set)
  })

  it('has entries', () => {
    expect(LIVE_DATA_CARDS.size).toBeGreaterThan(0)
  })

  it('all entries are strings', () => {
    for (const id of LIVE_DATA_CARDS) {
      expect(typeof id).toBe('string')
    }
  })
})

describe('getDefaultCardWidth()', () => {
  it('returns width for known card type', () => {
    const types = Object.keys(CARD_DEFAULT_WIDTHS)
    if (types.length === 0) return
    const type = types[0]
    expect(getDefaultCardWidth(type)).toBe(CARD_DEFAULT_WIDTHS[type])
  })

  it('returns default width (4) for unknown type', () => {
    expect(getDefaultCardWidth('__nonexistent_card__')).toBe(4)
  })

  it('returns number for any input', () => {
    expect(typeof getDefaultCardWidth('cluster_health')).toBe('number')
    expect(typeof getDefaultCardWidth('')).toBe('number')
  })
})

describe('isCardTypeRegistered()', () => {
  it('returns true for a statically registered card', () => {
    const type = Object.keys(CARD_COMPONENTS)[0]
    expect(isCardTypeRegistered(type)).toBe(true)
  })

  it('returns false for unknown card type', () => {
    expect(isCardTypeRegistered('__nonexistent_card_xyz__')).toBe(false)
  })

  it('returns true for dynamic_card', () => {
    expect(isCardTypeRegistered('dynamic_card')).toBe(true)
  })
})

describe('getCardComponent()', () => {
  it('returns a component (function or lazy object) for a known static card', () => {
    const type = Object.keys(CARD_COMPONENTS)[0]
    const comp = getCardComponent(type)
    expect(['function', 'object']).toContain(typeof comp)
    expect(comp).not.toBeNull()
  })

  it('returns undefined for unknown card type', () => {
    const comp = getCardComponent('__nonexistent_card_xyz__')
    expect(comp).toBeUndefined()
  })

  it('returns component (function or lazy) for dynamic_card', () => {
    const comp = getCardComponent('dynamic_card')
    expect(['function', 'object']).toContain(typeof comp)
    expect(comp).not.toBeNull()
  })
})

describe('registerDynamicCardType()', () => {
  it('registers a new card type with default width 6', () => {
    const id = '__test_dynamic_card_register__'
    registerDynamicCardType(id)
    expect(getDefaultCardWidth(id)).toBe(6)
  })

  it('registers a new card type with custom width', () => {
    const id = '__test_dynamic_card_custom__'
    registerDynamicCardType(id, 8)
    expect(getDefaultCardWidth(id)).toBe(8)
  })
})

describe('getRegisteredCardTypes()', () => {
  it('returns an array of strings', () => {
    const types = getRegisteredCardTypes()
    expect(Array.isArray(types)).toBe(true)
    expect(types.length).toBeGreaterThan(0)
    for (const t of types) {
      expect(typeof t).toBe('string')
    }
  })

  it('contains cluster_health', () => {
    expect(getRegisteredCardTypes()).toContain('cluster_health')
  })

  it('matches Object.keys(CARD_COMPONENTS)', () => {
    expect(getRegisteredCardTypes()).toEqual(Object.keys(CARD_COMPONENTS))
  })
})

// The assembler must populate the same objects already held by leaf consumers.
describe('eager cards carry no chunk preloaders (#25883)', () => {
  // The seven main-dashboard cards are statically imported by
  // cardRegistry.core.ts so they render without a chunk delay. A
  // chunkPreloaders entry for one of them is a dynamic import() of an
  // already-static module: the bundler ignores it (keeping the module
  // in the eager chunk and warning INEFFECTIVE_DYNAMIC_IMPORT), and
  // prefetching an already-loaded module is a no-op network call.
  // deployment_status is deliberately absent: its preloader targets the
  // deploy-bundle barrel (17 cards grouped into one chunk by design),
  // not the eagerly imported DeploymentStatus module, so it stays.
  const EAGER_MAIN_CARDS = [
    'cluster_health',
    'cluster_metrics',
    'cpu_trend',
    'memory_trend',
    'cpu_usage',
    'memory_usage',
    'resource_usage',
    'event_stream',
    'hardware_health',
    'pod_issues',
  ]

  it('registers every eager main card as a component', () => {
    for (const cardType of EAGER_MAIN_CARDS) {
      expect(CARD_COMPONENTS[cardType], cardType).toBeTruthy()
    }
  })

  it('has no chunkPreloaders entry for any eagerly imported card', () => {
    for (const cardType of EAGER_MAIN_CARDS) {
      expect(dynamicRegistry.CARD_CHUNK_PRELOADERS[cardType], cardType).toBeUndefined()
    }
  })
})

describe('leaf registry compatibility', () => {
  it('shares populated collections with the public barrel', () => {
    expect(dynamicRegistry.CARD_COMPONENTS).toBe(CARD_COMPONENTS)
    expect(dynamicRegistry.CARD_DEFAULT_WIDTHS).toBe(CARD_DEFAULT_WIDTHS)
    expect(dynamicRegistry.DEMO_DATA_CARDS).toBe(DEMO_DATA_CARDS)
    expect(dynamicRegistry.LIVE_DATA_CARDS).toBe(LIVE_DATA_CARDS)
    expect(dynamicRegistry.registerDynamicCardType).toBe(registerDynamicCardType)
    expect(dynamicRegistry.CARD_CHUNK_PRELOADERS.cert_manager).toBeTypeOf('function')
  })

  it('makes widths registered through the leaf visible through the barrel', () => {
    const cardType = '__leaf_compatibility_test__'
    dynamicRegistry.registerDynamicCardType(cardType)
    expect(getDefaultCardWidth(cardType)).toBe(6)
    delete CARD_DEFAULT_WIDTHS[cardType]
  })
})
