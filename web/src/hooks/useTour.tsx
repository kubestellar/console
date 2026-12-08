import { createContext, useContext, useReducer, useEffect, useMemo, useCallback, ReactNode } from 'react'
import { useMobile } from './useMobile'
import { SETTINGS_CHANGED_EVENT, SETTINGS_RESTORED_EVENT } from '../lib/settingsSync'
import { emitTourStarted, emitTourCompleted, emitTourSkipped } from '../lib/analytics'
import { STORAGE_KEY_TOUR_COMPLETED } from '../lib/constants/storage'

export interface TourStep {
  id: string
  target: string // CSS selector for the target element
  title: string
  content: string
  placement?: 'top' | 'bottom' | 'left' | 'right'
  highlight?: boolean
}

/**
 * Onboarding tour steps — kept short (6 steps) for high completion rates.
 *
 * The original 13-step tour had very low completion; most users skipped
 * after step 2-3. These 6 steps cover the essential "aha moments":
 *   1. Welcome — what this product is
 *   2. Sidebar — how to navigate 30+ dashboards
 *   3. Dashboard cards — the core interaction model
 *   4. Search — command palette (Cmd+K)
 *   5. Add Cards — the floating + button for adding/managing cards
 *   6. AI Missions — guided multi-step operations
 *
 * All text must be accurate on both console.kubestellar.io (demo mode)
 * and localhost with a live backend.
 */
const TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    target: '[data-tour="navbar"]',
    title: 'Welcome to KubeStellar Console',
    content: 'Your multi-cluster Kubernetes dashboard. Monitor, troubleshoot, and manage clusters across any infrastructure \u2014 let\u2019s take a quick look around.',
    placement: 'bottom',
    highlight: true },
  {
    id: 'sidebar',
    target: '[data-tour="sidebar"]',
    title: 'Navigation',
    content: 'Browse 30+ dashboards organized by topic \u2014 Clusters, Deploy, AI/ML, Security, GitOps, Cost, and more. Drag items to reorder or hide ones you don\u2019t need. Settings and Marketplace are at the bottom.',
    placement: 'right',
    highlight: true },
  {
    id: 'dashboard-cards',
    target: '[data-tour="card-header"]',
    title: 'Dashboard Cards',
    content: 'Cards show cluster data at a glance. Drag to reorder, click the \u22ee menu to configure or resize, and expand any card for detailed drill-downs.',
    placement: 'bottom',
    highlight: true },
  {
    id: 'search',
    target: '[data-tour="search"]',
    title: 'Search & Commands',
    content: 'Press \u2318K (or Ctrl+K) to open the command palette. Search across dashboards, cards, clusters, and missions \u2014 or type a question to get AI-powered answers.',
    placement: 'bottom',
    highlight: true },
  {
    id: 'add-cards',
    target: '[data-tour="fab-button"]',
    title: 'Add & Manage Cards',
    content: 'Click this button to add cards from the catalog, apply dashboard templates, export or import layouts, and customize the sidebar.',
    placement: 'top',
    highlight: true },
  {
    id: 'ai-missions',
    target: '[data-tour="ai-missions-toggle"]',
    title: 'AI Missions',
    content: 'Open the Missions panel for guided multi-step operations \u2014 install platforms, troubleshoot issues, and more. Choose your AI provider in the navbar.',
    placement: 'top',
    highlight: true },
]

interface TourContextValue {
  isActive: boolean
  currentStep: TourStep | null
  currentStepIndex: number
  totalSteps: number
  hasCompletedTour: boolean
  startTour: () => void
  nextStep: () => void
  prevStep: () => void
  skipTour: () => void
  resetTour: () => void
  goToStep: (stepId: string) => void
}

const TourContext = createContext<TourContextValue | null>(null)

// Combine isActive + currentStepIndex + hasCompletedTour into a single reducer
// to prevent consecutive setState calls in nextStep, skipTour, and resetTour.
type TourNavState = { isActive: boolean; currentStepIndex: number; hasCompletedTour: boolean }
type TourNavAction =
  | { type: 'start' }
  | { type: 'next' }
  | { type: 'complete' }
  | { type: 'deactivate'; completed?: boolean }
  | { type: 'goTo'; index: number }
  | { type: 'setCompleted'; completed: boolean }

function tourNavReducer(state: TourNavState, action: TourNavAction): TourNavState {
  switch (action.type) {
    case 'start': return { ...state, isActive: true, currentStepIndex: 0 }
    case 'next': return { ...state, currentStepIndex: state.currentStepIndex + 1 }
    case 'complete': return { ...state, isActive: false, hasCompletedTour: true }
    case 'deactivate': return { ...state, isActive: false, hasCompletedTour: action.completed ?? state.hasCompletedTour }
    case 'goTo': return { ...state, currentStepIndex: action.index }
    case 'setCompleted': return { ...state, hasCompletedTour: action.completed }
    default: return state
  }
}

/** localStorage can throw (private browsing, blocked storage, quota) — never let that break the tour. */
function safeStorage(op: () => string | null | void): string | null {
  try {
    return op() ?? null
  } catch {
    return null
  }
}

export function TourProvider({ children }: { children: ReactNode }) {
  const [{ isActive, currentStepIndex, hasCompletedTour }, dispatchTourNav] = useReducer(
    tourNavReducer,
    { isActive: false, currentStepIndex: 0, hasCompletedTour: true }
  )
  const { isMobile } = useMobile()

  // Check localStorage on mount and when settings are restored from file
  useEffect(() => {
    const readFromStorage = () => {
      const completed = safeStorage(() => localStorage.getItem(STORAGE_KEY_TOUR_COMPLETED))
      dispatchTourNav({ type: 'setCompleted', completed: completed === 'true' })
    }
    readFromStorage()
    window.addEventListener(SETTINGS_RESTORED_EVENT, readFromStorage)
    return () => window.removeEventListener(SETTINGS_RESTORED_EVENT, readFromStorage)
  }, [])

  // Auto-skip tour on mobile - tour is desktop-only.
  // Only depend on isMobile — including isActive in deps causes an infinite
  // render loop on mobile (setState in effect body + value in deps = cycle).
  useEffect(() => {
    if (isMobile) {
      dispatchTourNav({ type: 'deactivate' })
    }
  }, [isMobile])

  const currentStep = isActive ? TOUR_STEPS[currentStepIndex] : null

  const startTour = useCallback(() => {
    // Don't start tour on mobile devices
    if (isMobile) return
    dispatchTourNav({ type: 'start' })
    emitTourStarted()
  }, [isMobile])

  const nextStep = useCallback(() => {
    if (currentStepIndex < TOUR_STEPS.length - 1) {
      dispatchTourNav({ type: 'next' })
    } else {
      // Tour complete — single dispatch batches isActive + hasCompletedTour
      dispatchTourNav({ type: 'complete' })
      safeStorage(() => localStorage.setItem(STORAGE_KEY_TOUR_COMPLETED, 'true'))
      window.dispatchEvent(new Event(SETTINGS_CHANGED_EVENT))
      emitTourCompleted(TOUR_STEPS.length)
    }
  }, [currentStepIndex])

  const prevStep = useCallback(() => {
    if (currentStepIndex > 0) {
      dispatchTourNav({ type: 'goTo', index: currentStepIndex - 1 })
    }
  }, [currentStepIndex])

  const skipTour = useCallback(() => {
    emitTourSkipped(currentStepIndex)
    // Single dispatch batches isActive + hasCompletedTour
    dispatchTourNav({ type: 'deactivate', completed: true })
    safeStorage(() => localStorage.setItem(STORAGE_KEY_TOUR_COMPLETED, 'true'))
    window.dispatchEvent(new Event(SETTINGS_CHANGED_EVENT))
  }, [currentStepIndex])

  const resetTour = useCallback(() => {
    safeStorage(() => localStorage.removeItem(STORAGE_KEY_TOUR_COMPLETED))
    dispatchTourNav({ type: 'setCompleted', completed: false })
    window.dispatchEvent(new Event(SETTINGS_CHANGED_EVENT))
  }, [])

  const goToStep = useCallback((stepId: string) => {
    const index = TOUR_STEPS.findIndex(s => s.id === stepId)
    if (index >= 0) {
      dispatchTourNav({ type: 'goTo', index })
    }
  }, [])

  useEffect(() => {
    if (!isActive) return

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') {
        e.preventDefault()
        nextStep()
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        prevStep()
      } else if (e.key === 'Home') {
        // First tour step (list-navigation convention from the Auto-QA A11y findings)
        e.preventDefault()
        goToStep(TOUR_STEPS[0].id)
      } else if (e.key === 'End') {
        // Last tour step
        e.preventDefault()
        goToStep(TOUR_STEPS[TOUR_STEPS.length - 1].id)
      } else if (e.key === 'Escape') {
        e.preventDefault()
        skipTour()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isActive, nextStep, prevStep, skipTour, goToStep])

  const contextValue = useMemo(() => ({
    isActive,
    currentStep,
    currentStepIndex,
    totalSteps: TOUR_STEPS.length,
    hasCompletedTour,
    startTour,
    nextStep,
    prevStep,
    skipTour,
    resetTour,
    goToStep,
  }), [isActive, currentStep, currentStepIndex, hasCompletedTour, startTour, nextStep, prevStep, skipTour, resetTour, goToStep])

  return (
    <TourContext.Provider value={contextValue}>
      {children}
    </TourContext.Provider>
  )
}

/**
 * Safe fallback for when useTour is called outside TourProvider.
 * This can happen transiently during error-boundary recovery or when a
 * stale chunk re-evaluates outside the provider tree.
 */
const TOUR_FALLBACK: TourContextValue = {
  isActive: false,
  currentStep: null,
  currentStepIndex: 0,
  totalSteps: 0,
  hasCompletedTour: true,
  startTour: () => {},
  nextStep: () => {},
  prevStep: () => {},
  skipTour: () => {},
  resetTour: () => {},
  goToStep: () => {} }

export function useTour() {
  const context = useContext(TourContext)
  if (!context) {
    if (import.meta.env.DEV) {
      console.warn('useTour was called outside TourProvider — returning safe fallback')
    }
    return TOUR_FALLBACK
  }
  return context
}
