import { test, expect, type Page } from '@playwright/test'
import { setupDemoMode } from '../helpers/setup'

const VIEWPORT = { width: 1440, height: 1000 }
const FIXED_TIME = new Date('2026-10-17T12:10:00Z')
const CONTENT_TIMEOUT_MS = 30_000
const CARD_POSITION = { w: 12, h: 8 }

test.use({ viewport: VIEWPORT, locale: 'en-US', timezoneId: 'Europe/Paris' })

async function openHpaCard(page: Page) {
  await page.clock.setFixedTime(FIXED_TIME)
  await setupDemoMode(page)
  await page.route('**/src/**', route => route.continue())
  await page.addInitScript(({ position }) => {
    localStorage.setItem('kc-demo-mode', 'true')
    localStorage.setItem('kubestellar-pods-cards', JSON.stringify([
      { id: 'hpa-status-visual', card_type: 'hpa_status', config: {}, position },
    ]))
  }, { position: CARD_POSITION })
  await page.goto('/pods')
  const card = page.locator('[data-card-type="hpa_status"]')
  await expect(card).toBeVisible({ timeout: CONTENT_TIMEOUT_MS })
  await card.scrollIntoViewIfNeeded()
  return card
}

test('renders and filters HPA scale targets', async ({ page }) => {
  const card = await openHpaCard(page)
  await expect(card.getByText('Deployment/web-frontend', { exact: true })).toBeVisible()
  await expect(card.getByText('Deployment/api-gateway', { exact: true })).toBeVisible()

  await card.getByPlaceholder('Search HPAs...').fill('Deployment/api')
  await expect(card.getByText('Deployment/api-gateway', { exact: true })).toHaveCount(1)
  await expect(card.getByText('Deployment/web-frontend', { exact: true })).toHaveCount(0)
  await expect(card.getByText('api-gateway', { exact: true })).toHaveCount(1)
  await expect(card.getByText('web-frontend', { exact: true })).toHaveCount(0)
  await expect(card).toHaveScreenshot('hpa-status-target-column.png', {
    mask: [card.locator('time'), card.locator('[title*="refresh" i]')],
  })
})
