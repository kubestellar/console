import { describe, expect, it } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useToast } from '../ToastContext'

describe('useToast without a provider', () => {
  it('returns the same showToast on every render', () => {
    const { result, rerender } = renderHook(() => useToast())
    const first = result.current.showToast
    rerender()
    expect(result.current.showToast).toBe(first)
  })
})
