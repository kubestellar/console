import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook } from '@testing-library/react'

const mockUseCache = vi.fn()
vi.mock('../../lib/cache', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../lib/cache')>()
    return {
        ...actual,
        useCache: (options: unknown) => mockUseCache(options),
        createCachedHook: (config: Record<string, unknown>) => {
            return () => {
                const result = mockUseCache(config)
                return {
                    data: result.data,
                    isLoading: result.isLoading,
                    isRefreshing: result.isRefreshing,
                    isDemoFallback: result.isDemoFallback && !result.isLoading,
                    error: result.error,
                    isFailed: result.isFailed,
                    consecutiveFailures: result.consecutiveFailures,
                    lastRefresh: result.lastRefresh,
                    refetch: result.refetch,
                }
            }
        },
    }
})

vi.mock('../useCachedData/demoData', () => ({
    getDemoKubeflowStatus: () => ({
        status: 'Healthy',
        runs: [],
        notebooks: [],
        experiments: 0,
    }),
}))

import { useCachedKubeflowStatus } from '../useCachedKubeflowStatus'

describe('useCachedKubeflowStatus', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockUseCache.mockReturnValue({
            data: { status: 'Healthy', runs: [{ name: 'run-1', namespace: 'kubeflow', status: 'Succeeded' }], notebooks: [], experiments: 2 },
            isLoading: false,
            isRefreshing: false,
            isDemoFallback: false,
            error: null,
            isFailed: false,
            consecutiveFailures: 0,
            lastRefresh: 123456789,
            refetch: vi.fn(),
            clearAndRefetch: vi.fn(),
        })
    })

    it('returns data from cache', () => {
        const { result } = renderHook(() => useCachedKubeflowStatus())
        expect(result.current.data.runs).toHaveLength(1)
        expect(result.current.data.experiments).toBe(2)
        expect(result.current.isDemoFallback).toBe(false)
    })

    it('surfaces isDemoFallback when useCache reports demo fallback', () => {
        mockUseCache.mockReturnValue({
            data: { status: 'Healthy', runs: [], notebooks: [], experiments: 0 },
            isLoading: false,
            isRefreshing: false,
            isDemoFallback: true,
            error: null,
            isFailed: true,
            consecutiveFailures: 1,
            lastRefresh: null,
            refetch: vi.fn(),
            clearAndRefetch: vi.fn(),
        })
        const { result } = renderHook(() => useCachedKubeflowStatus())
        expect(result.current.isDemoFallback).toBe(true)
    })

    it('isDemoFallback is false during loading', () => {
        mockUseCache.mockReturnValue({
            data: null,
            isLoading: true,
            isRefreshing: false,
            isDemoFallback: true,
            error: null,
            isFailed: false,
            consecutiveFailures: 0,
            lastRefresh: null,
            refetch: vi.fn(),
            clearAndRefetch: vi.fn(),
        })
        const { result } = renderHook(() => useCachedKubeflowStatus())
        // Factory applies isDemoFallback && !isLoading
        expect(result.current.isDemoFallback).toBe(false)
        expect(result.current.isLoading).toBe(true)
    })
})
