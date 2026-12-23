/**
 * Unit tests for useMissionChatFeedback (#26382).
 *
 * The hook owns the mission-rating path, and since #26382 it also credits the
 * applied resolution's effectiveness when one exists: applying a saved
 * resolution and rating the mission must call recordUsage(appliedResolutionId,
 * true/false). Before #26382 the applied id came from a dead `useState(null)`
 * initializer with no setter anywhere in the tree, so recordUsage was
 * unreachable from the UI and the RETAINEDKNOWLEDGE learning loop never
 * accrued data (timesUsed stayed 0 forever).
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import type { Mission } from '../../../../../../hooks/useMissions'
import { useMissionChatFeedback } from '../useMissionChatFeedback'

function makeMission(overrides: Partial<Mission> = {}): Mission {
  return {
    id: 'mission-1',
    title: 'Fix restarting pods',
    description: 'Pods keep restarting in prod',
    type: 'troubleshoot',
    status: 'completed',
    messages: [],
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...overrides,
  } as Mission
}

describe('useMissionChatFeedback', () => {
  let rateMission: ReturnType<typeof vi.fn>
  let recordUsage: ReturnType<typeof vi.fn>

  beforeEach(() => {
    rateMission = vi.fn()
    recordUsage = vi.fn()
  })

  it('rates the mission positive without touching resolutions when none was applied', () => {
    const { result } = renderHook(() =>
      useMissionChatFeedback({ mission: makeMission(), rateMission, recordUsage }),
    )

    act(() => result.current.handlePositiveFeedback())

    expect(rateMission).toHaveBeenCalledWith('mission-1', 'positive')
    expect(recordUsage).not.toHaveBeenCalled()
  })

  it('credits the applied resolution with a success on positive feedback (#26382)', () => {
    const { result } = renderHook(() =>
      useMissionChatFeedback({
        mission: makeMission(),
        appliedResolutionId: 'res-1',
        rateMission,
        recordUsage,
      }),
    )

    act(() => result.current.handlePositiveFeedback())

    expect(rateMission).toHaveBeenCalledWith('mission-1', 'positive')
    expect(recordUsage).toHaveBeenCalledWith('res-1', true)
  })

  it('credits the applied resolution with a failure on negative feedback (#26382)', () => {
    const { result } = renderHook(() =>
      useMissionChatFeedback({
        mission: makeMission(),
        appliedResolutionId: 'res-1',
        rateMission,
        recordUsage,
      }),
    )

    act(() => result.current.handleNegativeFeedback())

    expect(rateMission).toHaveBeenCalledWith('mission-1', 'negative')
    expect(recordUsage).toHaveBeenCalledWith('res-1', false)
  })

  it('shows the completed-feedback prompt only until the mission has feedback', () => {
    const unrated = renderHook(() =>
      useMissionChatFeedback({ mission: makeMission(), rateMission, recordUsage }),
    )
    expect(unrated.result.current.showCompletedFeedback).toBe(true)

    const rated = renderHook(() =>
      useMissionChatFeedback({
        mission: makeMission({ feedback: 'positive' } as Partial<Mission>),
        rateMission,
        recordUsage,
      }),
    )
    expect(rated.result.current.showCompletedFeedback).toBe(false)
    expect(rated.result.current.showSaveResolutionPrompt).toBe(true)
  })

  it('dismisses the feedback prompt for the mission', () => {
    const { result } = renderHook(() =>
      useMissionChatFeedback({ mission: makeMission(), rateMission, recordUsage }),
    )

    act(() => result.current.dismissMissionFeedback())

    expect(result.current.showCompletedFeedback).toBe(false)
  })
})
