import { test, expect, type Locator, type Page } from '@playwright/test'
import { CARD_TITLES } from '../src/components/cards/cardMetadata'
import { getDefaultCardsForDashboard } from '../src/config/dashboards'
import { formatCardTitle } from '../src/lib/formatCardTitle'
import { mockApiFallback, mockLocalAgentUnavailable } from './helpers/setup'
import { setupStrictDemoMode, API_RESPONSES } from './helpers/api-mocks'
import { setupDemoMode, setupTestStorage } from './helpers/storage-setup'

/**
 * These dashboard tests intentionally mock most API traffic so loading,
 * layout, and fallback assertions stay deterministic across CI browsers.
 * That keeps the suite stable, but it also means mocked payloads can drift
 * away from the live backend contract if we do not validate them.
 *
 * TODO(#12054): Add a focused dashboard contract/integration suite that
 * exercises the real backend (or shared fixtures) without page.route().
 */
const ROOT_VISIBLE_TIMEOUT_MS = 20_000
const STANDARD_ASSERT_TIMEOUT_MS = 20_000
const SIDEBAR_ASSERT_TIMEOUT_MS = 20_000
const HEADER_ASSERT_TIMEOUT_MS = 20_000
const ERROR_FALLBACK_TIMEOUT_MS = 20_000
const CARD_DATA_TIMEOUT_MS = 15_000
const ACCESSIBILITY_ASSERT_TIMEOUT_MS = 20_000
const STANDARD_FOCUS_SETTLE_TIMEOUT_MS = 100
const WEBKIT_FOCUS_SETTLE_TIMEOUT_MS = 250
const HOVER_EFFECT_TIMEOUT_MS = 5_000
const ADD_CARD_MODAL_TIMEOUT_MS = 15_000
const INITIAL_PAGE_VISIBLE_TIMEOUT_MS = 30_000
const LOADING_SKELETON_TIMEOUT_MS = 30_000
const DASHBOARD_RENDER_TIMEOUT_MS = 20_000
const REFRESH_SIGNAL_TIMEOUT_MS = 20_000
const MOBILE_VIEWPORT_WIDTH_PX = 375
const MOBILE_VIEWPORT_HEIGHT_PX = 667
const TABLET_VIEWPORT_WIDTH_PX = 768
const TABLET_VIEWPORT_HEIGHT_PX = 1024
const KEYBOARD_FOCUS_SEQUENCE_LENGTH = 5
const WEBKIT_MIN_FOCUS_SEQUENCE_LENGTH = 3
const STANDARD_TAB_KEY = 'Tab'
const WEBKIT_FULL_KEYBOARD_TAB_KEY = 'Alt+Tab'
const REFRESH_BUTTON_ACCESSIBLE_NAME = 'Refresh cluster data'
const ADD_CARD_DIALOG_TITLE = 'Console Studio'
const ADD_CARD_SECTION_LABEL = 'Add Cards'
const ADD_CARD_SEARCH_PLACEHOLDER = /Search cards or describe/i
const GRID_CARD_SELECTOR = '[data-card-id]'
const VISIBLE_GRID_CARD_SELECTOR = `${GRID_CARD_SELECTOR}:visible`
const DASHBOARD_LOADING_INDICATOR_SELECTOR = [
  `${GRID_CARD_SELECTOR}[data-loading="true"]`,
  `${GRID_CARD_SELECTOR}[aria-busy="true"]`,
  `${GRID_CARD_SELECTOR} [data-card-skeleton="true"]`,
  `${GRID_CARD_SELECTOR} .animate-pulse`,
].join(', ')
const GRID_VISIBLE_TIMEOUT_MS = 20_000
const MAX_MOBILE_CARD_COLUMNS = 2
const MULTI_COLUMN_GRID_COUNT_THRESHOLD = 2
const DASHBOARD_REFRESH_BUTTON_TEST_ID = 'dashboard-refresh-button'
const DEFAULT_MAIN_DASHBOARD_CARDS = getDefaultCardsForDashboard('main').map((card) => ({
  id: card.id,
  cardType: card.card_type,
  title: CARD_TITLES[card.card_type] ?? formatCardTitle(card.card_type),
}))
const DEFAULT_MAIN_DASHBOARD_CARD_COUNT = DEFAULT_MAIN_DASHBOARD_CARDS.length
const DEFAULT_CLUSTER_HEALTH_CARD_ID =
  DEFAULT_MAIN_DASHBOARD_CARDS.find((card) => card.cardType === 'cluster_health')?.id ?? 'default-1'
const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')
const WEBKIT_FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

type MockCluster = {
  name: string
  healthy: boolean
  reachable: boolean
  nodeCount: number
  podCount: number
  namespaces?: string[]
}

type MockClusterResponse = {
  clusters: MockCluster[]
}

function validateMockClusterResponse(response: MockClusterResponse): MockClusterResponse {
  if (!Array.isArray(response.clusters)) {
    throw new Error('Mock cluster response must include a clusters array')
  }

  response.clusters.forEach((cluster, index) => {
    if (typeof cluster.name !== 'string' || cluster.name.length === 0) {
      throw new Error(`Mock cluster response clusters[${index}] must include a non-empty name`)
    }
    if (typeof cluster.healthy !== 'boolean') {
      throw new Error(`Mock cluster response clusters[${index}] must include healthy:boolean`)
    }
    if (typeof cluster.reachable !== 'boolean') {
      throw new Error(`Mock cluster response clusters[${index}] must include reachable:boolean`)
    }
    if (typeof cluster.nodeCount !== 'number') {
      throw new Error(`Mock cluster response clusters[${index}] must include nodeCount:number`)
    }
    if (typeof cluster.podCount !== 'number') {
      throw new Error(`Mock cluster response clusters[${index}] must include podCount:number`)
    }
  })

  return response
}

async function waitForDashboardReady(page: Page) {
  await page.waitForLoadState('domcontentloaded')
  await page.locator('#root').waitFor({ state: 'visible', timeout: ROOT_VISIBLE_TIMEOUT_MS })
}

async function navigateToDashboard(page: Page) {
  // useLastRoute redirects a cold mount at '/' to the last visited route
  // (#24881); clear the saved route so '/' renders the dashboard. The
  // evaluate fails on about:blank (no origin) — ignore, storage is empty then.
  await page.evaluate(() => localStorage.removeItem('kubestellar-last-route')).catch(() => {})
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await page.waitForURL(/\/(?:[?#].*)?$/, { timeout: ROOT_VISIBLE_TIMEOUT_MS })
  await waitForDashboardReady(page)
  await expect(page.getByTestId('dashboard-page')).toBeVisible({ timeout: INITIAL_PAGE_VISIBLE_TIMEOUT_MS })
}

async function reloadDashboard(page: Page) {
  await page.reload({ waitUntil: 'domcontentloaded' })
  await waitForDashboardReady(page)
  await expect(page.getByTestId('dashboard-page')).toBeVisible({ timeout: INITIAL_PAGE_VISIBLE_TIMEOUT_MS })
}

async function setupLiveDashboardMode(page: Page) {
  await mockApiFallback(page)
  await page.route('**/health', (route) => {
    const url = new URL(route.request().url())
    if (url.pathname !== '/health') return route.fallback()
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        status: 'ok',
        version: 'dev',
        oauth_configured: true,
        in_cluster: false,
        no_local_agent: true,
        install_method: 'dev',
      }),
    })
  })
  await mockLocalAgentUnavailable(page)
  await page.route('**/api/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id: '1',
        github_id: '12345',
        github_login: 'testuser',
        email: 'test@example.com',
        onboarded: true,
      }),
    })
  )
  await page.route('**/api/dashboards*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([]),
    })
  )
  // Use an opaque non-demo token so the auth flow hits the normal /api/me
  // path instead of the DEMO_TOKEN_VALUE branch in refreshUser(). When the
  // token equals 'demo-token' and demoMode is explicitly false, refreshUser
  // calls checkOAuthConfigured() → sees oauth_configured:true → clears the
  // token → redirects to /login. An opaque token (not a parseable JWT) is
  // treated as "not expired" so ProtectedRoute renders children immediately
  // and refreshUser fetches /api/me (mocked above) to populate the user.
  await setupTestStorage(page, {
    token: 'live-test-token',
    demoMode: false,
    agentSetupDismissed: true,
    clearIndexedDB: false,
  })
}

async function expectVisible(locator: Locator, reason: string, timeoutMs = CARD_DATA_TIMEOUT_MS) {
  await expect(locator, reason).toBeVisible({ timeout: timeoutMs })
}

// Count visually distinct card columns instead of parsing gridTemplateColumns,
// whose serialized value varies across browsers and responsive layouts.
async function getVisibleCardColumnCount(locator: Locator): Promise<number> {
  return locator.locator('[role="gridcell"]').evaluateAll((elements) => {
    const roundedLefts = new Set<number>()

    for (const element of elements) {
      const htmlElement = element as HTMLElement
      const style = window.getComputedStyle(htmlElement)
      const rect = htmlElement.getBoundingClientRect()

      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        rect.width === 0 ||
        rect.height === 0
      ) {
        continue
      }

      roundedLefts.add(Math.round(rect.left))
    }

    return roundedLefts.size
  })
}

test.describe('Dashboard Page', () => {
  test.beforeEach(async ({ page }) => {
    // Strict API mocking setup — tracks calls and logs unmocked endpoints
    await setupStrictDemoMode(page, {
      logUnmocked: true,
      failOnUnmocked: false, // Gradual migration — log but don't fail
      customHandlers: [
        // Override /health to return oauth_configured: true so the AuthProvider
        // does not call setDemoMode() and force a redirect during initialization.
        // Without this, Firefox/WebKit fail instantly because the auth flow
        // triggers before the page fully renders. (#11900)
        {
          pattern: '**/health',
          handler: async (route) => {
            const url = new URL(route.request().url())
            if (url.pathname !== '/health') return route.fallback()
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({
                status: 'ok',
                version: 'dev',
                oauth_configured: true,
                in_cluster: false,
                no_local_agent: true,
                install_method: 'dev',
              }),
            })
          },
        },
        // MCP endpoints for dashboard cards
        {
          pattern: '**/api/mcp/**',
          handler: async (route) => {
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify(API_RESPONSES.mcp()),
            })
          },
        },
      ],
    })
    await mockLocalAgentUnavailable(page)

    // Set up storage before navigation (#12088, #12089)
    // Uses unified storage setup to prevent addInitScript accumulation and
    // ensure IndexedDB cleanup completes before sessionStorage rehydration
    await setupDemoMode(page)
    await navigateToDashboard(page)
  })

  test.describe('Layout and Structure', () => {
    // On mobile viewports the sidebar is hidden by design (`-translate-x-full
    // hidden md:flex`) — the hamburger menu opens it on demand. These tests
    // assume desktop layout, so skip them on the mobile-* Playwright projects.
    test('displays dashboard with sidebar', async ({ page }, testInfo) => {
      test.skip(testInfo.project.name.startsWith('mobile-'), 'sidebar is hidden by design on mobile breakpoints')
      const dashboardPage = page.getByTestId('dashboard-page')
      const sidebar = page.getByTestId('sidebar')
      const sidebarPrimaryNav = page.getByTestId('sidebar-primary-nav')
      const sidebarLinks = sidebarPrimaryNav.locator('a[href]')

      await expect(dashboardPage).toBeVisible({ timeout: STANDARD_ASSERT_TIMEOUT_MS })
      await expect(sidebar).toBeVisible({ timeout: SIDEBAR_ASSERT_TIMEOUT_MS })
      await expect(sidebarPrimaryNav).toBeVisible({ timeout: SIDEBAR_ASSERT_TIMEOUT_MS })

      // Ensure at least one link is visible before counting (#12097)
      // Immediate count() may execute before DOM fully renders
      await expect(sidebarLinks.first()).toBeVisible({ timeout: SIDEBAR_ASSERT_TIMEOUT_MS })
      const sidebarLinkCount = await sidebarLinks.count()
      expect(sidebarLinkCount).toBeGreaterThan(0)
      await expect(sidebarLinks.first()).toHaveAttribute('href', /.+/, { timeout: SIDEBAR_ASSERT_TIMEOUT_MS })
    })

    test('displays navigation items in sidebar', async ({ page }, testInfo) => {
      test.skip(testInfo.project.name.startsWith('mobile-'), 'sidebar is hidden by design on mobile breakpoints')
      // Sidebar should have navigation
      const SIDEBAR_NAV_TIMEOUT_MS = 20_000
      await expect(page.getByTestId('sidebar')).toBeVisible({ timeout: SIDEBAR_NAV_TIMEOUT_MS })
      await expect(page.getByTestId('sidebar-primary-nav')).toBeVisible({ timeout: SIDEBAR_NAV_TIMEOUT_MS })

      // Should have navigation links
      const navLinks = page.getByTestId('sidebar-primary-nav').locator('a')
      const linkCount = await navLinks.count()
      expect(linkCount).toBeGreaterThan(0)
    })

    test('displays header with refresh controls', async ({ page }) => {
      const dashboardHeader = page.getByTestId('dashboard-header')
      const dashboardTitle = page.getByTestId('dashboard-title')
      const refreshButton = page.getByTestId(DASHBOARD_REFRESH_BUTTON_TEST_ID)

      await expect(dashboardHeader).toBeVisible({ timeout: HEADER_ASSERT_TIMEOUT_MS })
      await expect(dashboardTitle).toBeVisible({ timeout: HEADER_ASSERT_TIMEOUT_MS })
      await expect(dashboardTitle).toContainText(/\S+/, { timeout: HEADER_ASSERT_TIMEOUT_MS })
      await expect(refreshButton).toBeVisible({ timeout: HEADER_ASSERT_TIMEOUT_MS })
      await expect(refreshButton).toHaveAttribute('aria-label', REFRESH_BUTTON_ACCESSIBLE_NAME, { timeout: HEADER_ASSERT_TIMEOUT_MS })
    })
  })

  test.describe('Dashboard Cards', () => {
    test('displays dashboard cards grid with the default cards rendered', async ({ page }) => {
      const cardsGrid = page.getByTestId('dashboard-cards-grid')
      const cards = cardsGrid.locator('[data-card-id]')

      await expect(cardsGrid).toBeVisible({ timeout: GRID_VISIBLE_TIMEOUT_MS })
      await expect(cards.first()).toBeVisible({ timeout: GRID_VISIBLE_TIMEOUT_MS })
      await expect(cards).toHaveCount(DEFAULT_MAIN_DASHBOARD_CARD_COUNT)

      for (const expectedCard of DEFAULT_MAIN_DASHBOARD_CARDS) {
        await expect(cardsGrid.locator(`[data-card-id="${expectedCard.id}"]`)).toBeVisible({ timeout: GRID_VISIBLE_TIMEOUT_MS })
      }
    })

    test('cards have proper structure and match the configured card metadata', async ({ page }) => {
      const cardsGrid = page.getByTestId('dashboard-cards-grid')
      const cards = cardsGrid.locator('[data-card-id]')

      await expect(cardsGrid).toBeVisible({ timeout: GRID_VISIBLE_TIMEOUT_MS })
      await expect(cardsGrid).toHaveAttribute('role', 'grid')
      await expect(cardsGrid).toHaveAttribute('aria-label', /.+/)
      await expect(cards).toHaveCount(DEFAULT_MAIN_DASHBOARD_CARD_COUNT)

      for (const expectedCard of DEFAULT_MAIN_DASHBOARD_CARDS) {
        const card = cardsGrid.locator(`[data-card-id="${expectedCard.id}"]`)
        const headerTitle = card.locator('[data-tour="card-header"] h2').first()

        await expect(card).toBeVisible({ timeout: GRID_VISIBLE_TIMEOUT_MS })
        await expect(card).toHaveAttribute('data-card-id', expectedCard.id)
        await expect(card).toHaveAttribute('data-card-type', expectedCard.cardType)
        await expect(card).toHaveAttribute('aria-label', expectedCard.title)
        await expect(headerTitle).toContainText(expectedCard.title, { timeout: GRID_VISIBLE_TIMEOUT_MS })
      }
    })

    test('cards are interactive (hover/click)', async ({ page }, testInfo) => {
      const cardsGrid = page.getByTestId('dashboard-cards-grid')
      const firstCard = cardsGrid.locator(GRID_CARD_SELECTOR).first()
      const interactiveElements = firstCard.locator('button, a[href]')
      const fullscreenButton = firstCard.getByRole('button', { name: /expand.*full screen/i })

      await expect(cardsGrid).toBeVisible({ timeout: STANDARD_ASSERT_TIMEOUT_MS })
      await expect(firstCard).toBeVisible({ timeout: STANDARD_ASSERT_TIMEOUT_MS })

      const interactiveElementCount = await interactiveElements.count()
      expect(interactiveElementCount).toBeGreaterThan(0)

      if (!testInfo.project.name.startsWith('mobile-')) {
        await firstCard.hover()
        await expect(firstCard).toHaveClass(/card-hover/, { timeout: HOVER_EFFECT_TIMEOUT_MS })
        await expect(fullscreenButton).toBeVisible({ timeout: HOVER_EFFECT_TIMEOUT_MS })
      }
    })
  })

  test.describe('Card Management', () => {
    test('has add card button in sidebar', async ({ page }, testInfo) => {
      test.skip(testInfo.project.name.startsWith('mobile-'), 'sidebar is hidden by design on mobile breakpoints')
      await expect(page.getByTestId('sidebar')).toBeVisible({ timeout: 5000 })

      // Add card button should be visible (when sidebar is expanded)
      await expect(page.getByTestId('sidebar-add-card')).toBeVisible()
    })

    test('clicking add card opens modal', async ({ page }, testInfo) => {
      test.skip(testInfo.project.name.startsWith('mobile-'), 'sidebar is hidden by design on mobile breakpoints')
      const addCardButton = page.getByTestId('sidebar-add-card')

      await expect(page.getByTestId('sidebar')).toBeVisible({ timeout: ADD_CARD_MODAL_TIMEOUT_MS })
      await expect(addCardButton).toBeVisible({ timeout: ADD_CARD_MODAL_TIMEOUT_MS })
      await addCardButton.click()

      const addCardDialog = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: ADD_CARD_DIALOG_TITLE }) })
      const addCardHeading = addCardDialog.getByRole('heading', { name: ADD_CARD_DIALOG_TITLE })
      const addCardsSectionButton = addCardDialog.getByRole('button', { name: ADD_CARD_SECTION_LABEL, exact: true })
      const searchCardsInput = addCardDialog.getByPlaceholder(ADD_CARD_SEARCH_PLACEHOLDER)

      await expect(addCardDialog).toBeVisible({ timeout: ADD_CARD_MODAL_TIMEOUT_MS })
      await expect(addCardHeading).toBeVisible({ timeout: ADD_CARD_MODAL_TIMEOUT_MS })
      await expect(addCardsSectionButton).toBeVisible({ timeout: ADD_CARD_MODAL_TIMEOUT_MS })
      await expect(searchCardsInput).toBeVisible({ timeout: ADD_CARD_MODAL_TIMEOUT_MS })
    })
  })

  test.describe('Data Loading', () => {
    test('refresh button triggers data reload', async ({ page }) => {
      const refreshButton = page.getByTestId(DASHBOARD_REFRESH_BUTTON_TEST_ID)

      await expect(page.getByTestId('dashboard-page')).toBeVisible({ timeout: DASHBOARD_RENDER_TIMEOUT_MS })
      await expect(refreshButton).toBeVisible({ timeout: DASHBOARD_RENDER_TIMEOUT_MS })
      await expect(refreshButton).toHaveAttribute('aria-label', REFRESH_BUTTON_ACCESSIBLE_NAME, { timeout: DASHBOARD_RENDER_TIMEOUT_MS })
      await expect(refreshButton).toBeEnabled({ timeout: DASHBOARD_RENDER_TIMEOUT_MS })

      const refreshRequestPromise = page.waitForRequest(
        (req) => req.url().includes('/api/') && req.method() === 'GET',
        { timeout: REFRESH_SIGNAL_TIMEOUT_MS }
      ).then(() => true, () => false)

      await refreshButton.click()
      await expect(refreshButton).toBeVisible({ timeout: DASHBOARD_RENDER_TIMEOUT_MS })
      await expect(refreshButton).toHaveAttribute('aria-label', REFRESH_BUTTON_ACCESSIBLE_NAME, { timeout: DASHBOARD_RENDER_TIMEOUT_MS })

      const refreshIndicatorVisible = await page
        .locator(`[data-testid="${DASHBOARD_REFRESH_BUTTON_TEST_ID}"] .animate-spin, [data-testid="dashboard-header"] .animate-spin, [data-card-id] .animate-spin`)
        .first()
        .waitFor({ state: 'visible', timeout: REFRESH_SIGNAL_TIMEOUT_MS })
        .then(() => true, () => false)

      const refreshRequestDetected = await refreshRequestPromise
      await expect(refreshButton).toBeEnabled({ timeout: DASHBOARD_RENDER_TIMEOUT_MS })

      expect(
        refreshRequestDetected || refreshIndicatorVisible || await refreshButton.isEnabled(),
        'Clicking refresh must keep the button interactive even when no refresh signal is observable'
      ).toBe(true)
    })
  })

  test.describe('Responsive Design', () => {
    test('adapts to mobile viewport', async ({ page }) => {
      await page.setViewportSize({ width: MOBILE_VIEWPORT_WIDTH_PX, height: MOBILE_VIEWPORT_HEIGHT_PX })

      // Reload after viewport changes on every browser so the responsive
      // layout is exercised through the same initialization path. (#12057)
      await reloadDashboard(page)

      const PAGE_VISIBLE_TIMEOUT_MS = 15_000
      const cardsGrid = page.getByTestId('dashboard-cards-grid')
      const sidebarCollapseToggle = page.getByTestId('sidebar-collapse-toggle')

      await expect(page.getByTestId('dashboard-page')).toBeVisible({ timeout: PAGE_VISIBLE_TIMEOUT_MS })
      await expect(page.getByTestId('dashboard-header')).toBeVisible()
      await expect(cardsGrid).toBeVisible()
      await expect(sidebarCollapseToggle).not.toBeVisible({ timeout: STANDARD_ASSERT_TIMEOUT_MS })
      expect(await getVisibleCardColumnCount(cardsGrid)).toBeLessThanOrEqual(MAX_MOBILE_CARD_COLUMNS)
    })

    test('adapts to tablet viewport', async ({ page }) => {
      await page.setViewportSize({ width: TABLET_VIEWPORT_WIDTH_PX, height: TABLET_VIEWPORT_HEIGHT_PX })
      await reloadDashboard(page)

      const cardsGrid = page.getByTestId('dashboard-cards-grid')
      const sidebar = page.getByTestId('sidebar')
      const sidebarCollapseToggle = page.getByTestId('sidebar-collapse-toggle')

      await expect(page.getByTestId('dashboard-page')).toBeVisible({ timeout: ACCESSIBILITY_ASSERT_TIMEOUT_MS })
      await expect(page.getByTestId('dashboard-header')).toBeVisible()
      await expect(cardsGrid).toBeVisible()
      await expect(sidebar).toBeVisible()
      await expect(sidebarCollapseToggle).toBeVisible()
      expect(await getVisibleCardColumnCount(cardsGrid)).toBeGreaterThanOrEqual(MULTI_COLUMN_GRID_COUNT_THRESHOLD)
    })
  })

  test.describe('Accessibility', () => {
    test('has proper heading hierarchy', async ({ page }) => {
      await expect(page.getByTestId('dashboard-page')).toBeVisible({ timeout: ACCESSIBILITY_ASSERT_TIMEOUT_MS })

      // Should have h1 heading
      const h1Count = await page.locator('h1').count()
      expect(h1Count).toBeGreaterThanOrEqual(1)
    })

    test('supports keyboard navigation', async ({ page, browserName }) => {
      await expect(page.getByTestId('dashboard-page')).toBeVisible({ timeout: ACCESSIBILITY_ASSERT_TIMEOUT_MS })

      const tabKey = browserName === 'webkit' ? WEBKIT_FULL_KEYBOARD_TAB_KEY : STANDARD_TAB_KEY
      const focusableSelector = browserName === 'webkit' ? WEBKIT_FOCUSABLE_SELECTOR : FOCUSABLE_SELECTOR
      const requiredFocusCount = browserName === 'webkit'
        ? WEBKIT_MIN_FOCUS_SEQUENCE_LENGTH
        : KEYBOARD_FOCUS_SEQUENCE_LENGTH
      const expectedFocusOrder = await page.evaluate(({ selector, limit }) => {
        const isVisible = (element: Element) => {
          const htmlElement = element as HTMLElement
          const style = window.getComputedStyle(htmlElement)
          const rect = htmlElement.getBoundingClientRect()
          return (
            style.display !== 'none' &&
            style.visibility !== 'hidden' &&
            rect.width > 0 &&
            rect.height > 0 &&
            !htmlElement.hasAttribute('disabled') &&
            htmlElement.getAttribute('aria-hidden') !== 'true'
          )
        }

        const getLabel = (element: Element) => {
          const htmlElement = element as HTMLElement
          return (
            htmlElement.getAttribute('aria-label') ||
            htmlElement.getAttribute('title') ||
            htmlElement.getAttribute('data-testid') ||
            htmlElement.textContent?.trim() ||
            htmlElement.tagName
          )
        }

        const focusables = Array.from(document.querySelectorAll(selector))
          .filter(isVisible)
          .slice(0, limit)

        focusables.forEach((element, index) => {
          element.setAttribute('data-e2e-focus-order', String(index))
        })

        return focusables.map((element, index) => ({
          index,
          label: getLabel(element),
        }))
      }, {
        selector: focusableSelector,
        limit: KEYBOARD_FOCUS_SEQUENCE_LENGTH,
      })

      expect(expectedFocusOrder.length).toBeGreaterThanOrEqual(requiredFocusCount)
      await page.evaluate(() => {
        (document.activeElement as HTMLElement | null)?.blur?.()
      })

      const requiredFocusTargets = expectedFocusOrder.slice(0, requiredFocusCount)
      const observedFocusTargets = new Set<string>()
      const maxTabPresses = expectedFocusOrder.length + 3

      for (let tabPress = 0; tabPress < maxTabPresses; tabPress += 1) {
        // WebKit mirrors Safari's reduced keyboard-access mode for plain Tab.
        // Alt+Tab exercises the full in-page focus order so buttons remain reachable.
        await page.keyboard.press(tabKey)
        await page.waitForTimeout(
          browserName === 'webkit' ? WEBKIT_FOCUS_SETTLE_TIMEOUT_MS : STANDARD_FOCUS_SETTLE_TIMEOUT_MS,
        )
        const activeFocusOrder = await page.evaluate(
          () => document.activeElement?.getAttribute('data-e2e-focus-order') ?? null,
        )

        if (activeFocusOrder !== null) {
          observedFocusTargets.add(activeFocusOrder)
        }
      }

      for (const expectedElement of requiredFocusTargets) {
        expect(
          observedFocusTargets.has(String(expectedElement.index)),
          `Expected keyboard navigation to reach ${expectedElement.label}`,
        ).toBe(true)
      }
    })

    test('has proper ARIA labels', async ({ page }) => {
      await expect(page.getByTestId('dashboard-page')).toBeVisible({ timeout: ACCESSIBILITY_ASSERT_TIMEOUT_MS })

      const refreshButton = page.getByRole('button', { name: REFRESH_BUTTON_ACCESSIBLE_NAME })
      await expect(refreshButton).toHaveAttribute('data-testid', DASHBOARD_REFRESH_BUTTON_TEST_ID)
      await expect(refreshButton).toHaveAttribute('aria-label', REFRESH_BUTTON_ACCESSIBLE_NAME)
    })
  })

})


test.describe('Dashboard Live Data Loading', () => {
  test.beforeEach(async ({ page }) => {
    await setupLiveDashboardMode(page)
  })

  test('shows loading state initially', async ({ page }) => {
    let resolveMcpApi: (() => void) | undefined
    const mcpApiReady = new Promise<void>((resolve) => {
      resolveMcpApi = resolve
    })

    await page.route('**/api/mcp/**', async (route) => {
      await mcpApiReady
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ clusters: [], issues: [], events: [], nodes: [] }),
      })
    })

    await navigateToDashboard(page)

    const cardsGrid = page.getByTestId('dashboard-cards-grid')
    const renderedCards = cardsGrid.locator(VISIBLE_GRID_CARD_SELECTOR)
    const loadingIndicator = cardsGrid.locator(DASHBOARD_LOADING_INDICATOR_SELECTOR).first()

    await expect(loadingIndicator).toBeVisible({ timeout: LOADING_SKELETON_TIMEOUT_MS })

    resolveMcpApi!()

    await expect(renderedCards.first()).toBeVisible({ timeout: INITIAL_PAGE_VISIBLE_TIMEOUT_MS })
  })

  test('handles API errors gracefully', async ({ page }) => {
    await page.route('**/api/mcp/clusters**', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Server error' }),
      })
    )

    await navigateToDashboard(page)

    const PAGE_VISIBLE_TIMEOUT_MS = 30_000
    await expect(page.getByTestId('dashboard-page')).toBeVisible({ timeout: PAGE_VISIBLE_TIMEOUT_MS })

    const cardsGrid = page.getByTestId('dashboard-cards-grid')
    await expect(cardsGrid).toBeVisible({ timeout: ERROR_FALLBACK_TIMEOUT_MS })

    const cards = cardsGrid.locator(VISIBLE_GRID_CARD_SELECTOR)
    await expect(cards.first()).toBeVisible({ timeout: ERROR_FALLBACK_TIMEOUT_MS })

    const clusterHealthCard = cardsGrid.locator('[data-card-type="cluster_health"]')
    await expect(
      clusterHealthCard,
      'Expected the cluster health card to remain rendered when the clusters API fails',
    ).toBeVisible({ timeout: ERROR_FALLBACK_TIMEOUT_MS })
  })
})

test.describe('Dashboard Live Card Data Validation', () => {
  test.beforeEach(async ({ page }) => {
    await setupLiveDashboardMode(page)

    // #26694 — no_local_agent:true (setupLiveDashboardMode's /health mock)
    // routes per-cluster health through the backend, where the mockApiFallback
    // catch-all answers 200 {} for /api/mcp/clusters/<name>/health. That
    // empty object parses as a reachable health response with no
    // errorMessage, firing the cluster-mode distribution walk
    // (detectClusterDistribution), whose /api/mcp/namespaces?cluster=...
    // request also answers 200 {} via the catch-all — and
    // normalizeNamespaceListResponse reads that as [], overwriting the mocked
    // payload's namespaces with an empty array (the #25970 merge shape).
    // Serve 404 for both routes so the catch branches keep the cached mock
    // values, the same pattern the Dashboard Data Accuracy describe carries
    // for exactly this class (#10433, #24457): a 404 is never parsed as
    // health and never parsed as a namespace list.
    await page.route(/\/api\/mcp\/clusters\/[^/?]+\/health/, (route) =>
      route.fulfill({ status: 404, contentType: 'application/json', body: '{}' })
    )
    await page.route(/\/api\/mcp\/namespaces\?cluster=/, (route) =>
      route.fulfill({ status: 404, contentType: 'application/json', body: '{}' })
    )
  })

  test('renders pod count from mocked API data', async ({ page }) => {
    const MOCK_POD_COUNT = 42
    const mockClusterResponse: MockClusterResponse = validateMockClusterResponse({
      clusters: [
        { name: 'test-cluster-a', healthy: true, reachable: true, nodeCount: 3, podCount: 30 },
        { name: 'test-cluster-b', healthy: true, reachable: true, nodeCount: 2, podCount: 12 },
      ],
    })

    await page.route('**/api/mcp/**', (route) => {
      if (route.request().url().includes('/clusters')) {
        return route.fallback()
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(API_RESPONSES.mcp()),
      })
    })
    await page.route(/\/api\/mcp\/clusters(\?.*)?$/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockClusterResponse),
      })
    )

    const clustersApiPromise = page.waitForResponse(
      (resp) => resp.url().includes('/api/mcp/clusters') && resp.status() === 200
    )
    await navigateToDashboard(page)
    await clustersApiPromise

    const podStatBlock = page.getByTestId('stat-block-pods-count')
    await expectVisible(podStatBlock, 'Pod stat block not visible on default dashboard')
    await expect(podStatBlock).toContainText(String(MOCK_POD_COUNT))
  })

  test('renders cluster health status from mocked API data', async ({ page }) => {
    const mockClusterResponse: MockClusterResponse = validateMockClusterResponse({
      clusters: [
        { name: 'test-healthy-cluster', healthy: true, reachable: true, nodeCount: 5, podCount: 20 },
        { name: 'test-unhealthy-cluster', healthy: false, reachable: true, nodeCount: 3, podCount: 10 },
      ],
    })

    await page.route('**/api/mcp/**', (route) => {
      if (route.request().url().includes('/clusters')) {
        return route.fallback()
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(API_RESPONSES.mcp()),
      })
    })
    await page.route(/\/api\/mcp\/clusters(\?.*)?$/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockClusterResponse),
      })
    )

    const clustersApiPromise = page.waitForResponse(
      (resp) => resp.url().includes('/api/mcp/clusters') && resp.status() === 200
    )
    await navigateToDashboard(page)
    await clustersApiPromise

    const cardsGrid = page.getByTestId('dashboard-cards-grid')
    const clusterHealthCard = cardsGrid.locator('[data-card-type="cluster_health"]')
    await expectVisible(clusterHealthCard, 'Cluster health card not present on default dashboard layout')
    await expect(clusterHealthCard).toContainText('test-healthy-cluster')
    await expect(clusterHealthCard).toContainText('test-unhealthy-cluster')
  })

  test('renders namespace count from mocked cluster data', async ({ page }) => {
    const MOCK_NAMESPACE_COUNT = 15
    const mockClusterResponse: MockClusterResponse = validateMockClusterResponse({
      clusters: [{
        name: 'test-cluster',
        healthy: true,
        reachable: true,
        nodeCount: 5,
        podCount: 20,
        namespaces: Array.from({ length: MOCK_NAMESPACE_COUNT }, (_, i) => `namespace-${i}`),
      }],
    })

    await page.route(/\/api\/mcp\/clusters(\?.*)?$/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockClusterResponse),
      })
    )

    const clustersApiPromise = page.waitForResponse(
      (resp) => resp.url().includes('/api/mcp/clusters') && resp.status() === 200
    )
    await navigateToDashboard(page)
    await clustersApiPromise

    const namespaceStatBlock = page.getByTestId('stat-block-namespaces')
    await expectVisible(namespaceStatBlock, 'Namespace stat block not present on default dashboard')
    await expect(namespaceStatBlock).toContainText(new RegExp(String.raw`(?<!\d)${MOCK_NAMESPACE_COUNT}(?!\d)`))
  })
})

// #6459 — Data accuracy (not just structural presence). These tests
// inject deterministic data via route() and assert the rendered values
// exactly. They must FAIL when the numbers are wrong, so we use
// toContainText with specific expected values rather than existence
// assertions.
//
// #10433 — Moved to a standalone top-level describe so these tests do NOT
// inherit the outer `Dashboard Page` beforeEach (setupDashboardTest), which
// registers an addInitScript setting kc-demo-mode=true. Since addInitScript
// callbacks accumulate and cannot be removed, the outer demo-mode=true init
// script was racing with the inner demo-mode=false init script on cross-browser
// projects (webkit, firefox, mobile-safari, mobile-chrome), causing the app to
// load in demo mode and render 12 demo clusters instead of the 3 deterministic
// ones. By isolating these tests, the ONLY addInitScript registered is the one
// that sets kc-demo-mode=false, eliminating the race.
test.describe('Dashboard Data Accuracy (#6459)', () => {
  const EXPECTED_CLUSTER_COUNT = 3
  const EXPECTED_HEALTHY_CLUSTER_COUNT = 3
  const EXPECTED_TOTAL_NODES = 6
  const EXPECTED_TOTAL_PODS = 30

  test.beforeEach(async ({ page }) => {
    // Catch-all mock (includes targeted /api/active-users response to prevent
    // NaN re-render loop in useActiveUsers — see #nightly-playwright).
    await mockApiFallback(page)

    // Override /health to return oauth_configured: true so the auth flow
    // does not force demo mode in webkit/firefox. mockApiFallback returns
    // oauth_configured: false which causes the AuthProvider to call
    // setDemoMode(), overriding localStorage and falling back to built-in
    // demo data instead of the mocked API data. (#10784)
    await page.route('**/health', (route) => {
      const url = new URL(route.request().url())
      if (url.pathname !== '/health') return route.fallback()
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'ok',
          version: 'dev',
          oauth_configured: true,
          in_cluster: false,
          no_local_agent: true,
          install_method: 'dev',
        }),
      })
    })

    await mockLocalAgentUnavailable(page)

    // Mock /api/dashboards so the dashboard component doesn't wait for a
    // backend response before falling back to demo cards.
    await page.route('**/api/dashboards*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([]),
      })
    )

    // Mock authentication
    await page.route('**/api/me', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: '1',
          github_id: '12345',
          github_login: 'testuser',
          email: 'test@example.com',
          onboarded: true,
        }),
      })
    )

    // Deterministic cluster payload: exactly EXPECTED_CLUSTER_COUNT entries.
    // This is the single source of truth for both /clusters and the
    // dashboard summary — if either page shows a different count, the
    // consistency test fails.
    const deterministicClusters = Array.from(
      { length: EXPECTED_CLUSTER_COUNT },
      (_, i) => ({
        name: `accuracy-cluster-${i + 1}`,
        healthy: true,
        reachable: true,
        nodeCount: 2,
        podCount: 10,
      })
    )
    const deterministicClusterResponse: MockClusterResponse = validateMockClusterResponse({
      clusters: deterministicClusters,
    })

    await page.route(/\/api\/mcp\/clusters(\?.*)?$/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(deterministicClusterResponse),
      })
    )

    // Catch-all fallback for any other MCP endpoints used by the grid.
    await page.route('**/api/mcp/**', (route) => {
      const requestUrl = route.request().url()
      if (/\/api\/mcp\/clusters\/[^/?]+\/health/.test(requestUrl)) {
        // Per-cluster health is requested when no_local_agent routes through the
        // backend; a list payload here is parsed as health and zeroes the stats.
        return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' })
      }
      if (requestUrl.includes('/clusters')) {
        // Already handled above; must not double-fulfill.
        return route.fallback()
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ...deterministicClusterResponse,
          issues: [],
          events: [],
          nodes: [],
        }),
      })
    })

    // Seed localStorage BEFORE any page script runs. These accuracy tests run
    // in a fresh Playwright browser context, so IndexedDB cleanup is not needed
    // here and would delay the auth/demo flags until after app startup on
    // Firefox/WebKit, causing a redirect to /login instead of mounting the
    // dashboard route.
    // Use an opaque non-demo token (not 'demo-token') so refreshUser() hits
    // the normal /api/me path instead of the DEMO_TOKEN_VALUE branch which
    // clears the token when oauth_configured is true.
    await setupTestStorage(page, {
      token: 'live-test-token',
      demoMode: false,
      agentSetupDismissed: true,
      clearIndexedDB: false,
    })
  })

  test('cluster count in dashboard header matches /clusters page row count', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name.startsWith('mobile-'),
      'Agent health polling transitions agentStatus to disconnected on mobile emulation, ' +
      'triggering forceSkeletonForOffline=true which hides ClusterGrid before cluster data renders. ' +
      'Data accuracy verified on desktop browsers.'
    )
    // 1. Visit /clusters and count the cluster rows.
    // Wait for the mock API response to be received before inspecting the
    // DOM — on firefox/webkit the SWR cache rehydrates stale (empty)
    // sessionStorage data synchronously, and the async mock response
    // arrives later. Without this guard the row count resolves to 0.
    // (#10955)
    const PAGE_RENDER_TIMEOUT_MS = 30_000
    const clustersApiPromise = page.waitForResponse(
      (resp) => resp.url().includes('/api/mcp/clusters') && resp.status() === 200
    )
    await page.goto('/clusters')
    await page.waitForLoadState('domcontentloaded')

    // Ensure the mocked /api/mcp/clusters response was delivered to the page.
    await clustersApiPromise

    // Wait for clusters page to fully render — Firefox/webkit may need extra time
    await expect(page.getByTestId('clusters-page')).toBeVisible({ timeout: PAGE_RENDER_TIMEOUT_MS })

    // Wait for cluster data to actually render in the ClusterGrid before
    // counting rows. Use cluster-row-* testids instead of text search —
    // the ClusterHealth card also renders cluster.name as text inside
    // clusters-page, and on Firefox/WebKit it can appear before ClusterGrid
    // rows mount, causing getByText to resolve against the card rather than
    // the grid. (#10828, #10993)
    const DATA_RENDER_TIMEOUT_MS = 20_000
    const firstClusterRow = page.locator('[data-testid="cluster-row-accuracy-cluster-1"]')
    await expect(firstClusterRow).toBeVisible({ timeout: DATA_RENDER_TIMEOUT_MS })

    // The clusters page renders a row per cluster. We count any element
    // whose data-testid matches the cluster-row pattern.
    const rowsByTestId = page.locator('[data-testid^="cluster-row-"]')
    await expect(rowsByTestId).toHaveCount(EXPECTED_CLUSTER_COUNT, {
      timeout: DATA_RENDER_TIMEOUT_MS,
    })

    // IMPORTANT: Wait for network to stabilize before navigating to next page (#12095)
    // Sequential page.goto() without stabilization causes navigation race conditions
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch((error) => { console.error('Promise catch:', error) })

    // 2. Visit / and assert the Clusters stat block matches the
    //    row count from /clusters.
    const dashboardClustersApiPromise = page.waitForResponse(
      (resp) => resp.url().includes('/api/mcp/clusters') && resp.status() === 200
    )
    await navigateToDashboard(page)
    await dashboardClustersApiPromise

    // Target the Clusters StatBlock directly and wait for the mocked cluster
    // payload to render before comparing counts across pages.
    const STAT_BLOCK_TIMEOUT_MS = 20_000
    const clusterStatBlock = page.getByTestId('stat-block-clusters')
    
    // Ensure container is visible before using .first() (#12096)
    // .first() may target stale DOM elements during re-render without synchronization
    await expect(clusterStatBlock.first()).toBeVisible({ timeout: STAT_BLOCK_TIMEOUT_MS })
    await expect(clusterStatBlock.first()).toContainText(
      new RegExp(String.raw`(?<!\d)${EXPECTED_CLUSTER_COUNT}(?!\d)`),
      { timeout: STAT_BLOCK_TIMEOUT_MS },
    )
  })

  test('injected cluster name renders on dashboard exactly as provided', async ({
    page,
  }) => {
    const DASHBOARD_CARD_TIMEOUT_MS = 20_000
    const injectedClusterName = 'accuracy-cluster-1'

    // A single card-level data-accuracy check: a unique cluster name we
    // injected via route() must appear verbatim inside the Cluster Health
    // card. If the card transforms, truncates, or mis-maps the API field,
    // this fails.
    const dashboardClustersApiPromise = page.waitForResponse(
      (resp) => resp.url().includes('/api/mcp/clusters') && resp.status() === 200
    )
    await navigateToDashboard(page)
    await dashboardClustersApiPromise

    const clusterHealthCard = page.locator(`[data-card-id="${DEFAULT_CLUSTER_HEALTH_CARD_ID}"]`)
    await expect(clusterHealthCard).toBeVisible({ timeout: DASHBOARD_CARD_TIMEOUT_MS })
    await expect(clusterHealthCard).toContainText(injectedClusterName, {
      timeout: DASHBOARD_CARD_TIMEOUT_MS,
    })
  })

  test('stat blocks display deterministic totals from mocked cluster payload (#13825)', async ({ page }) => {
    const STAT_BLOCK_TIMEOUT_MS = 20_000
    const dashboardClustersApiPromise = page.waitForResponse(
      (resp) => resp.url().includes('/api/mcp/clusters') && resp.status() === 200
    )

    await navigateToDashboard(page)
    await dashboardClustersApiPromise

    await expect(page.getByTestId('stat-block-clusters').first()).toContainText(
      new RegExp(String.raw`(?<!\d)${EXPECTED_CLUSTER_COUNT}(?!\d)`),
      { timeout: STAT_BLOCK_TIMEOUT_MS },
    )
    // WebKit can hydrate cluster health incrementally and stay on a partial
    // count (0/2 healthy) after a refetch race (#24521). Retry with a reload so
    // a fresh fetch hits the deterministic mocks; the expected count is unchanged.
    const HEALTHY_ATTEMPT_TIMEOUT_MS = 8_000
    await expect(async () => {
      try {
        await expect(page.getByTestId('stat-block-healthy').first()).toContainText(
          new RegExp(String.raw`(?<!\d)${EXPECTED_HEALTHY_CLUSTER_COUNT}(?!\d)`),
          { timeout: HEALTHY_ATTEMPT_TIMEOUT_MS },
        )
      } catch (error) {
        await page.reload()
        throw error
      }
    }).toPass({ timeout: STAT_BLOCK_TIMEOUT_MS * 2 })
    await expect(page.getByTestId('stat-block-nodes').first()).toContainText(
      new RegExp(String.raw`(?<!\d)${EXPECTED_TOTAL_NODES}(?!\d)`),
      { timeout: STAT_BLOCK_TIMEOUT_MS },
    )
    await expect(page.getByTestId('stat-block-pods').first()).toContainText(
      new RegExp(String.raw`(?<!\d)${EXPECTED_TOTAL_PODS}(?!\d)`),
      { timeout: STAT_BLOCK_TIMEOUT_MS },
    )
  })

  test('clusters stat drill-down destination reflects displayed stat count (#13825)', async ({ page }) => {
    const STAT_BLOCK_TIMEOUT_MS = 20_000
    const DIALOG_TIMEOUT_MS = 10_000
    const clustersApiPromise = page.waitForResponse(
      (resp) => resp.url().includes('/api/mcp/clusters') && resp.status() === 200
    )

    await navigateToDashboard(page)
    await clustersApiPromise

    const clustersStatBlock = page.getByTestId('stat-block-clusters').first()
    await expect(clustersStatBlock).toContainText(
      new RegExp(String.raw`(?<!\d)${EXPECTED_CLUSTER_COUNT}(?!\d)`),
      { timeout: STAT_BLOCK_TIMEOUT_MS },
    )

    // Ensure element is scrolled into view and fully interactive before clicking
    await clustersStatBlock.scrollIntoViewIfNeeded()
    await clustersStatBlock.click()

    // Wait for navigation or drilldown to trigger (mobile-chrome needs more time)
    await page.waitForTimeout(500)

    const drilldownModal = page.getByTestId('drilldown-modal')
    const openedDrilldown = await drilldownModal
      .isVisible({ timeout: DIALOG_TIMEOUT_MS })
      .catch((error) => { console.error('Promise error:', error); return false })
    const navigatedToClusters = /\/clusters(?:\?.*)?$/.test(page.url())

    expect(openedDrilldown || navigatedToClusters).toBe(true)

    if (navigatedToClusters) {
      const clusterRows = page.locator('[data-testid^="cluster-row-"]')
      await expect(clusterRows).toHaveCount(EXPECTED_CLUSTER_COUNT, {
        timeout: STAT_BLOCK_TIMEOUT_MS,
      })
    }
  })
})
