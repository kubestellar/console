import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const empty = vi.hoisted(() => ({
  exports: [], imports: [], isLoading: false, isRefreshing: false, isDemoData: false,
  isFailed: false, consecutiveFailures: 0, refetch: () => {} }))
vi.mock('../../../hooks/useServiceExports', () => ({ useServiceExports: () => empty }))
vi.mock('../../../hooks/useServiceImportsCard', () => ({ useServiceImportsCard: () => empty }))
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
  Trans: ({ children }: { children: ReactNode }) => children,
}))

import { ServiceExports } from '../ServiceExports'
import { ServiceImports } from '../ServiceImports'

describe('cards without any data', () => {
  it.each([
    ['ServiceExports', ServiceExports],
    ['ServiceImports', ServiceImports],
  ])('%s does not say that nothing matches', (_name, Card) => {
    render(<MemoryRouter><Card /></MemoryRouter>)
    // The search box shows that the list view has rendered
    expect(screen.getByRole('textbox')).toBeInTheDocument()
    expect(screen.queryByText('common.noMatchingItems')).not.toBeInTheDocument()
  })
})
