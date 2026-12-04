/**
 * Unit tests for the Sparkline component used in EPPRoutingMetrics' selected
 * node detail panel.
 *
 * Covers: insufficient-data placeholder, default-sized SVG rendering, custom
 * width/height, and the single-point gradient/polyline/circle wiring.
 */

import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { Sparkline } from '../EPPRoutingMetrics.Sparkline'

describe('Sparkline', () => {
  it('renders a placeholder div when fewer than two finite values are provided', () => {
    const { container } = render(<Sparkline data={[5]} color="#ff0000" />)
    const placeholder = container.querySelector('div')
    expect(placeholder).not.toBeNull()
    expect(placeholder).toHaveStyle({ width: '80px', height: '24px' })
    expect(container.querySelector('svg')).toBeNull()
  })

  it('renders a placeholder when all values are non-finite', () => {
    const { container } = render(
      <Sparkline data={[Number.NaN, Number.POSITIVE_INFINITY]} color="#00ff00" />
    )
    expect(container.querySelector('svg')).toBeNull()
    expect(container.querySelector('div')).not.toBeNull()
  })

  it('filters out non-finite values before deciding whether to render', () => {
    const { container } = render(
      <Sparkline data={[Number.NaN, 1, 2, Number.POSITIVE_INFINITY]} color="#0000ff" />
    )
    // Two finite values remain (1, 2), so the SVG path should render.
    expect(container.querySelector('svg')).not.toBeNull()
  })

  it('renders an SVG with default dimensions for valid data', () => {
    const { container } = render(<Sparkline data={[1, 2, 3]} color="#123456" />)
    const svg = container.querySelector('svg')
    expect(svg).not.toBeNull()
    expect(svg).toHaveAttribute('width', '80')
    expect(svg).toHaveAttribute('height', '24')
    expect(container.querySelector('path')).not.toBeNull()
    expect(container.querySelector('polyline')).not.toBeNull()
    expect(container.querySelector('circle')).not.toBeNull()
  })

  it('honors custom width and height', () => {
    const { container } = render(
      <Sparkline data={[4, 8, 2]} color="#abcdef" width={120} height={40} />
    )
    const svg = container.querySelector('svg')
    expect(svg).toHaveAttribute('width', '120')
    expect(svg).toHaveAttribute('height', '40')
  })

  it('handles a flat series (zero range) without dividing by zero', () => {
    const { container } = render(<Sparkline data={[5, 5, 5]} color="#ffffff" />)
    const polyline = container.querySelector('polyline')
    expect(polyline).not.toBeNull()
    const points = polyline?.getAttribute('points') ?? ''
    expect(points.split(' ')).toHaveLength(3)
    // No NaN should leak into the point list.
    expect(points).not.toMatch(/NaN/)
  })

  it('derives the gradient id from the color, stripping the leading #', () => {
    const { container } = render(<Sparkline data={[1, 2]} color="#ff00aa" />)
    const gradient = container.querySelector('linearGradient')
    expect(gradient).toHaveAttribute('id', 'sparkline-fill-ff00aa')
    const path = container.querySelector('path')
    expect(path).toHaveAttribute('fill', 'url(#sparkline-fill-ff00aa)')
  })
})
