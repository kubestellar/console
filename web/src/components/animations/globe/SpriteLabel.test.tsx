import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import SpriteLabel from './SpriteLabel'

// jsdom's canvas 2-D context is a stub that returns null unless the
// canvas package is installed; the component must tolerate that (the
// texture simply stays blank) the same way it renders a real label in
// a browser with WebGL.
const has2dContext = () => {
  const canvas = document.createElement('canvas')
  return canvas.getContext('2d') !== null
}

describe('SpriteLabel', () => {
  it('exports SpriteLabel component as default', () => {
    expect(SpriteLabel).toBeDefined()
    expect(typeof SpriteLabel).toBe('function')
  })

  it('renders without crashing for a plain label', () => {
    const { container } = render(<SpriteLabel>KubeStellar</SpriteLabel>)
    expect(container.querySelector('sprite')).not.toBeNull()
  })

  it('applies the outline and fill props without error', () => {
    const { container } = render(
      <SpriteLabel fontSize={0.24} color="#00C2FF" outlineWidth={0.015} outlineColor="#0a0f1c">
        KubeStellar
      </SpriteLabel>,
    )
    expect(container.querySelector('sprite')).not.toBeNull()
  })

  it('wraps a long description to maxWidth without error', () => {
    const { container } = render(
      <SpriteLabel fontSize={0.09} maxWidth={2.2} textAlign="center">
        a fairly long cluster description that should wrap onto raster lines
      </SpriteLabel>,
    )
    expect(container.querySelector('sprite')).not.toBeNull()
  })

  it('tolerates a null 2-D context (jsdom without the canvas package)', () => {
    if (has2dContext()) return // real browsers always have one
    const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    try {
      const { container } = render(<SpriteLabel>any</SpriteLabel>)
      expect(container.querySelector('sprite')).not.toBeNull()
    } finally {
      spy.mockRestore()
    }
  })
})
