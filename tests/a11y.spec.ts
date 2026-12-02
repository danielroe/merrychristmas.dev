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
      for (const path of ['/', `/?gift=${openGift}`, '/gifts', `/gift/${openGift}`, '/gift/00000000000000000000', '/no-such-page', '/privacy', '/me', '/discover']) {
        await settle(page, path)
        found.push(...(await violations(page)).map(v => `${path} ${v}`))
      }
      expect(found).toEqual([])
    })

    test('every page has no axe violations when signed in, with the account menu open', async ({ page }) => {
      await signIn(page, 'maintainer-one')
      const found: string[] = []
      for (const path of ['/', `/?gift=${openGift}`, '/gifts', `/gift/${openGift}`, '/no-such-page', '/privacy', '/me', '/discover']) {
        await settle(page, path)
        if (path === '/me') await expect(page.getByRole('region', { name: 'Totals' })).toBeVisible()
        found.push(...(await violations(page)).map(v => `${path} ${v}`))
      }
      await page.getByRole('banner').locator('summary').click()
      found.push(...(await violations(page)).map(v => `menu ${v}`))
      await signIn(page, 'alice')
      await settle(page, '/me')
      await expect(page.getByRole('region', { name: 'Your presents' }).locator('.items > li')).toHaveCount(3)
      found.push(...(await violations(page)).map(v => `/me as a sender ${v}`))
      expect(found).toEqual([])
    })
  })
}
