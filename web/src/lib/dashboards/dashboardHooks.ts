import { useState, useEffect, useRef, SetStateAction } from 'react'
import { loadDashboardCardsFromStorage, saveDashboardCardsToStorage } from './dashboardCardStorage'
import {
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
  DragStartEvent } from '@dnd-kit/core'
import { arrayMove, sortableKeyboardCoordinates } from '@dnd-kit/sortable'
import { dashboardSync } from './dashboardSync'
import { useClusterDefaultCards } from '../consoleConfiguration/clusterDefaults'
import { safeGetItem } from '../utils/localStorage'
import { hasUnifiedCardType as hasUnifiedConfig } from '../../config/cards/cardTypeKeys'
import { isCardTypeRegistered } from '../../components/cards/cardRegistry'
import { DashboardCard, DashboardCardPlacement, NewCardInput } from './types'
import { useDashboardUndoRedo } from '../../hooks/useUndoRedo'
import { setAutoRefreshPaused } from '../cache'
import { POLL_INTERVAL_MS } from '../constants/network'

const DASHBOARD_DEFAULT_REFRESH_MS = 30_000

// Re-export dashboardSync for use in auth context (clear cache on logout)
export { dashboardSync } from './dashboardSync'

// ============================================================================
// useDashboardDnD - Drag and drop hook
// ============================================================================

/**
 * Provides drag and drop functionality for dashboard cards.
 * Extracts the 100% duplicated DnD setup code from all 20 dashboards.
 */
export interface UseDashboardDnDResult {
  /** DnD sensors configuration */
  sensors: ReturnType<typeof useSensors>
  /** Currently dragging item ID */
  activeId: string | null
  /** Data attached to the currently dragged item (from useDraggable) */
  activeDragData: Record<string, unknown> | null
  /** Handle drag start event */
  handleDragStart: (event: DragStartEvent) => void
  /** Handle drag end event */
  handleDragEnd: (event: DragEndEvent) => void
}

export function useDashboardDnD<T extends { id: string }>(
  _items: T[],
  setItems: React.Dispatch<React.SetStateAction<T[]>>
): UseDashboardDnDResult {
  const [activeId, setActiveId] = useState<string | null>(null)
  const [activeDragData, setActiveDragData] = useState<Record<string, unknown> | null>(null)

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 5 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates })
  )

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(event.active.id as string)
    setActiveDragData(event.active.data.current as Record<string, unknown> | null)
  }

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    setActiveId(null)
    setActiveDragData(null)

    if (over && active.id !== over.id) {
      setItems((items) => {
        const oldIndex = items.findIndex((item) => item.id === active.id)
        const newIndex = items.findIndex((item) => item.id === over.id)
        return arrayMove(items, oldIndex, newIndex)
      })
    }
  }

  return {
    sensors,
    activeId,
    activeDragData,
    handleDragStart,
    handleDragEnd }
}

// ============================================================================
// useDashboardCards - Card state management hook
// ============================================================================

/**
 * Provides card CRUD operations and localStorage persistence.
 * Replaces duplicated card management code in all dashboards.
 */
export interface UseDashboardCardsResult {
  /** Current cards */
  cards: DashboardCard[]
  /** Set cards directly */
  setCards: React.Dispatch<React.SetStateAction<DashboardCard[]>>
  /** Add new cards */
  addCards: (cards: NewCardInput[]) => void
  /** Remove a card */
  removeCard: (id: string) => void
  /** Update card configuration */
  configureCard: (id: string, config: Record<string, unknown>) => void
  /** Update card width */
  updateCardWidth: (id: string, width: number) => void
  /** Update card height (#6463) */
  updateCardHeight: (id: string, height: number) => void
  /** Reset to default cards */
  reset: () => void
  /** Whether layout has been customized from defaults */
  isCustomized: boolean
  /** Whether currently syncing with backend */
  isSyncing: boolean
  /** Manually trigger a sync with backend */
  syncWithBackend: () => Promise<void>
  /** Undo last card mutation */
  undo: () => void
  /** Redo last undone mutation */
  redo: () => void
  /** Whether undo is available */
  canUndo: boolean
  /** Whether redo is available */
  canRedo: boolean
}

/** Convert card placements to card instances (shared by the compiled-in
 * default path and the cluster-declared default merge). */
function toCardInstances(placements: DashboardCardPlacement[]): DashboardCard[] {
  return placements.map((card, i) => ({
    id: card.id || `default-${card.type}-${i}`,
    card_type: card.type,
    config: card.config || {},
    title: card.title,
    position: card.position }))
}

export function useDashboardCards(
  storageKey: string,
  defaultCards: DashboardCardPlacement[],
  isActive: boolean = true,
): UseDashboardCardsResult {
  // Convert default placements to card instances
  const defaultCardInstances = toCardInstances(defaultCards)

  // Track if we've done initial sync
  const hasSyncedRef = useRef(false)
  const isInitialLoadRef = useRef(true)

  // Load cards from localStorage initially (fast), then sync with backend
  const [cards, setCards] = useState<DashboardCard[]>(() => {
    const storedCards = loadDashboardCardsFromStorage<DashboardCard>(storageKey, defaultCardInstances)
    // Filter out card types that were removed from the registry (e.g.
    // acmm_balance after #8426). Without this, users who visited
    // before the removal keep a ghost card in their saved layout.
    // Check both UnifiedCardConfig AND the component registry so
    // component-only cards (e.g. benchmark_hero) are not pruned.
    const valid = storedCards.filter(c =>
      hasUnifiedConfig(c.card_type) || isCardTypeRegistered(c.card_type)
    )
    // Ensure every card has a position object (guards against old/corrupt data)
    return valid.map(c => ({
      ...c,
      position: c.position || { w: 4, h: 2 } }))
  })

  const [isSyncing, setIsSyncing] = useState(false)

  // Cluster-declared defaults (GitOps RFC Track 2, #25377): when the backend
  // carries an active ConsoleConfiguration declaration, a fresh browser (no
  // saved layout) starts from the declared default instead of the compiled-in
  // one. A layout the user saved locally always wins — the swap below only
  // fires while the cards are still the untouched compiled-in default, so a
  // user edit, a saved per-browser layout, or a backend per-user sync can
  // never be overwritten by a declaration (contract rule 1: browser-local
  // over declaration).
  const hadStoredLayoutRef = useRef(safeGetItem(storageKey) !== null)
  const declaredDefaultCards = useClusterDefaultCards(storageKey)
  const appliedDeclarationRef = useRef(false)
  const defaultCardInstancesRef = useRef(defaultCardInstances)
  defaultCardInstancesRef.current = defaultCardInstances
  // The baseline isCustomized compares against: the compiled-in defaults,
  // or the declared defaults once a declaration has been applied (so a fresh
  // browser showing the declared layout is not "customized").
  const effectiveDefaultsRef = useRef<DashboardCard[]>(defaultCardInstances)
  useEffect(() => {
    if (appliedDeclarationRef.current || hadStoredLayoutRef.current || !declaredDefaultCards) return
    setCards((prev) => {
      const compiledIn = defaultCardInstancesRef.current
      if (prev.length !== compiledIn.length || prev.some((c, i) => c.card_type !== compiledIn[i].card_type)) {
        return prev
      }
      appliedDeclarationRef.current = true
      const declaredInstances = toCardInstances(declaredDefaultCards)
      effectiveDefaultsRef.current = declaredInstances
      return declaredInstances
    })
  }, [declaredDefaultCards])

  // Compute isCustomized by comparing current card types AND order to defaults (#7255).
  // Previous implementation sorted types before comparing, so pure reorder was invisible.
  const isCustomized = (() => {
    const baseline = effectiveDefaultsRef.current
    if (cards.length !== baseline.length) return true
    // Compare in order — reordering is a customization
    return cards.some((c, i) => c.card_type !== baseline[i].card_type)
  })()

  // On mount, sync with backend if authenticated
  useEffect(() => {
    if (hasSyncedRef.current) return
    hasSyncedRef.current = true

    const syncWithBackend = async () => {
      if (!dashboardSync.isAuthenticated()) return

      setIsSyncing(true)
      try {
        const backendCards = await dashboardSync.fullSync(storageKey)
        // null means fetch failed — leave local state alone.
        // An array (even empty) means backend responded — accept it (#7254).
        if (backendCards !== null) {
          setCards(backendCards)
        }
      } catch (err: unknown) {
        console.error('[useDashboardCards] Backend sync failed:', err)
      } finally {
        setIsSyncing(false)
        isInitialLoadRef.current = false
      }
    }

    syncWithBackend()
  }, [storageKey])

  // Save cards to localStorage and sync to backend when they change
  useEffect(() => {
    // Skip initial load to avoid re-saving what we just loaded
    if (isInitialLoadRef.current) {
      isInitialLoadRef.current = false
      return
    }

    // Always save to localStorage (fast, works offline)
    saveDashboardCardsToStorage(storageKey, cards)

    // Sync to backend (debounced in the sync service)
    dashboardSync.saveCards(storageKey, cards)
  }, [cards, storageKey])

  // Ref to always have current cards for undo/redo without stale closures
  const cardsRef = useRef(cards)
  cardsRef.current = cards

  // Undo/redo support
  const {
    snapshot, undo, redo, canUndo, canRedo } = useDashboardUndoRedo<DashboardCard>(
    (restored) => setCards(restored),
    () => cardsRef.current,
    isActive,
  )

  // Wrapper that snapshots before calling setCards
  const setCardsWithSnapshot = (action: SetStateAction<DashboardCard[]>) => {
    snapshot(cardsRef.current)
    setCards(action)
  }

  // Generate unique ID for new cards
  const generateId = () =>
    `card-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`

  const addCards = (newCards: NewCardInput[]) => {
    // Batch card additions to prevent UI freeze when adding many cards
    const BATCH_SIZE = 5 // Add 5 cards at a time
    const BATCH_DELAY = 50 // 50ms between batches

    const cardsToAdd: DashboardCard[] = newCards.map(card => ({
      id: generateId(),
      card_type: card.type,
      config: card.config || {},
      title: card.title }))

    snapshot(cardsRef.current)

    // If small number of cards, add all at once
    if (cardsToAdd.length <= BATCH_SIZE) {
      setCards(prev => [...cardsToAdd, ...prev])
      return
    }

    // For many cards, add in batches to keep UI responsive
    let currentIndex = 0
    const addBatch = () => {
      const batch = cardsToAdd.slice(currentIndex, currentIndex + BATCH_SIZE)
      if (batch.length === 0) return

      setCards(prev => [...batch, ...prev])
      currentIndex += BATCH_SIZE

      if (currentIndex < cardsToAdd.length) {
        setTimeout(addBatch, BATCH_DELAY)
      }
    }
    addBatch()
  }

  const removeCard = (id: string) => {
    snapshot(cardsRef.current)
    setCards(prev => prev.filter(c => c.id !== id))
  }

  const configureCard = (id: string, config: Record<string, unknown>) => {
    snapshot(cardsRef.current)
    setCards(prev => prev.map(c =>
      c.id === id ? { ...c, config } : c
    ))
  }

  const updateCardWidth = (id: string, width: number) => {
    snapshot(cardsRef.current)
    setCards(prev => prev.map(c =>
      c.id === id
        ? { ...c, position: { ...(c.position || { w: 4, h: 2 }), w: width } }
        : c
    ))
  }

  const updateCardHeight = (id: string, height: number) => {
    snapshot(cardsRef.current)
    setCards(prev => prev.map(c =>
      c.id === id
        ? { ...c, position: { ...(c.position || { w: 4, h: 2 }), h: height } }
        : c
    ))
  }

  const reset = () => {
    snapshot(cardsRef.current)
    setCards(defaultCardInstances)
  }

  // Manual sync with backend
  const syncWithBackend = async () => {
    if (!dashboardSync.isAuthenticated()) return

    setIsSyncing(true)
    try {
      const backendCards = await dashboardSync.fullSync(storageKey)
      // null means fetch failed — leave local state alone.
      // An array (even empty) means backend responded — accept it (#7254).
      if (backendCards !== null) {
        setCards(backendCards)
      }
    } catch (err: unknown) {
      console.error('[useDashboardCards] Backend sync failed:', err)
    } finally {
      setIsSyncing(false)
    }
  }

  return {
    cards,
    setCards: setCardsWithSnapshot,
    addCards,
    removeCard,
    configureCard,
    updateCardWidth,
    updateCardHeight,
    reset,
    isCustomized,
    isSyncing,
    syncWithBackend,
    undo,
    redo,
    canUndo,
    canRedo }
}

// ============================================================================
// useDashboardAutoRefresh - Auto-refresh hook
// ============================================================================

export interface UseDashboardAutoRefreshResult {
  /** Whether auto-refresh is enabled */
  autoRefresh: boolean
  /** Toggle auto-refresh */
  setAutoRefresh: (enabled: boolean) => void
}

export function useDashboardAutoRefresh(
  refreshFn: () => void,
  interval: number = POLL_INTERVAL_MS,
  initialEnabled: boolean = true
): UseDashboardAutoRefreshResult {
  const [autoRefresh, setAutoRefresh] = useState(initialEnabled)

  // Propagate auto-refresh state to global cache layer so card-level
  // cache intervals are also paused when the user unchecks "Auto".
  useEffect(() => {
    setAutoRefreshPaused(!autoRefresh)
    return () => { setAutoRefreshPaused(false) }
  }, [autoRefresh])

  useEffect(() => {
    if (!autoRefresh) return

    const timer = setInterval(refreshFn, interval)
    return () => clearInterval(timer)
  }, [autoRefresh, refreshFn, interval])

  return { autoRefresh, setAutoRefresh }
}

// ============================================================================
// useDashboardModals - Modal state management
// ============================================================================

export interface UseDashboardModalsResult {
  /** Add card modal state */
  showAddCard: boolean
  setShowAddCard: (show: boolean) => void
  /** Templates modal state */
  showTemplates: boolean
  setShowTemplates: (show: boolean) => void
  /** Card being configured */
  configuringCard: DashboardCard | null
  setConfiguringCard: (card: DashboardCard | null) => void
  /** Open configure modal for a card (uses internal ref — no cards param needed) */
  openConfigureCard: (cardId: string) => void
  /** Close configure modal and optionally save */
  closeConfigureCard: () => void
  /** Set the cards ref (called by useDashboard to wire cards without deps) */
  _setCardsRef: (cards: DashboardCard[]) => void
}

export function useDashboardModals(): UseDashboardModalsResult {
  const [showAddCard, setShowAddCard] = useState(false)
  const [showTemplates, setShowTemplates] = useState(false)
  const [configuringCard, setConfiguringCard] = useState<DashboardCard | null>(null)

  // Use a ref so openConfigureCard is stable (no cards in deps)
  const cardsRef = useRef<DashboardCard[]>([])

  const _setCardsRef = (cards: DashboardCard[]) => {
    cardsRef.current = cards
  }

  const openConfigureCard = (cardId: string) => {
    const card = cardsRef.current.find(c => c.id === cardId)
    if (card) setConfiguringCard(card)
  }

  const closeConfigureCard = () => {
    setConfiguringCard(null)
  }

  return {
    showAddCard,
    setShowAddCard,
    showTemplates,
    setShowTemplates,
    configuringCard,
    setConfiguringCard,
    openConfigureCard,
    closeConfigureCard,
    _setCardsRef }
}

// ============================================================================
// useDashboardShowCards - Card visibility state
// ============================================================================

export interface UseDashboardShowCardsResult {
  /** Whether cards section is expanded */
  showCards: boolean
  /** Set cards visibility */
  setShowCards: (show: boolean) => void
  /** Expand cards section */
  expandCards: () => void
  /** Collapse cards section */
  collapseCards: () => void
}

export function useDashboardShowCards(storageKey: string): UseDashboardShowCardsResult {
  const [showCards, setShowCards] = useState(() => {
    try {
      const stored = localStorage.getItem(`${storageKey}-cards-visible`)
      return stored !== 'false'
    } catch {
      return true
    }
  })

  useEffect(() => {
    localStorage.setItem(`${storageKey}-cards-visible`, String(showCards))
  }, [showCards, storageKey])

  const expandCards = () => setShowCards(true)
  const collapseCards = () => setShowCards(false)

  return {
    showCards,
    setShowCards,
    expandCards,
    collapseCards }
}

// ============================================================================
// useDashboard - Combined dashboard hook
// ============================================================================

/**
 * Combined hook that provides all dashboard functionality.
 * This is the main hook for building dashboards.
 */
export interface UseDashboardOptions {
  /** localStorage key for cards */
  storageKey: string
  /** Default card placements */
  defaultCards: DashboardCardPlacement[]
  /** Whether this dashboard instance is currently active/visible */
  isActive?: boolean
  /** Refresh function for auto-refresh */
  onRefresh?: () => void
  /** Auto-refresh interval in ms */
  autoRefreshInterval?: number
}

export interface UseDashboardResult
  extends UseDashboardCardsResult,
    UseDashboardModalsResult,
    UseDashboardShowCardsResult {
  /** DnD state and handlers */
  dnd: UseDashboardDnDResult
  /** Auto-refresh state */
  autoRefresh: boolean
  setAutoRefresh: (enabled: boolean) => void
  /** Whether currently syncing with backend */
  isSyncing: boolean
  /** Manually trigger a sync with backend */
  syncWithBackend: () => Promise<void>
}

export function useDashboard(options: UseDashboardOptions): UseDashboardResult {
  const { storageKey, defaultCards, isActive = true, onRefresh, autoRefreshInterval = DASHBOARD_DEFAULT_REFRESH_MS } = options

  // Card management
  const cardState = useDashboardCards(storageKey, defaultCards, isActive)

  // DnD
  const dnd = useDashboardDnD(cardState.cards, cardState.setCards)

  // Modals
  const modals = useDashboardModals()

  // Keep the modals cards ref in sync so openConfigureCard doesn't need cards as a dep
  modals._setCardsRef(cardState.cards)

  // Card visibility
  const showCardsState = useDashboardShowCards(storageKey)

  // Auto-refresh
  const refreshState = useDashboardAutoRefresh(
    onRefresh || (() => {}),
    autoRefreshInterval
  )

  return {
    ...cardState,
    ...modals,
    ...showCardsState,
    dnd,
    ...refreshState }
}
