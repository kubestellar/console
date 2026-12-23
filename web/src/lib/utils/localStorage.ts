/**
 * Safe Web Storage utility functions that handle private browsing mode
 * and quota exceeded errors gracefully. Covers both localStorage and,
 * since issue #26358, sessionStorage: the same throwing conditions
 * (private mode, quota, sandboxed iframes, storage-disabled contexts)
 * apply to both storage areas, and the Auto-QA block-aware scan counts
 * them together.
 */

import { logger } from '@/lib/logger'

/**
 * Sanitize a localStorage key for safe use in log messages.
 * encodeURIComponent() escapes special characters (including format-string
 * metacharacters) so the key cannot inject unexpected content into log output.
 */
function sanitizeKeyForLog(key: string): string {
  return encodeURIComponent(key)
}

/**
 * Dispatch a storage-error CustomEvent when Web Storage operations fail.
 * @param operation - The storage operation that failed
 * @param key - The key involved in the operation
 * @param error - The error that occurred
 */
function dispatchStorageError(operation: string, key: string, error: unknown): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('storage-error', {
      detail: {
        operation,
        key: sanitizeKeyForLog(key),
        error: error instanceof Error ? error.message : String(error),
        timestamp: Date.now(),
      }
    }))
  }
}

/**
 * The storage area a safe helper targets. `localStorage` is the default
 * every existing caller relies on; `sessionStorage` sites pass it
 * explicitly (the session arms added with issue #26358).
 */
type SafeStorageTarget = 'localStorage' | 'sessionStorage'

/** Resolve the named storage area without throwing when it is undefined (SSR). */
function storageArea(target: SafeStorageTarget): Storage | null {
  try {
    return typeof window !== 'undefined' ? window[target] : null
  } catch {
    // Accessing the property itself can throw in locked-down contexts.
    return null
  }
}

/** Run a storage operation, returning null/undefined-safe fallbacks on any throw. */
function readStorage(target: SafeStorageTarget, operation: 'getItem', key: string): string | null
function readStorage(target: SafeStorageTarget, operation: 'key', index: number): string | null
function readStorage(target: SafeStorageTarget, operation: 'length'): number
function readStorage(target: SafeStorageTarget, operation: string, arg?: number | string): string | number | null {
  const storage = storageArea(target)
  if (!storage) return operation === 'length' ? 0 : null
  try {
    if (operation === 'getItem') return storage.getItem(arg as string)
    if (operation === 'key') return storage.key(arg as number)
    if (operation === 'length') return storage.length
    return null
  } catch (error: unknown) {
    // localStorage/sessionStorage may throw in private browsing mode or when disabled
    logger.error(`Failed to read from ${target}:`, sanitizeKeyForLog(String(arg ?? '')), error)
    dispatchStorageError(operation, String(arg ?? ''), error)
    return operation === 'length' ? 0 : null
  }
}

/** Run a mutating storage operation, reporting success as a boolean. */
function writeStorage(target: SafeStorageTarget, operation: 'setItem' | 'removeItem', key: string, value?: string): boolean {
  const storage = storageArea(target)
  if (!storage) return false
  try {
    if (operation === 'setItem') storage.setItem(key, value ?? '')
    else storage.removeItem(key)
    return true
  } catch (error: unknown) {
    // localStorage/sessionStorage may throw in private browsing mode, when quota exceeded, or when disabled
    logger.error(`Failed to ${operation === 'setItem' ? 'write to' : 'remove from'} ${target}:`, sanitizeKeyForLog(key), error)
    dispatchStorageError(operation, key, error)
    return false
  }
}

/**
 * Safely get an item from localStorage
 * @param key - The key to retrieve
 * @returns The stored value or null if not found or error occurs
 */
export function safeGetItem(key: string): string | null {
  return readStorage('localStorage', 'getItem', key)
}

/**
 * Safely get an item from sessionStorage
 * @param key - The key to retrieve
 * @returns The stored value or null if not found or error occurs
 */
export function safeGetSessionItem(key: string): string | null {
  return readStorage('sessionStorage', 'getItem', key)
}

/**
 * Safely set an item in localStorage
 * @param key - The key to store
 * @param value - The value to store
 * @returns true if successful, false otherwise
 */
export function safeSetItem(key: string, value: string): boolean {
  return writeStorage('localStorage', 'setItem', key, value)
}

/**
 * Safely set an item in sessionStorage
 * @param key - The key to store
 * @param value - The value to store
 * @returns true if successful, false otherwise
 */
export function safeSetSessionItem(key: string, value: string): boolean {
  return writeStorage('sessionStorage', 'setItem', key, value)
}

/**
 * Safely remove an item from localStorage
 * @param key - The key to remove
 * @returns true if successful, false otherwise
 */
export function safeRemoveItem(key: string): boolean {
  return writeStorage('localStorage', 'removeItem', key)
}

/**
 * Safely remove an item from sessionStorage
 * @param key - The key to remove
 * @returns true if successful, false otherwise
 */
export function safeRemoveSessionItem(key: string): boolean {
  return writeStorage('sessionStorage', 'removeItem', key)
}

/**
 * Safely read a localStorage key by index.
 * @param index - The storage index to read
 * @returns The key at the given index or null if unavailable
 */
export function safeKey(index: number): string | null {
  return readStorage('localStorage', 'key', index)
}

/**
 * Safely read the current localStorage length.
 * @returns The number of keys or 0 if localStorage is unavailable
 */
export function safeGetStorageLength(): number {
  return readStorage('localStorage', 'length') as number
}

/**
 * Safely parse JSON from localStorage
 * @param key - The key to retrieve and parse
 * @returns The parsed object or null if not found, invalid JSON, or error occurs
 */
export function safeGetJSON<T = unknown>(key: string): T | null {
  try {
    const item = readStorage('localStorage', 'getItem', key)
    if (item) {
      return JSON.parse(item) as T
    }
  } catch (error: unknown) {
    logger.error('Failed to read/parse JSON from localStorage:', sanitizeKeyForLog(key), error)
  }
  return null
}

/**
 * Safely stringify and store JSON in localStorage
 * @param key - The key to store
 * @param value - The value to stringify and store
 * @returns true if successful, false otherwise
 */
export function safeSetJSON<T = unknown>(key: string, value: T): boolean {
  return writeStorage('localStorage', 'setItem', key, JSON.stringify(value))
}
