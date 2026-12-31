import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { createEvent, fireEvent, render, screen } from '@testing-library/react'
import { CopyButton, PodList, TabBar } from '../ReplicaSetDrillDown.parts'
import type { PodInfo } from '../useReplicaSetDrillDown'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (_key: string, fallback?: string) => fallback ?? _key,
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
}))

const samplePods: PodInfo[] = [
  { name: 'api-rs-abc12', status: 'Running', restarts: 0 },
  { name: 'api-rs-def34', status: 'Pending', restarts: 2 },
]

describe('ReplicaSetDrillDown.parts keyboard accessibility', () => {
  describe('PodList', () => {
    it('renders focusable pod buttons with focus-visible ring and activates on Enter and Space', () => {
      const onPodClick = vi.fn()
      render(<PodList pods={samplePods} onPodClick={onPodClick} />)

      const podButton = screen.getByRole('button', { name: /api-rs-abc12/ })
      expect(podButton.tagName).toBe('BUTTON')
      expect(podButton).toHaveAttribute('type', 'button')
      expect(podButton.tabIndex).toBe(0)
      expect(podButton.className).toContain('focus-visible:ring-2')
      expect(podButton.className).toContain('focus-visible:ring-primary')

      const enterEvent = createEvent.keyDown(podButton, { key: 'Enter' })
      fireEvent(podButton, enterEvent)
      expect(enterEvent.defaultPrevented).toBe(true)
      expect(onPodClick).toHaveBeenCalledTimes(1)
      expect(onPodClick).toHaveBeenCalledWith('api-rs-abc12')

      const spaceEvent = createEvent.keyDown(podButton, { key: ' ' })
      fireEvent(podButton, spaceEvent)
      expect(spaceEvent.defaultPrevented).toBe(true)
      expect(onPodClick).toHaveBeenCalledTimes(2)
      expect(onPodClick).toHaveBeenLastCalledWith('api-rs-abc12')

      fireEvent.keyDown(podButton, { key: 'ArrowDown' })
      expect(onPodClick).toHaveBeenCalledTimes(2)
    })

    it('marks decorative pod icons as aria-hidden', () => {
      const { container } = render(<PodList pods={samplePods} onPodClick={vi.fn()} />)
      const svgs = container.querySelectorAll('svg')
      expect(svgs.length).toBeGreaterThan(0)
      svgs.forEach((svg) => {
        expect(svg).toHaveAttribute('aria-hidden', 'true')
      })
    })
  })

  describe('TabBar', () => {
    it('renders focusable tabs with focus-visible ring and activates on Enter and Space', () => {
      const onTabChange = vi.fn()
      render(<TabBar activeTab="overview" onTabChange={onTabChange} />)

      expect(screen.getByRole('tablist')).toBeTruthy()
      const eventsTab = screen.getByRole('tab', { name: /Events/ })
      expect(eventsTab.tagName).toBe('BUTTON')
      expect(eventsTab).toHaveAttribute('type', 'button')
      expect(eventsTab).toHaveAttribute('aria-selected', 'false')
      expect(eventsTab.tabIndex).toBe(0)
      expect(eventsTab.className).toContain('focus-visible:ring-2')

      fireEvent.keyDown(eventsTab, { key: 'Enter' })
      expect(onTabChange).toHaveBeenCalledWith('events')

      const spaceEvent = createEvent.keyDown(eventsTab, { key: ' ' })
      fireEvent(eventsTab, spaceEvent)
      expect(spaceEvent.defaultPrevented).toBe(true)
      expect(onTabChange).toHaveBeenCalledTimes(2)
    })
  })

  describe('CopyButton', () => {
    it('exposes an accessible name, focus-visible ring, and Enter/Space activation', () => {
      const onCopy = vi.fn()
      render(<CopyButton text="kind: ReplicaSet" field="yaml" copiedField={null} onCopy={onCopy} />)

      const copyButton = screen.getByRole('button', { name: 'Copy to clipboard' })
      expect(copyButton).toHaveAttribute('type', 'button')
      expect(copyButton.tabIndex).toBe(0)
      expect(copyButton.className).toContain('focus-visible:ring-2')

      fireEvent.keyDown(copyButton, { key: 'Enter' })
      expect(onCopy).toHaveBeenCalledWith('yaml', 'kind: ReplicaSet')

      const spaceEvent = createEvent.keyDown(copyButton, { key: ' ' })
      fireEvent(copyButton, spaceEvent)
      expect(spaceEvent.defaultPrevented).toBe(true)
      expect(onCopy).toHaveBeenCalledTimes(2)

      const icon = copyButton.querySelector('svg')
      expect(icon).toHaveAttribute('aria-hidden', 'true')
    })
  })
})
