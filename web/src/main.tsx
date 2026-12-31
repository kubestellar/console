import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import App from './App.tsx'
import './index.css'
// Initialize i18n before rendering
import './lib/i18n'
// NOTE: registerHooks is loaded dynamically (below) to split the MCP hooks
// (~300 KB) into a separate chunk that downloads in parallel with the main bundle.
// Register demo data generators for unified demo system
import { registerAllDemoGenerators } from './lib/unified/demo'
registerAllDemoGenerators()
import { initializeCache } from './lib/cache/initializeCache'
// Import dynamic card/stats persistence loaders
import { loadDynamicCards, getAllDynamicCards, loadDynamicStats } from './lib/dynamic-cards'
import { initAnalytics } from './lib/analytics'
import { prefetchTopDashboards } from './lib/dashboardPrefetch'
import { safeSessionGet, safeSessionSet } from './lib/safeLocalStorage'

function BootstrapLoadingScreen() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <div className="text-center">
        <Loader2 className="w-12 h-12 mx-auto mb-4 animate-spin text-primary" aria-hidden="true" />
        <p className="text-sm text-muted-foreground">Loading console…</p>
      </div>
    </div>
  )
}

// ── Chunk load error recovery ─────────────────────────────────────────────
// When a new build is deployed, chunk filenames change (content hashes).
// Browsers with cached HTML reference old chunks that no longer exist.
// Vite fires `vite:preloadError` before React error boundaries see the error.
// Auto-reload once to pick up fresh HTML with correct chunk references.
const CHUNK_RELOAD_KEY = 'chunk-reload-ts'
/** Cooldown between auto-reloads to prevent infinite reload loops on persistent errors */
const CHUNK_RELOAD_COOLDOWN_MS = 5_000
const handlePreloadError = (event: Event) => {
  // A denied storage read degrades to "no cooldown recorded" (the cooldown
  // branch then never triggers) instead of throwing inside the listener.
  const lastReload = safeSessionGet(CHUNK_RELOAD_KEY)
  const now = Date.now()
  if (!lastReload || now - parseInt(lastReload) > CHUNK_RELOAD_COOLDOWN_MS) {
    safeSessionSet(CHUNK_RELOAD_KEY, String(now))
    // Prevent the error from propagating to error boundaries
    event.preventDefault()
    window.location.reload()
  }
}
window.addEventListener('vite:preloadError', handlePreloadError)

// ── Proactive stale-HTML detection ───────────────────────────────────────
// On visibility change (user returns to tab) or periodic interval, fetch
// index.html and compare the app-build-id <meta> tag. If the server has a
// newer build, reload immediately to pick up correct chunk references.
const STALE_CHECK_INTERVAL_MS = 120_000 // check every 2 minutes
/** Timeout for the stale-HTML fetch — keep short to avoid blocking tab restore */
const STALE_CHECK_FETCH_TIMEOUT_MS = 5_000
const STALE_CHECK_KEY = 'stale-check-ts'

function getLocalBuildId(): string | null {
  const meta = document.querySelector('meta[name="app-build-id"]')
  return meta?.getAttribute('content') ?? null
}

async function checkForStaleHtml(): Promise<void> {
  // Throttle: at most once per interval. A denied storage read skips the
  // throttle (checks run) rather than throwing inside the interval handler.
  const lastCheck = safeSessionGet(STALE_CHECK_KEY)
  const now = Date.now()
  if (lastCheck && now - parseInt(lastCheck) < STALE_CHECK_INTERVAL_MS) return
  safeSessionSet(STALE_CHECK_KEY, String(now))

  const localId = getLocalBuildId()
  if (!localId) return // dev mode or missing meta — skip

  try {
    const resp = await fetch('/?_stale_check=' + now, {
      cache: 'no-store',
      headers: { Accept: 'text/html' },
      signal: AbortSignal.timeout(STALE_CHECK_FETCH_TIMEOUT_MS),
    })
    if (!resp.ok) return
    const html = await resp.text()
    const match = html.match(/meta\s+name="app-build-id"\s+content="([^"]+)"/)
    if (match && match[1] !== localId) {
      // Server has a newer build — force reload
      sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now))
      window.location.reload()
    }
  } catch {
    // Network error — skip silently
  }
}

// Check when user returns to the tab (common scenario: deploy happened while tab was backgrounded)
const handleVisibilityChange = () => {
  if (document.visibilityState === 'visible') {
    checkForStaleHtml()
  }
}
document.addEventListener('visibilitychange', handleVisibilityChange)

// Also check on a periodic interval for long-lived tabs
// Store interval ID so the timer is trackable (avoids orphaned-timer lint warnings)
const _staleCheckInterval = setInterval(checkForStaleHtml, STALE_CHECK_INTERVAL_MS)
// Suppress unused-variable warning — the interval intentionally runs for the app lifetime
void _staleCheckInterval

// Clean up the stale-check interval and global listeners during Vite HMR
// so hot reloads don't accumulate orphaned timers or listeners (#12589, #26815).
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    clearInterval(_staleCheckInterval)
    window.removeEventListener('vite:preloadError', handlePreloadError)
    document.removeEventListener('visibilitychange', handleVisibilityChange)
  })
}

// Enable MSW mock service worker in demo mode (Netlify previews)
const enableMocking = async () => {
  // Check env var OR detect Netlify domain (more reliable)
  const isDemoMode = import.meta.env.VITE_DEMO_MODE === 'true' ||
    window.location.hostname.includes('netlify.app')

  if (!isDemoMode) {
    return
  }

  try {
    // Import and start MSW via the dynamically-imported chunk so the
    // mockServiceWorker.js URL string never appears in the index bundle.
    const { startMocking: start } = await import('./mocks/browser')
    await start()
  } catch (error: unknown) {
    // If service worker fails to start (e.g., in some browser contexts),
    // log the error but continue rendering the app without mocking
    console.error('MSW service worker failed to start:', error)
  }
}

const rootElement = document.getElementById('root')!
const root = ReactDOM.createRoot(rootElement)

root.render(<BootstrapLoadingScreen />)

// Render app after mocking is set up (or fails gracefully)
enableMocking()
  .catch((error) => {
    console.error('MSW initialization failed:', error)
  })
  .finally(() => {
    // #25968 — no sync-setup failure may block root.render below: this
    // callback is the last step of bootstrap and nothing else renders the
    // app if it throws, leaving the user on the permanent
    // BootstrapLoadingScreen. Guard the whole body so a denial in any
    // storage read (or any future setup step) logs and falls through to
    // the render instead of bricking the app.
    try {
      // ── Sync setup (fast, must happen before render) ──────────────────
      loadDynamicCards()
      const dynamicCards = getAllDynamicCards()
      loadDynamicStats()
      initAnalytics()

      // ── Render FIRST — don't block on async work ──────────────────────
      root.render(
        <BrowserRouter>
          <App />
        </BrowserRouter>,
      )

      // ── Async setup (runs in background after render) ─────────────────
      // Cache worker init (SQLite or IndexedDB fallback)
      void initializeCache()

      // Register dynamic card types (needs async import for cardRegistry.dynamic;
      // issue #25883: the cardRegistry barrel is already statically imported by
      // the eager dashboard modules, so importing it here was an
      // INEFFECTIVE_DYNAMIC_IMPORT that could never split a chunk - the leaf
      // module carries the same function without the assembler).
      if (dynamicCards.length > 0) {
        import('./components/cards/cardRegistry.dynamic').then(({ registerDynamicCardType }) => {
          dynamicCards.forEach(card => {
            registerDynamicCardType(card.id, card.defaultWidth ?? 6)
          })
        }).catch(() => { /* ignore — dynamic card registration is non-critical */ })
      }

      // Register unified card data hooks (background — ~300 KB chunk)
      import('./lib/unified/registerHooks').catch(() => { /* ignore — hook registration is non-critical */ })

      // #6747 — Validate CARD_INSTALL_MAP keys against the live card registry
      // at startup. The validator already logs a single console.warn listing
      // any dead aliases (typos, cards retired from the registry but still
      // present in the install map). We call it ONCE here from bootstrap so
      // the check actually runs at runtime instead of only in tests. Dev-only
      // so production bundles don't spend cycles on it.
      if (import.meta.env.DEV) {
        Promise.all([
          import('./lib/cards/cardInstallMap'),
          import('./config/cards'),
          import('./components/cards/cardRegistry.dynamic'),
        ])
          .then(([{ validateCardInstallMap }, { getUnifiedCardTypes }, { getRegisteredCardTypes }]) => {
            // #6754 — validateCardInstallMap needs the union of config-based
            // cards (getUnifiedCardTypes, from CARD_CONFIGS) AND component-only
            // registered cards (getRegisteredCardTypes, from CARD_COMPONENTS).
            // Using only config-based types would incorrectly flag component-only
            // cards as install-map entries without a backing card type.
            const knownTypes = Array.from(
              new Set([...getUnifiedCardTypes(), ...getRegisteredCardTypes()]),
            )
            validateCardInstallMap(knownTypes)
          })
          .catch(() => { /* ignore — validation is non-critical diagnostic */ })
      }

      // Prefetch route chunks for the user's top 5 most-visited dashboards.
      // Uses requestIdleCallback to avoid competing with initial render.
      prefetchTopDashboards(window.location.pathname)
    } catch (error) {
      // Defense-in-depth: render the app anyway — a broken analytics or
      // dynamic-card setup must not leave the user on the loading screen.
      console.error('bootstrap failed:', error)
    }
  })
