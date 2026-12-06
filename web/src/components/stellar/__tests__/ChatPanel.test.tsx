/**
 * Tests for ChatPanel's analytics session contract: ksc_chat_session_started
 * fires once per conversation - on its first user message - and the clear
 * button starts a new conversation. The chat transport itself (localAgentChat
 * and stellarApi) is fully mocked so no network or WebSocket is touched.
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const mockLocalAgentChat = vi.fn()
vi.mock('../../../lib/localAgentChat', () => ({
  localAgentChat: (...args: unknown[]) => mockLocalAgentChat(...args),
}))

vi.mock('../../../services/stellar', () => ({
  stellarApi: {
    ask: vi.fn(),
    executeAction: vi.fn(),
  },
}))

vi.mock('../../../lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/analytics')>()),
  emitChatSessionStarted: vi.fn(),
}))

// Child components render through; only their side effects are inert here.
vi.mock('./MessageBubble', () => ({ MessageBubble: ({ msg }: { msg: { content: string } }) => <div>{msg.content}</div> }))
vi.mock('./ProviderSelector', () => ({ ProviderSelector: () => <div data-testid="provider-selector" /> }))
vi.mock('./ProactiveNudge', () => ({ ProactiveNudge: () => null }))
vi.mock('./CatchUpBanner', () => ({ CatchUpBanner: () => null }))
vi.mock('../../../hooks/useStellar', () => ({
  useStellar: () => ({ catchUp: null }),
}))

import { ChatPanel } from '../ChatPanel'
import { emitChatSessionStarted } from '../../../lib/analytics'

// JSDOM does not implement scrollIntoView — stub it globally for these tests.
Element.prototype.scrollIntoView = vi.fn()

function renderPanel(props: Record<string, unknown> = {}) {
  return render(
    <ChatPanel
      providerSession={null}
      onProviderChange={vi.fn()}
      nudge={null}
      onDismissNudge={vi.fn()}
      catchUp={null}
      onDismissCatchUp={vi.fn()}
      createTask={vi.fn()}
      {...props}
    />,
  )
}

describe('ChatPanel chat-session analytics', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('emits ksc_chat_session_started on the first user message, once', async () => {
    const user = userEvent.setup()
    mockLocalAgentChat.mockImplementation((_prompt: string, opts: { onDone: () => void }) => {
      opts.onDone()
      return Promise.resolve()
    })
    renderPanel({ providerSession: { provider: 'kubectl', isCli: true } })

    const textarea = screen.getByRole('textbox')
    await user.type(textarea, 'first question')
    await user.keyboard('{Enter}')

    await waitFor(() => expect(emitChatSessionStarted).toHaveBeenCalledTimes(1))
    expect(emitChatSessionStarted).toHaveBeenCalledWith('stellar', 'kubectl')

    // Second message in the same conversation: no second event.
    await user.type(textarea, 'second question')
    await user.keyboard('{Enter}')
    await waitFor(() => expect(mockLocalAgentChat).toHaveBeenCalledTimes(2))
    expect(emitChatSessionStarted).toHaveBeenCalledTimes(1)
  })

  it('re-emits after the clear button resets the conversation', async () => {
    const user = userEvent.setup()
    mockLocalAgentChat.mockImplementation((_prompt: string, opts: { onDone: () => void }) => {
      opts.onDone()
      return Promise.resolve()
    })
    renderPanel({ providerSession: { provider: 'kubectl', isCli: true } })

    await user.type(screen.getByRole('textbox'), 'first question')
    await user.keyboard('{Enter}')
    await waitFor(() => expect(emitChatSessionStarted).toHaveBeenCalledTimes(1))

    await user.click(screen.getByRole('button', { name: 'clear' }))

    await user.type(screen.getByRole('textbox'), 'new conversation')
    await user.keyboard('{Enter}')
    await waitFor(() => expect(emitChatSessionStarted).toHaveBeenCalledTimes(2))
    expect(emitChatSessionStarted).toHaveBeenLastCalledWith('stellar', 'kubectl')
  })

  it('names the provider "unknown" when no provider session is set', async () => {
    const user = userEvent.setup()
    const { stellarApi } = await import('../../../services/stellar')
    vi.mocked(stellarApi.ask).mockResolvedValue({
      answer: 'ok',
      model: 'm',
      tokens: 1,
      provider: 'p',
      durationMs: 5,
    })
    renderPanel({ providerSession: null })

    await user.type(screen.getByRole('textbox'), 'hello')
    await user.keyboard('{Enter}')

    await waitFor(() => expect(emitChatSessionStarted).toHaveBeenCalledTimes(1))
    expect(emitChatSessionStarted).toHaveBeenCalledWith('stellar', 'unknown')
  })
})
