import { readFileSync } from 'node:fs'
import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page } from '@playwright/test'
import { api, fakeGitHubServer, signIn } from './support/fake-github'

const server = fakeGitHubServer('me')
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

const FIRST_LOAD_TIMEOUT = 30_000
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

const consoleErrors = new WeakMap<Page, string[]>()

test.afterEach(async ({ page }) => {
  expect(consoleErrors.get(page)).toEqual([])
})

test.beforeEach(async ({ page }) => {
  const errors: string[] = []
  consoleErrors.set(page, errors)
  page.on('console', (message) => {
    if (message.type() === 'error' || /hydration/i.test(message.text())) errors.push(message.text())
  })
  await page.route(/^https:\/\/(avatars\.githubusercontent\.com|github\.com)\//, route => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
  await page.addInitScript(() => {
    const shifts: number[] = []
    Object.assign(window, { __shifts__: shifts })
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number, hadRecentInput: boolean })[]) {
        if (!entry.hadRecentInput) shifts.push(entry.value)
      }
    }).observe({ type: 'layout-shift', buffered: true })
  })
})

async function layoutShift(page: Page) {
  return await page.evaluate(() => (window as unknown as { __shifts__: number[] }).__shifts__.reduce((sum, value) => sum + value, 0))
}

async function scrollTo(page: Page, y: number) {
  await page.evaluate(top => window.scrollTo({ top, behavior: 'instant' }), y)
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(y)
}

test('places a present and an ornament to show', async ({ page }) => {
  await signIn(page, 'alice')
  const sponsorships = (await api(page, 'GET', '/api/account/sponsorships')).json as { id: string, to: { login: string } }[]
  const one = sponsorships.find(s => s.to.login === 'maintainer-one')!
  expect((await api(page, 'POST', '/api/account/presents', { presents: [{ id: one.id, anonymous: false }] })).status).toBe(200)
  expect((await api(page, 'POST', '/api/account/ornaments', { to: 'helper', message: 'thanks', anonymous: false })).status).toBe(201)
})

test('renders gifts from the database on the server and keeps the layout still while sponsorships load', async ({ page }) => {
  await signIn(page, 'alice')
  const html = await (await page.request.get('/me')).text()
  expect(html).toContain('Present for maintainer-one')
  expect(html).toContain('Ornament for helper')
  expect(html).not.toContain('Reading your gifts')

  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/account/sponsorships', async (route) => {
    await held
    await route.continue()
  })
  await page.goto('/me')
  const presents = page.getByRole('region', { name: 'Your presents' })
  await expect(presents.getByRole('list').first()).toHaveAttribute('aria-busy', 'true')
  await expect(presents.getByRole('status')).toHaveText('Loading your sponsorships.')
  await expect(presents.locator('.row-skeleton')).toHaveCount(2)
  release()
  await expect(presents.locator('.items > li')).toHaveCount(3, { timeout: FIRST_LOAD_TIMEOUT })
  await expect(presents.getByRole('status')).toHaveText('')
  await expect(presents.getByRole('list').first()).not.toHaveAttribute('aria-busy', /./)
  expect(await layoutShift(page)).toBeLessThan(0.01)
})

test('does not animate the skeleton under reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await signIn(page, 'alice')
  await page.route('**/api/account/sponsorships', () => new Promise(() => {}))
  await page.goto('/me')
  const block = page.locator('.row-skeleton__block').first()
  await expect(block).toBeVisible()
  expect(await block.evaluate(el => getComputedStyle(el).animationName)).toBe('none')
})

test('restores the scroll position on /me after going back, without moving focus', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 })
  await signIn(page, 'alice')
  const presents = page.getByRole('region', { name: 'Your presents' })
  await expect(presents.locator('.items > li')).toHaveCount(3, { timeout: FIRST_LOAD_TIMEOUT })
  const view = presents.getByRole('link', { name: 'View it Present for maintainer-one' })
  await view.scrollIntoViewIfNeeded()
  const y = await page.evaluate(() => Math.round(window.scrollY))
  expect(y).toBeGreaterThan(100)
  await view.click()
  await expect(page).toHaveURL(/\/gift\/[0-9a-f]{20}$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/me$/)
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(y)
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('H1')
})

test('restores the scroll position on /gifts after going back', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 480 })
  await page.goto('/gifts')
  const link = page.getByRole('link', { name: 'Open this gift\'s page: Ornament for helper', exact: true })
  await link.scrollIntoViewIfNeeded()
  const y = await page.evaluate(() => Math.round(window.scrollY))
  expect(y).toBeGreaterThan(100)
  await link.click()
  await expect(page).toHaveURL(/\/gift\/[0-9a-f]{20}$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/gifts$/)
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(y)
})

test('keeps the scan and restores the scroll position on /discover after going back', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 })
  await signIn(page, 'bob')
  await page.goto('/discover')
  const world = JSON.parse(readFileSync(server.nuxt.env.FAKE_GITHUB_WORLD, 'utf8'))
  await page.getByLabel('Paste the file').fill(world.repos.find((r: { name: string }) => r.name === 'app').files['pnpm-lock.yaml'])
  await page.getByRole('button', { name: 'Read the packages' }).click()
  await page.getByRole('button', { name: 'Scan 3 packages' }).click()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText(/^Scan finished/, { timeout: FIRST_LOAD_TIMEOUT })
  const person = page.getByRole('list', { name: 'People and organisations' }).getByRole('listitem')
    .filter({ has: page.getByRole('link', { name: 'maintainer-two', exact: true }) }).first()
  await person.getByRole('button', { name: 'Hang an ornament for maintainer-two' }).click()
  await person.getByLabel('Merry Christmas, and thank you.').check()
  await person.getByRole('button', { name: 'Hang the ornament' }).click()
  const view = person.getByRole('link', { name: 'View your ornament for maintainer-two' })
  await expect(view).toBeFocused()
  await scrollTo(page, await page.evaluate(() => Math.round(window.scrollY)))
  const y = await page.evaluate(() => Math.round(window.scrollY))
  expect(y).toBeGreaterThan(100)
  await view.click()
  await expect(page).toHaveURL(/\/gift\/[0-9a-f]{20}$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/discover$/)
  await expect(page.getByRole('list', { name: 'People and organisations' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(y)
})

test('keeps every present row in its place while placing, switching and removing', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1400 })
  await page.route('**/api/account/**', async (route) => {
    if (route.request().method() !== 'GET') await new Promise(resolve => setTimeout(resolve, 800))
    await route.fallback()
  })
  await signIn(page, 'alice')
  const presents = page.getByRole('region', { name: 'Your presents' })
  const rows = presents.locator('.items > li')
  await expect(rows).toHaveCount(3, { timeout: FIRST_LOAD_TIMEOUT })
  await expect(presents.locator('.row-skeleton')).toHaveCount(0, { timeout: FIRST_LOAD_TIMEOUT })
  const titles = async () => (await rows.locator('.account-row__title').allTextContents()).map(t => t.trim().replace(/^Present for /, ''))
  const boxes = async () => {
    const out: { y: number, height: number }[] = []
    const scrollY = await page.evaluate(() => window.scrollY)
    for (const row of await rows.all()) {
      const box = (await row.boundingBox())!
      out.push({ y: Math.round(box.y + scrollY), height: Math.round(box.height) })
    }
    return out
  }
  const order = await titles()
  const before = await boxes()
  const shiftBefore = await layoutShift(page)

  const tiny = rows.nth(order.indexOf('tiny-org'))
  await tiny.getByRole('button', { name: /^Place under the tree/ }).click()
  await expect(tiny.getByRole('button', { name: /^Make anonymous/ })).toBeEnabled()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText('Placed 1 present under the tree.')
  expect(await titles()).toEqual(order)
  expect(await boxes()).toEqual(before)

  const one = rows.nth(order.indexOf('maintainer-one'))
  await one.getByRole('button', { name: /^Make anonymous/ }).click()
  await one.getByRole('button', { name: 'Make it anonymous' }).click()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText(/^It is anonymous now/)
  expect(await titles()).toEqual(order)

  await one.getByRole('button', { name: /^Remove/ }).click()
  await one.getByRole('button', { name: 'Yes, remove it' }).click()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText('Removed from the tree.')
  await expect(one.getByRole('button', { name: /^Place under the tree/ })).toBeVisible()
  expect(await titles()).toEqual(order)
  expect(await layoutShift(page) - shiftBefore).toBeLessThan(0.01)
})
