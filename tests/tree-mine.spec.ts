import { expect, test } from '@nuxt/test-utils/playwright'
import type { Locator, Page } from '@playwright/test'
import type { TreeSnapshot, TreeStats } from '../shared/types/gift'
import { api, fakeGitHubServer, signIn } from './support/fake-github'

const server = fakeGitHubServer('tree-mine')
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

const FIRST_LOAD_TIMEOUT = 30_000
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\/(avatars\.githubusercontent\.com|github\.com)\//, route => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
  await page.addInitScript(() => {
    window.__TREE_PERF__ = { frames: [] }
  })
})

function row(presents: Locator, login: string) {
  return presents.locator('.items > li').filter({ has: presents.page().getByText(new RegExp(`^(Present for )?${login}$`)) })
}

function tree(page: Page) {
  return page.getByRole('application', { name: /^Christmas tree with/ })
}

/** Answers the account's changes late, as a slow connection or a cold database would. */
async function slowChanges(page: Page) {
  await page.route('**/api/account/**', async (route) => {
    if (route.request().method() !== 'GET') await new Promise(resolve => setTimeout(resolve, 800))
    await route.fallback()
  })
}

/** Serves the tree as a shared cache would just after a change: as it was before. */
async function staleTree(page: Page) {
  const snapshot = (await api(page, 'GET', '/api/tree')).json as TreeSnapshot
  const stats = (await api(page, 'GET', '/api/tree/stats')).json as TreeStats
  await page.route('**/api/tree', route => route.fulfill({ json: snapshot }))
  await page.route('**/api/tree/stats', route => route.fulfill({ json: stats }))
  return snapshot
}

async function publicGifts(page: Page) {
  return ((await api(page, 'GET', '/api/account/gifts')).json as { id: string, to: { login: string }, pending: boolean }[]).filter(g => !g.pending)
}

/** The tree's label and rebuild count as they were when its first frame was drawn. */
async function firstFrame(page: Page) {
  await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
  return await page.evaluate(() => ({ label: document.querySelector('[role="application"]')!.getAttribute('aria-label'), rebuilds: window.__TREE_PERF__!.rebuilds }))
}

async function stepperTotal(page: Page, total: number) {
  await page.getByRole('main').getByRole('button', { name: 'Find mine' }).click()
  await expect(page.locator('.tree-view__tag').getByRole('group', { name: 'Your gifts' })).toContainText(`1 of ${total}`)
}

test('shows every present placed just before going to the tree, on its first frame and in its counts', async ({ page }) => {
  await signIn(page, 'erin')
  const presents = page.getByRole('region', { name: 'Your presents' })
  await expect(presents.locator('.items > li')).toHaveCount(12, { timeout: FIRST_LOAD_TIMEOUT })
  await slowChanges(page)
  for (let i = 1; i <= 6; i++) {
    await row(presents, `maint-00${i}`).getByRole('button', { name: /^Place under the tree/ }).click()
  }
  await page.getByRole('link', { name: 'merrychristmas.dev, home' }).click()

  expect(await firstFrame(page)).toEqual({ label: 'Christmas tree with 6 presents and 0 ornaments', rebuilds: 1 })
  await expect(page.locator('.home__stats')).toContainText('6 sponsorships in all')
  await stepperTotal(page, 6)
  expect(await publicGifts(page)).toHaveLength(6)
})

test('opens on a present placed a moment ago while a shared cache still serves the tree from before', async ({ page }) => {
  await signIn(page, 'erin')
  const presents = page.getByRole('region', { name: 'Your presents' })
  await expect(presents.locator('.items > li')).toHaveCount(12, { timeout: FIRST_LOAD_TIMEOUT })
  expect((await staleTree(page)).presents).toHaveLength(6)
  for (const login of ['maint-007', 'maint-008']) {
    await row(presents, login).getByRole('button', { name: /^Place under the tree/ }).click()
  }
  const placed = row(presents, 'maint-008')
  await expect(placed.getByRole('link', { name: /^View it/ })).toHaveAttribute('href', /^\/gift\/[0-9a-f]{20}$/)
  await placed.getByRole('link', { name: /^Show it on the tree/ }).click()

  await expect(page.locator('.tree-view__tag')).toContainText('Present for maint-008')
  await expect(tree(page)).toHaveAccessibleName('Christmas tree with 8 presents and 0 ornaments')
  await expect(page.locator('.home__stats')).toContainText('8 sponsorships in all')
  await expect(page.locator('.tree-view__tag').getByRole('group', { name: 'Your gifts' })).toContainText('of 8')
})

test('leaves off a gift just removed or made anonymous while a shared cache still has it, and never draws a pending one', async ({ page }) => {
  await signIn(page, 'erin')
  const presents = page.getByRole('region', { name: 'Your presents' })
  await expect(presents.locator('.items > li')).toHaveCount(12, { timeout: FIRST_LOAD_TIMEOUT })
  const before = await publicGifts(page)
  const switched = before.find(g => g.to.login === 'maint-001')!.id
  const removed = before.find(g => g.to.login === 'maint-002')!.id
  expect((await staleTree(page)).presents).toEqual(expect.arrayContaining([switched, removed]))
  await slowChanges(page)

  const status = page.getByRole('main').getByRole('status').first()
  await row(presents, 'maint-001').getByRole('button', { name: /^Make anonymous/ }).click()
  await row(presents, 'maint-001').getByRole('button', { name: 'Make it anonymous' }).click()
  await expect(status).toHaveText(/^It is anonymous now/)
  await row(presents, 'maint-002').getByRole('button', { name: /^Remove/ }).click()
  await row(presents, 'maint-002').getByRole('button', { name: 'Yes, remove it' }).click()
  await row(presents, 'maint-009').getByRole('checkbox', { name: 'Place anonymously' }).check()
  await row(presents, 'maint-009').getByRole('button', { name: /^Place under the tree/ }).click()
  await page.getByRole('link', { name: 'merrychristmas.dev, home' }).click()

  expect(await firstFrame(page)).toEqual({ label: 'Christmas tree with 6 presents and 0 ornaments', rebuilds: 1 })
  await expect(page.locator('.home__stats')).toContainText('6 sponsorships in all')
  await stepperTotal(page, 6)
  expect(await publicGifts(page)).toHaveLength(6)
  for (const id of [switched, removed]) {
    await page.evaluate(gift => (window as unknown as { useNuxtApp: () => { $router: { push: (to: string) => Promise<void> } } }).useNuxtApp().$router.push(`/?gift=${gift}`), id)
    await expect(page.getByRole('main').getByRole('status').filter({ hasText: 'That gift is not on the tree.' })).toBeVisible()
  }

  await page.reload()
  expect(await firstFrame(page)).toEqual({ label: 'Christmas tree with 6 presents and 0 ornaments', rebuilds: 1 })
})

test('keeps the visitor\'s gift IDs in the browser', async ({ page }) => {
  await signIn(page, 'erin')
  const mine = (await publicGifts(page)).map(g => g.id)
  const carrying: string[] = []
  page.on('request', (request) => {
    if (mine.some(id => request.url().includes(id) || request.postData()?.includes(id))) carrying.push(new URL(request.url()).pathname)
  })
  await page.goto('/')
  await stepperTotal(page, 6)
  for (const path of carrying) expect(path).toMatch(/^\/api\/gifts\/[0-9a-f]{20}$/)
})

test('stops drawing and counting a gift removed in another tab once the tree refreshes', async ({ page }) => {
  await page.addInitScript(() => {
    window.__TREE_REFRESH_MS__ = 400
  })
  await signIn(page, 'dave')
  const [another] = (await api(page, 'GET', '/api/account/sponsorships')).json as { id: string }[]
  expect((await api(page, 'POST', '/api/account/presents', { presents: [{ id: another!.id, anonymous: false }] })).status).toBe(200)
  await signIn(page, 'bob')
  const presents = page.getByRole('region', { name: 'Your presents' })
  await expect(presents.locator('.items > li')).toHaveCount(1, { timeout: FIRST_LOAD_TIMEOUT })
  await row(presents, 'maintainer-one').getByRole('button', { name: /^Place under the tree/ }).click()
  await expect(row(presents, 'maintainer-one').getByRole('link', { name: /^View it/ })).toBeVisible()
  const [gift] = await publicGifts(page)
  const stats = (await api(page, 'GET', '/api/tree/stats')).json as TreeStats
  await page.getByRole('link', { name: 'merrychristmas.dev, home' }).click()
  await expect(tree(page)).toHaveAccessibleName(`Christmas tree with ${stats.presents} presents and ${stats.ornaments} ornaments`)
  await expect(page.locator('.home__stats')).toContainText(new RegExp(`(?<!\\d)${stats.presents} sponsorships? in all`))

  const drawn = await page.evaluate(() => window.__TREE_PERF__!.rebuilds ?? 0)
  expect(await page.evaluate(async id => (await fetch(`/api/account/gifts/${id}`, { method: 'DELETE' })).status, gift!.id)).toBe(204)
  await expect(tree(page)).toHaveAccessibleName(`Christmas tree with ${stats.presents - 1} presents and ${stats.ornaments} ornaments`)
  await expect(page.locator('.home__stats')).toContainText(new RegExp(`(?<!\\d)${stats.presents - 1} sponsorships? in all`))
  // A refreshed tree reaches the canvas after the camera's rest, and ?gift= asks the canvas.
  await expect.poll(() => page.evaluate(() => window.__TREE_PERF__!.rebuilds ?? 0)).toBeGreaterThan(drawn)
  await page.evaluate(id => (window as unknown as { useNuxtApp: () => { $router: { push: (to: string) => Promise<void> } } }).useNuxtApp().$router.push(`/?gift=${id}`), gift!.id)
  await expect(page.getByRole('main').getByRole('status').filter({ hasText: 'That gift is not on the tree.' })).toBeVisible()
})

function goneEntries(page: Page) {
  return page.evaluate(() => Object.fromEntries(Object.keys(sessionStorage).filter(key => key.startsWith('merrychristmas:gone')).map(key => [key, JSON.parse(sessionStorage.getItem(key)!)])))
}

test('reads the gifts taken off the tree only for the account that took them off, and forgets them on signing out', async ({ page }) => {
  await signIn(page, 'alice')
  const presents = page.getByRole('region', { name: 'Your presents' })
  await expect(presents.locator('.items > li')).toHaveCount(3, { timeout: FIRST_LOAD_TIMEOUT })
  const one = row(presents, 'maintainer-one')
  await one.getByRole('checkbox', { name: 'Place anonymously' }).check()
  await one.getByRole('button', { name: /^Place under the tree/ }).click()
  const status = page.getByRole('main').getByRole('status').first()
  await expect(status).toHaveText(/^Placed 1 present under the tree\./)
  const anonymous = (await api(page, 'GET', '/api/account/gifts')).json.find((g: { to: { login: string } }) => g.to.login === 'maintainer-one').id as string
  await one.getByRole('button', { name: /^Make public/ }).click()
  await one.getByRole('button', { name: 'Make it public' }).click()
  await expect(status).toHaveText('It is public now, with a new link.')
  expect(await goneEntries(page)).toEqual({ 'merrychristmas:gone:1001': [[anonymous, false]] })

  await page.getByRole('banner').locator('summary').click()
  await page.getByRole('banner').getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/$/)
  await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
  expect(await goneEntries(page)).toEqual({})

  const [onTree] = (await api(page, 'GET', '/api/tree')).json.presents as string[]
  await signIn(page, 'bob')
  await page.evaluate((id) => {
    for (const key of ['merrychristmas:gone', 'merrychristmas:gone:1001']) sessionStorage.setItem(key, JSON.stringify([[id, false]]))
  }, onTree!)
  const stats = (await api(page, 'GET', '/api/tree/stats')).json as TreeStats
  await page.goto('/')
  await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
  await expect(tree(page)).toHaveAccessibleName(`Christmas tree with ${stats.presents} presents and ${stats.ornaments} ornaments`)
  expect(await goneEntries(page)).toEqual({})
})

async function expectWholeTree(page: Page, stats: TreeStats) {
  expect((await firstFrame(page)).label).toBe(`Christmas tree with ${stats.presents} presents and ${stats.ornaments} ornaments`)
  await expect(page.locator('.home__stats')).toContainText(new RegExp(`(?<!\\d)${stats.presents} sponsorships? in all`))
}

async function expectWholeTreeAfterChange(page: Page) {
  const stats = (await api(page, 'GET', '/api/tree/stats')).json as TreeStats
  await page.getByRole('link', { name: 'merrychristmas.dev, home' }).click()
  await expectWholeTree(page, stats)
  await page.reload()
  await expectWholeTree(page, stats)
}

test('draws a present the visitor removed and then placed again', async ({ page }) => {
  await signIn(page, 'bob')
  const presents = page.getByRole('region', { name: 'Your presents' })
  const one = row(presents, 'maintainer-one')
  await expect(one.getByRole('button', { name: /^Place under the tree/ })).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT })
  await one.getByRole('button', { name: /^Place under the tree/ }).click()
  await expect(one.getByRole('link', { name: /^View it/ })).toBeVisible()
  const [placed] = await publicGifts(page)
  await one.getByRole('button', { name: /^Remove/ }).click()
  await one.getByRole('button', { name: 'Yes, remove it' }).click()
  await one.getByRole('button', { name: /^Place under the tree/ }).click()
  await expect(one.getByRole('link', { name: /^View it/ })).toBeVisible()
  expect((await publicGifts(page)).map(g => g.id)).toEqual([placed!.id])

  await expectWholeTreeAfterChange(page)
})

test('draws a present the visitor made anonymous and then public again', async ({ page }) => {
  await signIn(page, 'alice')
  const presents = page.getByRole('region', { name: 'Your presents' })
  const org = row(presents, 'tiny-org')
  await expect(org.getByRole('button', { name: /^Place under the tree/ })).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT })
  await org.getByRole('button', { name: /^Place under the tree/ }).click()
  await expect(org.getByRole('link', { name: /^View it/ })).toBeVisible()
  const status = page.getByRole('main').getByRole('status').first()
  await org.getByRole('button', { name: /^Make anonymous/ }).click()
  await org.getByRole('button', { name: 'Make it anonymous' }).click()
  await expect(status).toHaveText(/^It is anonymous now/)
  await org.getByRole('button', { name: /^Make public/ }).click()
  await org.getByRole('button', { name: 'Make it public' }).click()
  await expect(status).toHaveText('It is public now, with a new link.')

  await expectWholeTreeAfterChange(page)
})

test('draws a present the visitor removed and then placed again in another tab, once the tree loads', async ({ page }) => {
  await signIn(page, 'erin')
  const presents = page.getByRole('region', { name: 'Your presents' })
  const ten = row(presents, 'maint-010')
  await expect(ten.getByRole('button', { name: /^Place under the tree/ })).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT })
  await ten.getByRole('button', { name: /^Place under the tree/ }).click()
  await expect(ten.getByRole('link', { name: /^View it/ })).toBeVisible()
  await ten.getByRole('button', { name: /^Remove/ }).click()
  await ten.getByRole('button', { name: 'Yes, remove it' }).click()
  await expect(ten.getByRole('button', { name: /^Place under the tree/ })).toBeVisible()
  const sponsorship = ((await api(page, 'GET', '/api/account/sponsorships')).json as { id: string, to: { login: string } }[]).find(s => s.to.login === 'maint-010')!
  expect((await api(page, 'POST', '/api/account/presents', { presents: [{ id: sponsorship.id, anonymous: false }] })).json.placed).toEqual([sponsorship.id])
  const stats = (await api(page, 'GET', '/api/tree/stats')).json as TreeStats

  await page.goto('/')
  await expectWholeTree(page, stats)
})

test('closes the open account menu with Escape and keeps the pinned tag', async ({ page }) => {
  type AccountGift = { id: string, pending: boolean }
  await signIn(page, 'alice')
  let gifts = (await api(page, 'GET', '/api/account/gifts')).json as AccountGift[]
  if (!gifts.some(g => !g.pending)) {
    const sponsorships = (await api(page, 'GET', '/api/account/sponsorships')).json as { id: string }[]
    expect((await api(page, 'POST', '/api/account/presents', { presents: sponsorships.map(s => ({ id: s.id, anonymous: false })) })).status).toBe(200)
    gifts = (await api(page, 'GET', '/api/account/gifts')).json as AccountGift[]
  }
  const gift = gifts.find(g => !g.pending)!
  await page.goto(`/?gift=${gift.id}`)
  const tag = page.locator('.tree-view__tag')
  await expect(tag.getByRole('link', { name: 'Open this gift\'s page' })).toHaveCount(1, { timeout: FIRST_LOAD_TIMEOUT })

  await page.locator('#account-controls summary').focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('#account-controls').getByRole('link', { name: 'Your gifts' })).toBeVisible()
  await page.keyboard.press('Escape')
  expect(await page.locator('#account-controls details').evaluate(menu => (menu as HTMLDetailsElement).open), 'the menu closed').toBe(false)
  await expect(page.locator('#account-controls summary'), 'the menu returns the focus to itself').toBeFocused()
  await expect(tag.getByRole('link', { name: 'Open this gift\'s page' }), 'the tag is still pinned').toHaveCount(1)
  await expect(tag).toBeVisible()
})
