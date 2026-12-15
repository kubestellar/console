import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { oneDark } from '@codemirror/theme-one-dark'
import { DrasiQueryEditor } from '../DrasiQueryEditor'
import { CODEMIRROR_EDITOR_HEIGHT_PX } from '../DrasiConstants'

// Capture the props DrasiQueryEditor forwards so the test can pin the seam
// without pulling the real CodeMirror bundle into the test run.
const lazyCodeMirrorProps: Array<Record<string, unknown>> = []
vi.mock('../LazyCodeMirror', () => ({
  LazyCodeMirror: (props: Record<string, unknown>) => {
    lazyCodeMirrorProps.push(props)
    return <div data-testid="lazy-codemirror" />
  },
}))

function lastProps(): Record<string, unknown> {
  const props = lazyCodeMirrorProps.at(-1)
  if (!props) throw new Error('LazyCodeMirror was not rendered')
  return props
}

describe('DrasiQueryEditor', () => {
  beforeEach(() => {
    lazyCodeMirrorProps.length = 0
  })

  it('forwards value, onChange and placeholder to LazyCodeMirror', () => {
    const onChange = vi.fn()
    render(
      <DrasiQueryEditor value="MATCH (n) RETURN n" onChange={onChange} placeholder="type a query" />,
    )
    expect(screen.getByTestId('lazy-codemirror')).toBeDefined()
    const props = lastProps()
    expect(props.value).toBe('MATCH (n) RETURN n')
    expect(props.onChange).toBe(onChange)
    expect(props.placeholder).toBe('type a query')
  })

  it('configures the cypher language, one-dark theme and fixed editor height', () => {
    render(
      <DrasiQueryEditor value="" onChange={() => undefined} placeholder="p" />,
    )
    const props = lastProps() as {
      theme: unknown
      extensions: unknown[]
      height: number
      basicSetup: Record<string, boolean>
    }
    expect(props.theme).toEqual(oneDark)
    expect(Array.isArray(props.extensions)).toBe(true)
    expect(props.extensions.length).toBe(1)
    expect(props.height).toBe(CODEMIRROR_EDITOR_HEIGHT_PX)
    expect(props.basicSetup).toEqual({
      lineNumbers: true,
      highlightActiveLine: true,
      foldGutter: false,
      autocompletion: false,
    })
  })
})
