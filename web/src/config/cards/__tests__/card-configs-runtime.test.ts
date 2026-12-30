/**
 * Runtime Card Config Tests
 */
import { describe, it, expect } from 'vitest'
import { chaosMeshStatusConfig } from '../chaos-mesh-status'
import { kubeEdgeStatusConfig } from '../kubeedge-status'
import { veleroBackupConfig } from '../velero-backup'
import { karpenterStatusConfig } from '../karpenter-status'
import { victoriaMetricsStatusConfig } from '../victoriametrics-status'

const runtimeCards = [
  { name: 'chaosMeshStatus', config: chaosMeshStatusConfig },
  { name: 'kubeEdgeStatus', config: kubeEdgeStatusConfig },
]

const ecosystemStatusCards = [
  { name: 'veleroBackup', config: veleroBackupConfig },
  { name: 'karpenterStatus', config: karpenterStatusConfig },
  { name: 'victoriaMetricsStatus', config: victoriaMetricsStatusConfig },
]

describe('Runtime card configs', () => {
  it.each(runtimeCards)('$name has valid type, title, category', ({ config }) => {
    expect(config.type).toBeTruthy()
    expect(config.category).toBe('runtime')
  })

  it.each(runtimeCards)('$name has valid content', ({ config }) => {
    expect(config.content).toBeTruthy()
    expect(config.content?.type).toBeTruthy()
  })

  it.each(runtimeCards)('$name has valid dimensions', ({ config }) => {
    expect(config.defaultWidth).toBeGreaterThan(0)
    expect(config.defaultHeight).toBeGreaterThan(0)
  })

  it.each(runtimeCards)('$name has icon and emptyState', ({ config }) => {
    expect(config.icon).toBeTruthy()
    expect(config.emptyState?.title).toBeTruthy()
    expect(config.emptyState?.message).toBeTruthy()
  })
})

describe('CNCF ecosystem status card configs (fifth generation)', () => {
  it.each(ecosystemStatusCards)('$name has valid type, title, category', ({ config }) => {
    expect(config.type).toBeTruthy()
    expect(config.title).toBeTruthy()
    expect(config.category).toBeTruthy()
  })

  it.each(ecosystemStatusCards)('$name has valid content', ({ config }) => {
    expect(config.content).toBeTruthy()
    expect(config.content?.type).toBeTruthy()
  })

  it.each(ecosystemStatusCards)('$name has valid dimensions', ({ config }) => {
    expect(config.defaultWidth).toBeGreaterThan(0)
    expect(config.defaultHeight).toBeGreaterThan(0)
  })

  it.each(ecosystemStatusCards)('$name has icon and emptyState', ({ config }) => {
    expect(config.icon).toBeTruthy()
    expect(config.emptyState?.title).toBeTruthy()
    expect(config.emptyState?.message).toBeTruthy()
  })
})
