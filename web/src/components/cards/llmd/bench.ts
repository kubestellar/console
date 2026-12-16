/**
 * LLM-d benchmark dashboard family entry (issue #25883).
 *
 * The registry loads this family through its own dynamic import so the
 * benchmark cards' subtree forms one async chunk, separate from the
 * monitoring family in ./monitor. Both families import framer-motion, so
 * the motion modules gain two consumers and materialize as motion-vendor
 * instead of riding along with either family.
 */
export { NightlyE2EStatus } from './NightlyE2EStatus'
export { BenchmarkHero } from './BenchmarkHero'
export { ParetoFrontier } from './ParetoFrontier'
export { HardwareLeaderboard } from './HardwareLeaderboard'
export { LatencyBreakdown } from './LatencyBreakdown'
export { ThroughputComparison } from './ThroughputComparison'
export { PerformanceTimeline } from './PerformanceTimeline'
export { ResourceUtilization } from './ResourceUtilization'
