import { describe, expect, it } from 'vitest'
import { parseK8sQuantity } from '../k8s'
import { formatK8sMemory } from '../formatters'

describe('parseK8sQuantity', () => {
  it.each([
    ['42', 42],
    ['3.14', 3.14],
    ['500m', 0.5],
    ['2000m', 2],
    ['5k', 5_000],
    ['5K', 5_000],
    ['3M', 3_000_000],
    ['1G', 1_000_000_000],
    ['2T', 2e12],
    ['1P', 1e15],
    ['1E', 1e18],
    ['4Ki', 4 * 1024],
    ['2Mi', 2 * 1024 ** 2],
    ['1.5Gi', 1.5 * 1024 ** 3],
    ['1Ti', 1024 ** 4],
    ['1Pi', 1024 ** 5],
    ['1Ei', 1024 ** 6],
    ['129e6', 129_000_000],
    ['1E3', 1_000],
  ])('reads %s', (value, expected) => {
    expect(parseK8sQuantity(value)).toBe(expected)
  })

  it.each([undefined, '', 'abc'])('returns 0 for %s', value => {
    expect(parseK8sQuantity(value)).toBe(0)
  })

  it('reads m as a thousandth in memory sizes, not as a million', () => {
    expect(formatK8sMemory('4294967296000m')).toBe('4 GB')
  })
})
