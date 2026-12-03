import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page } from '@playwright/test'
import { api, fakeGitHubServer, signIn } from './support/fake-github'

const server = fakeGitHubServer('a11y', { NUXT_TOTALS_ACCOUNT_IDS: '2001' })
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const VIEWPORTS = [{ width: 1280, height: 800 }, { width: 320, height: 640 }]

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\/(avatars\.githubusercontent\.com|github\.com)\//, route => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
})

async function violations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .options({ rules: { 'label-content-name-mismatch': { enabled: true } } })
    .analyze()
  return results.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)
}

function luminance(colour: string) {
  const [r, g, b] = colour.match(/[\d.]+/g)!.slice(0, 3).map(Number).map((v) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

function contrast(a: string, b: string) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light! + 0.05) / (dark! + 0.05)
}

/** Text contrast in the account controls, which axe must be able to work out from their own background. */
async function accountContrast(page: Page) {
  const results = await new AxeBuilder({ page }).include('#account-controls').withRules(['color-contrast']).analyze()
  return {
    passed: results.passes.flatMap(r => r.nodes).length,
    failed: [...results.violations, ...results.incomplete].flatMap(r => r.nodes.map(n => `${r.id}: ${n.target.join(' ')}`)),
  }
}

/**
 * The focused element's ring, and the solid background behind it: the nearest ancestor with one,
 * which for the toggle over the tree is the page.
 */
async function focusRing(page: Page) {
  return await page.evaluate(() => {
    const el = document.activeElement as HTMLElement
    const style = getComputedStyle(el)
    const reach = Number.parseFloat(style.outlineOffset) + Number.parseFloat(style.outlineWidth)
    const r = el.getBoundingClientRect()
    let surface = el.parentElement
    while (surface && !/^rgb\(|rgba\([^)]*, 1\)$/.test(getComputedStyle(surface).backgroundColor)) surface = surface.parentElement
    const box = surface!.getBoundingClientRect()
    const s = { left: box.left + surface!.clientLeft, top: box.top + surface!.clientTop, right: box.left + surface!.clientLeft + surface!.clientWidth, bottom: box.top + surface!.clientTop + surface!.clientHeight }
    return {
      visible: el.matches(':focus-visible') && style.outlineStyle === 'solid' && Number.parseFloat(style.outlineWidth) >= 2,
      inside: r.left - reach >= s.left && r.top - reach >= s.top && r.right + reach <= s.right && r.bottom + reach <= s.bottom,
      own: !!surface!.closest('#account-controls'),
      ring: style.outlineColor,
      background: getComputedStyle(surface!).backgroundColor,
    }
  })
}

async function settle(page: Page, path: string) {
  await page.goto(path)
  await page.waitForLoadState('networkidle')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}

let openGift = ''

test('places gifts to check against', async ({ page }) => {
  await signIn(page, 'alice')
  const sponsorships = (await api(page, 'GET', '/api/account/sponsorships')).json as { id: string, isPrivate: boolean }[]
  await api(page, 'POST', '/api/account/presents', { presents: sponsorships.map(s => ({ id: s.id, anonymous: s.isPrivate })) })
  openGift = ((await api(page, 'GET', '/api/account/gifts')).json as { id: string, pending: boolean }[]).find(g => !g.pending)!.id
  await signIn(page, 'bob')
  expect((await api(page, 'POST', '/api/account/ornaments', { to: 'maintainer-one', message: 'thanks', anonymous: false })).status).toBe(201)
})

for (const viewport of VIEWPORTS) {
  test.describe(`at ${viewport.width} pixels`, () => {
    test.use({ viewport })

    test('every page has no axe violations when signed out', async ({ page }) => {
      const found: string[] = []
      for (const path of ['/', `/?gift=${openGift}`, '/gifts', `/gift/${openGift}`, '/gift/00000000000000000000', '/from/alice', '/no-such-page', '/privacy', '/me', '/discover']) {
        await settle(page, path)
        found.push(...(await violations(page)).map(v => `${path} ${v}`))
      }
      expect(found).toEqual([])
    })

    test('every page has no axe violations when signed in, with the account menu open', async ({ page }) => {
      await signIn(page, 'maintainer-one')
      const found: string[] = []
      for (const path of ['/', `/?gift=${openGift}`, '/gifts', `/gift/${openGift}`, '/from/alice', '/no-such-page', '/privacy', '/me', '/discover']) {
        await settle(page, path)
        if (path === '/me') await expect(page.getByRole('region', { name: 'Totals' })).toBeVisible()
        found.push(...(await violations(page)).map(v => `${path} ${v}`))
      }
      await page.getByRole('banner').locator('summary').click()
      found.push(...(await violations(page)).map(v => `menu ${v}`))
      await settle(page, '/')
      await page.locator('#account-controls summary').click()
      found.push(...(await violations(page)).map(v => `menu on the tree ${v}`))
      await signIn(page, 'alice')
      await settle(page, '/me')
      await expect(page.getByRole('region', { name: 'Your presents' }).locator('.items > li')).toHaveCount(3)
      found.push(...(await violations(page)).map(v => `/me as a sender ${v}`))
      expect(found).toEqual([])
    })

    test('the account controls on the tree have contrast for their text and focus ring, signed in, with the menu open', async ({ page }) => {
      await signIn(page, 'maintainer-one')
      await settle(page, '/')
      await page.waitForFunction(() => document.fonts.status === 'loaded')
      await page.keyboard.press('Tab')
      await page.locator('#account-controls summary').focus()
      const ring = await focusRing(page)
      expect(ring.visible).toBe(true)
      expect(ring.background, 'the ring over the page itself').toBe(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor))
      expect(contrast(ring.ring, ring.background), `${ring.ring} on ${ring.background}`).toBeGreaterThanOrEqual(3)
      const canvas = (await page.locator('.tree-view__canvas').boundingBox())!
      const box = (await page.locator('#account-controls').boundingBox())!
      expect(box.y, 'the controls over the canvas').toBeGreaterThanOrEqual(canvas.y)
      await page.keyboard.press('Enter')
      await expect(page.locator('#account-controls').getByRole('link', { name: 'Your gifts' })).toBeVisible()
      await page.keyboard.press('Tab')
      await expect(page.locator('#account-controls').getByRole('link', { name: 'Your gifts' })).toBeFocused()
      const item = await focusRing(page)
      expect(item).toMatchObject({ visible: true, inside: true, own: true })
      expect(contrast(item.ring, item.background), `${item.ring} on ${item.background}`).toBeGreaterThanOrEqual(3)
      const text = await accountContrast(page)
      expect(text.failed).toEqual([])
      expect(text.passed).toBeGreaterThan(0)
    })
  })
}
