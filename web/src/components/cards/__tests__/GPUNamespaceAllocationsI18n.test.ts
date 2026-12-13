/**
 * Pins the rendered plural forms of the GPU Namespace Allocations header.
 *
 * The singular form used to be the plural with its last letter removed, so
 * with one namespace the header read "4 GPUs across 1 n" (#25813). This
 * renders the key through i18next with the real English bundle, so both
 * plural branches are checked as users see them.
 */
import { describe, it, expect } from 'vitest'
import i18next from 'i18next'
import enCards from '../../../locales/en/cards.json'

const KEY = 'gpuNamespaceAllocations.gpusAcrossNamespaces'

async function render(count: number, gpus: number): Promise<string> {
  const i18n = i18next.createInstance()
  await i18n.init({
    lng: 'en',
    resources: { en: { cards: enCards } },
    ns: ['cards'],
    defaultNS: 'cards',
    interpolation: { escapeValue: false },
  })
  return i18n.t(KEY, { gpus, count })
}

describe('GPU Namespace Allocations header plural forms', () => {
  it('reads "namespace" for a single namespace', async () => {
    expect(await render(1, 4)).toBe('4 GPUs across 1 namespace')
  })

  it('keeps the plural form for several namespaces', async () => {
    expect(await render(2, 4)).toBe('4 GPUs across 2 ns')
  })
})
