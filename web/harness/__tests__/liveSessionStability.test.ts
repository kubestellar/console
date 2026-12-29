import { describe, expect, it } from 'vitest'
import {
  initialLiveApiMeStabilityState,
  nextLiveApiMeStabilityStep,
} from '../../e2e/visual-login/helpers/liveSession'

// Reduces a probe sequence to the final state, mirroring how
// waitForLiveApiMeStability drives the state machine one /api/me probe at a
// time until stable or budget-exhausted.
function drive(probeStatuses: number[]) {
  return probeStatuses.reduce(nextLiveApiMeStabilityStep, initialLiveApiMeStabilityState())
}

describe('live /api/me session stability window', () => {
  it('starts unstable with no probe recorded', () => {
    expect(initialLiveApiMeStabilityState()).toEqual({
      consecutiveHealthy: 0,
      lastStatus: null,
      stable: false,
    })
  })

  it('does not call a single 200 stable', () => {
    // The Dec-26 shape (#26506): one healthy probe inside a settling window is
    // not proof the deploy has finished - the old single-200 expect.poll let
    // downstream assertions run against a site that flapped back to 503.
    const state = drive([200])
    expect(state.stable).toBe(false)
    expect(state.consecutiveHealthy).toBe(1)
    expect(state.lastStatus).toBe(200)
  })

  it('becomes stable after three consecutive 200s', () => {
    const state = drive([200, 200, 200])
    expect(state.stable).toBe(true)
    expect(state.consecutiveHealthy).toBe(3)
  })

  it('waits out a deploy-settling 503 window before three consecutive 200s', () => {
    // The Dec-29 reopen shape (#26506): /api/me 503s for the whole old poll
    // window right after a deploy, then recovers. The stability window must
    // still reach stable once the site answers consistently.
    const state = drive([503, 503, 503, 503, 503, 503, 200, 200, 200])
    expect(state.stable).toBe(true)
    expect(state.consecutiveHealthy).toBe(3)
    expect(state.lastStatus).toBe(200)
  })

  it('resets the consecutive counter when a healthy streak is broken by a 503', () => {
    const state = drive([200, 200, 503, 200, 200])
    expect(state.stable).toBe(false)
    expect(state.consecutiveHealthy).toBe(2)
    expect(state.lastStatus).toBe(200)
  })

  it('treats fetch rejections (status 0) and destroyed contexts (status -1) as unhealthy', () => {
    for (const status of [0, -1]) {
      const state = drive([200, 200, status])
      expect(state.stable).toBe(false)
      expect(state.consecutiveHealthy).toBe(0)
      expect(state.lastStatus).toBe(status)
    }
  })

  it('never reports stable on a hard-down sequence', () => {
    const state = drive(new Array(20).fill(503))
    expect(state.stable).toBe(false)
    expect(state.consecutiveHealthy).toBe(0)
    expect(state.lastStatus).toBe(503)
  })

  it('recovers stability after a flap between healthy streaks', () => {
    const state = drive([503, 200, 503, 200, 200, 200])
    expect(state.stable).toBe(true)
  })
})
