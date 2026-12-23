import { describe, it, expect, beforeEach, vi } from 'vitest'
import { migrateStorageKey, ensureCardInDashboard } from '../migrateStorageKey'

describe('migrateStorageKey', () => {
  beforeEach(() => { localStorage.clear() })

  it('migrates data from old key to new key', () => {
    localStorage.setItem('old-key', '{"cards":[]}')
    migrateStorageKey('old-key', 'new-key')
    expect(localStorage.getItem('new-key')).toBe('{"cards":[]}')
    expect(localStorage.getItem('old-key')).toBeNull()
  })

  it('does nothing when old key does not exist', () => {
    migrateStorageKey('old-key', 'new-key')
    expect(localStorage.getItem('new-key')).toBeNull()
  })

  it('does not overwrite existing new key data', () => {
    localStorage.setItem('old-key', 'old-data')
    localStorage.setItem('new-key', 'existing-data')
    migrateStorageKey('old-key', 'new-key')
    expect(localStorage.getItem('new-key')).toBe('existing-data')
    expect(localStorage.getItem('old-key')).toBeNull() // cleaned up
  })
})

describe('ensureCardInDashboard', () => {
  const testCard = {
    id: 'test-card-id',
    card_type: 'new_card',
    position: { w: 4, h: 2, x: 0, y: 0 },
  }

  beforeEach(() => { localStorage.clear() })

  it('does nothing when no saved layout (marks as done)', () => {
    ensureCardInDashboard('dash-key', 'new_card', testCard)
    expect(localStorage.getItem('dash-key')).toBeNull()
    expect(localStorage.getItem('dash-key:migrated:new_card')).toBe('1')
  })

  it('does nothing when card already exists in layout', () => {
    const layout = [{ id: '1', card_type: 'new_card', position: { w: 4, h: 2, x: 0, y: 0 } }]
    localStorage.setItem('dash-key', JSON.stringify(layout))
    ensureCardInDashboard('dash-key', 'new_card', testCard)
    const result = JSON.parse(localStorage.getItem('dash-key')!)
    expect(result).toHaveLength(1) // unchanged
    expect(result[0].card_type).toBe('new_card')
  })

  it('injects card at position 0 and shifts existing cards', () => {
    const layout = [
      { id: '1', card_type: 'existing', position: { w: 4, h: 2, x: 0, y: 0 } },
    ]
    localStorage.setItem('dash-key', JSON.stringify(layout))
    ensureCardInDashboard('dash-key', 'new_card', testCard)
    const result = JSON.parse(localStorage.getItem('dash-key')!)
    expect(result).toHaveLength(2)
    expect(result[0].card_type).toBe('new_card')
    expect(result[1].position.y).toBe(2) // shifted by h=2
  })

  it('is idempotent (only runs once)', () => {
    const layout = [
      { id: '1', card_type: 'existing', position: { w: 4, h: 2, x: 0, y: 0 } },
    ]
    localStorage.setItem('dash-key', JSON.stringify(layout))

    ensureCardInDashboard('dash-key', 'new_card', testCard)
    ensureCardInDashboard('dash-key', 'new_card', testCard) // second call

    const result = JSON.parse(localStorage.getItem('dash-key')!)
    expect(result).toHaveLength(2) // not 3
  })

  it('handles corrupt data by removing it', () => {
    localStorage.setItem('dash-key', 'not-valid-json')
    ensureCardInDashboard('dash-key', 'new_card', testCard)
    expect(localStorage.getItem('dash-key')).toBeNull()
    expect(localStorage.getItem('dash-key:migrated:new_card')).toBe('1')
  })

  // Regression test for issue #5902: stale layouts written with the legacy
  // `cardType` field (snake_case mismatch) must be normalized on read so that
  // card.card_type is populated and formatCardTitle() does not crash with
  // "can't access property 'replace', cardType is undefined".
  it('normalizes legacy cardType field to card_type in stored layout', () => {
    const staleLayout = [
      // Stored with the legacy field name — simulates a layout written by
      // an older build of ensureCardInDashboard / Compute.tsx.
      { id: '1', cardType: 'existing', position: { w: 4, h: 2, x: 0, y: 0 } },
    ]
    localStorage.setItem('dash-key', JSON.stringify(staleLayout))

    ensureCardInDashboard('dash-key', 'new_card', testCard)

    const result = JSON.parse(localStorage.getItem('dash-key')!)
    expect(result).toHaveLength(2)
    // The newly injected card uses the canonical field name.
    expect(result[0].card_type).toBe('new_card')
    // The pre-existing stale entry got repaired to use card_type.
    const existing = result.find((c: { card_type?: string; id: string }) => c.id === '1')
    expect(existing?.card_type).toBe('existing')
  })

  it('accepts legacy cardType field on the injected card for back-compat', () => {
    // Simulates a caller that still passes `cardType` instead of `card_type`.
    const legacyCard = {
      id: 'legacy-id',
      cardType: 'new_card',
      position: { w: 4, h: 2, x: 0, y: 0 },
    }
    const layout = [
      { id: '1', card_type: 'existing', position: { w: 4, h: 2, x: 0, y: 0 } },
    ]
    localStorage.setItem('dash-key', JSON.stringify(layout))

    ensureCardInDashboard('dash-key', 'new_card', legacyCard)

    const result = JSON.parse(localStorage.getItem('dash-key')!)
    expect(result[0].card_type).toBe('new_card')
  })
})

// ---------------------------------------------------------------------------
// Storage-denied regression arms (#26386): localStorage throws in private /
// incognito mode, on quota exceeded, and in sandboxed iframes. Both migration
// entry points must treat a denied read as "nothing to migrate" (the same
// no-op as key-absent) instead of crashing the module that calls them.
//
// NOTE on the technique: these arms must deny the localStorage the suite
// actually uses. src/test/setup.ts REPLACES window.localStorage with a
// plain-object mock whose getItem/setItem/removeItem are own properties, so
// spying on Storage.prototype never intercepts it (the mock does not inherit
// from Storage.prototype — unlike the real jsdom sessionStorage). The arms
// below therefore swap window.localStorage itself for a throwing stand-in
// (the same approach other suites in this repo use to fake localStorage) and
// restore the setup.ts mock afterwards.
// ---------------------------------------------------------------------------

/**
 * Install `standIn` as window.localStorage. A full (configurable) descriptor
 * is preferred; if the current own property happens to be non-configurable,
 * a plain value swap on a writable property is still permitted.
 */
function installLocalStorage(standIn: unknown): void {
  try {
    Object.defineProperty(window, 'localStorage', { value: standIn, configurable: true })
  } catch {
    Object.defineProperty(window, 'localStorage', { value: standIn })
  }
}

/**
 * Replace window.localStorage for the duration of the callback, restoring the
 * setup.ts mock afterwards. `standIn` is installed on the window, so every
 * bare `localStorage.x` access in the module under test hits it.
 */
function withLocalStorage<T>(standIn: unknown, fn: () => T): T {
  const real = window.localStorage
  installLocalStorage(standIn)
  try {
    return fn()
  } finally {
    installLocalStorage(real)
  }
}

/**
 * A Storage stand-in where EVERY operation throws (fully denied storage).
 * `readAttempts` counts getItem calls so the arms can prove the read side
 * really ran against the denied storage.
 */
function deniedStorage(): {
  storage: Record<string, unknown>
  readAttempts: () => number
} {
  let readsDenied = 0
  const denyRead = (): never => {
    readsDenied++
    throw new DOMException('SecurityError')
  }
  const denyWrite = (): never => {
    throw new DOMException('QuotaExceededError')
  }
  return {
    storage: {
      getItem: denyRead,
      setItem: denyWrite,
      removeItem: denyWrite,
      clear: () => {},
      key: () => null,
      get length() { return 0 },
    },
    readAttempts: () => readsDenied,
  }
}

/**
 * A Storage stand-in that allows reads (backed by `store`) but denies every
 * write — the "quota exceeded" / read-only-storage shape. Records how many
 * write attempts were denied so the arm can prove the write path really ran.
 */
function readAllowedWriteDeniedStorage(store: Record<string, string>): {
  storage: Record<string, unknown>
  writeAttempts: () => number
} {
  let writesDenied = 0
  const deny = (): never => {
    writesDenied++
    throw new DOMException('QuotaExceededError')
  }
  return {
    storage: {
      getItem: (key: string) => store[key] ?? null,
      setItem: deny,
      removeItem: deny,
      clear: () => {},
      key: (index: number) => Object.keys(store)[index] ?? null,
      get length() { return Object.keys(store).length },
    },
    writeAttempts: () => writesDenied,
  }
}

describe('storage-denied behaviour (#26386)', () => {
  beforeEach(() => { localStorage.clear() })

  it('migrateStorageKey does not throw when reads are denied', () => {
    const denial = deniedStorage()

    // A denied read must look exactly like "key absent": no crash, no-op.
    withLocalStorage(denial.storage, () => {
      expect(() => migrateStorageKey('old-key', 'new-key')).not.toThrow()
    })

    // The read side really did run against the denied storage — safeGet
    // swallowed the SecurityError instead of letting it escape.
    expect(denial.readAttempts()).toBeGreaterThan(0)
  })

  it('ensureCardInDashboard does not throw when reads are denied', () => {
    const denial = deniedStorage()

    withLocalStorage(denial.storage, () => {
      expect(() =>
        ensureCardInDashboard('dash-key', 'new_card', {
          id: 'test-card-id',
          card_type: 'new_card',
          position: { w: 4, h: 2, x: 0, y: 0 },
        }),
      ).not.toThrow()
    })

    expect(denial.readAttempts()).toBeGreaterThan(0)
  })

  it('ensureCardInDashboard completes the migration when only writes are denied', () => {
    const layout = [
      { id: '1', card_type: 'existing', position: { w: 4, h: 2, x: 0, y: 0 } },
    ]
    // Seed a private backing store: the test's localStorage (the setup.ts
    // mock) stays out of the picture entirely for this arm.
    const store: Record<string, string> = {
      'dash-key': JSON.stringify(layout),
    }

    // Deny every write; the migration decision logic must still run to
    // completion without throwing (best-effort persistence).
    const { storage: deniedWrites, writeAttempts } = readAllowedWriteDeniedStorage(store)

    withLocalStorage(deniedWrites, () => {
      expect(() =>
        ensureCardInDashboard('dash-key', 'new_card', {
          id: 'test-card-id',
          card_type: 'new_card',
          position: { w: 4, h: 2, x: 0, y: 0 },
        }),
      ).not.toThrow()
    })

    // Writes were attempted and denied — the migration really ran.
    expect(writeAttempts()).toBeGreaterThan(0)
    // The stored layout is unchanged (write was denied), but the read side
    // still ran — the invariant is "no crash", not "no persistence".
    expect(store['dash-key']).toBe(JSON.stringify(layout))
  })
})
