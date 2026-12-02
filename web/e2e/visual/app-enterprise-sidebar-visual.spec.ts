import { test, expect, type Page } from '@playwright/test'
import { setupDemoMode } from '../helpers/setup'

/**
 * Visual regression tests for the Enterprise portal sidebar active state (#25193).
 *
 * - A parent item (`/enterprise`) is not highlighted next to the nested item
 *   whose route extends it (`/enterprise/hipaa`).
 * - A collapsed group keeps the highlight on its header while it hides the
 *   active item.
 *
 * Run with:
 *   cd web && npx playwright test --config e2e/visual/app-visual.config.ts app-enterprise-sidebar-visual
 *
 * Update baselines after intentional layout changes:
 *   cd web && npx playwright test --config e2e/visual/app-visual.config.ts app-enterprise-sidebar-visual --update-snapshots
 */

const ROOT_VISIBLE_TIMEOUT_MS = 15_000

const DESKTOP_VIEWPORT = { width: 1440, height: 900 }

async function openHipaaPage(page: Page) {
  await setupDemoMode(page)
  await page.goto('/enterprise/hipaa')
  await page.waitForLoadState('domcontentloaded')
  await expect(page.getByTestId('sidebar-healthcare-nav')).toBeVisible({
    timeout: ROOT_VISIBLE_TIMEOUT_MS,
  })
}

test.describe('Enterprise sidebar active state — desktop (1440×900)', () => {
  test.use({ viewport: DESKTOP_VIEWPORT })

  test('highlights the open page only, not the parent Enterprise Home item', async ({ page }) => {
    await openHipaaPage(page)

    const overviewNav = page.getByTestId('sidebar-overview-nav')
    const healthcareNav = page.getByTestId('sidebar-healthcare-nav')
    await expect(healthcareNav.getByRole('link', { name: /HIPAA Compliance/ })).toHaveAttribute('aria-current', 'page')
    await expect(overviewNav.getByRole('link', { name: /Enterprise Home/ })).not.toHaveAttribute('aria-current')

    await expect(overviewNav).toHaveScreenshot('enterprise-sidebar-overview-inactive.png')
    await expect(healthcareNav).toHaveScreenshot('enterprise-sidebar-healthcare-active.png')
  })

  test('keeps the highlight on a collapsed group header that hides the open page', async ({ page }) => {
    await openHipaaPage(page)

    const header = page.getByTestId('sidebar-healthcare-header')
    await header.click()
    await expect(page.getByTestId('sidebar-healthcare-nav')).toHaveCount(0)
    await expect(header).toHaveAttribute('data-active', 'true')

    await expect(header).toHaveScreenshot('enterprise-sidebar-collapsed-group-active.png')
  })
})
