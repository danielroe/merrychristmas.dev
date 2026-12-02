import { expect, test } from '@nuxt/test-utils/playwright'
import type { Locator } from '@playwright/test'
import { api, fakeGitHubServer, signIn } from './support/fake-github'

const server = fakeGitHubServer('placing')
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

const FIRST_LOAD_TIMEOUT = 30_000
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\/(avatars\.githubusercontent\.com|github\.com)\//, route => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
})

function row(presents: Locator, login: string) {
  return presents.locator('.items > li').filter({ has: presents.page().getByText(new RegExp(`^(Present for )?${login}$`)) })
}

test('places rows one after another without waiting, in one or two requests, each with its own choice', async ({ page }) => {
  const bodies: { presents: { id: string, anonymous: boolean }[] }[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/account/presents') bodies.push(request.postDataJSON())
  })
  await signIn(page, 'erin')
  const presents = page.getByRole('region', { name: 'Your presents' })
  await expect(presents.locator('.items > li')).toHaveCount(12, { timeout: FIRST_LOAD_TIMEOUT })
  await row(presents, 'maint-004').getByRole('checkbox', { name: 'Place anonymously' }).check()

  for (let i = 1; i <= 8; i++) {
    await row(presents, `maint-00${i}`).getByRole('button', { name: /^Place under the tree/ }).click()
  }
  for (let i = 1; i <= 8; i++) {
    await expect(row(presents, `maint-00${i}`).getByRole('button', { name: /^Remove/ })).toBeEnabled()
  }
  expect(bodies.length).toBeLessThanOrEqual(2)
  expect(bodies.flatMap(body => body.presents)).toHaveLength(8)
  expect(bodies.flatMap(body => body.presents).filter(p => p.anonymous)).toHaveLength(1)
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText(/^Placed \d presents? under the tree\./)
  await expect(row(presents, 'maint-004').locator('.account-row__tags > li')).toContainText(['Anonymous'])
  const gifts = (await api(page, 'GET', '/api/account/gifts')).json as { to: { login: string } }[]
  expect(gifts.map(g => g.to.login).sort()).toEqual(['maint-001', 'maint-002', 'maint-003', 'maint-004', 'maint-005', 'maint-006', 'maint-007', 'maint-008'])
})

test('offers a present\'s page and its place on the tree only once it has been placed', async ({ page }) => {
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/account/presents', async (route) => {
    await held
    await route.fallback()
  })
  await signIn(page, 'erin')
  const presents = page.getByRole('region', { name: 'Your presents' })
  await expect(presents.locator('.items > li')).toHaveCount(12, { timeout: FIRST_LOAD_TIMEOUT })
  const placing = row(presents, 'maint-011')
  await placing.getByRole('button', { name: /^Place under the tree/ }).click()

  const view = placing.getByRole('button', { name: 'View it Present for maint-011' })
  const tree = placing.getByRole('button', { name: 'Show it on the tree Present for maint-011' })
  await expect(view).toBeDisabled()
  await expect(tree).toBeDisabled()
  await page.waitForRequest(request => request.method() === 'POST' && new URL(request.url()).pathname === '/api/account/presents')
  await expect(placing.getByRole('link')).toHaveCount(0)
  const boxes = [await view.boundingBox(), await tree.boundingBox()]

  release()
  const viewLink = placing.getByRole('link', { name: 'View it Present for maint-011' })
  const treeLink = placing.getByRole('link', { name: 'Show it on the tree Present for maint-011' })
  await expect(viewLink).toHaveAttribute('href', /^\/gift\/[0-9a-f]{20}$/)
  const href = (await viewLink.getAttribute('href'))!
  await expect(treeLink).toHaveAttribute('href', `/?gift=${href.split('/').pop()}`)
  expect([await viewLink.boundingBox(), await treeLink.boundingBox()]).toEqual(boxes)
  expect((await page.request.get(href)).status()).toBe(200)
})

test('draws an anonymous present as the same plain parcel while it is placed and once the server confirms it', async ({ page }) => {
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/account/presents', async (route) => {
    await held
    await route.fallback()
  })
  await signIn(page, 'bob')
  const presents = page.getByRole('region', { name: 'Your presents' })
  await expect(presents.locator('.items > li')).toHaveCount(1, { timeout: FIRST_LOAD_TIMEOUT })
  const placing = row(presents, 'maintainer-one')
  await placing.getByRole('checkbox', { name: 'Place anonymously' }).check()
  await placing.getByRole('button', { name: /^Place under the tree/ }).click()
  await page.waitForRequest(request => request.method() === 'POST' && new URL(request.url()).pathname === '/api/account/presents')

  const art = placing.locator('.account-row__art')
  await expect(art.locator('svg.parcel')).toBeVisible()
  await expect(art.locator('.tree-sprite')).toHaveCount(0)
  const before = { html: await art.innerHTML(), box: await art.locator('svg').boundingBox(), row: await placing.boundingBox() }

  release()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText('Placed 1 present under the tree. It will appear there within a few hours.')
  const gift = ((await api(page, 'GET', '/api/account/gifts')).json as { id: string, to: { login: string }, pending: boolean }[]).find(g => g.to.login === 'maintainer-one')!
  expect(gift.pending).toBe(true)
  await expect(placing.getByRole('button', { name: /^Make public/ })).toBeEnabled()
  await expect(art.locator('.tree-sprite')).toHaveCount(0)
  expect({ html: await art.innerHTML(), box: await art.locator('svg').boundingBox(), row: await placing.boundingBox() }).toEqual(before)
  expect(await placing.innerHTML()).not.toContain(gift.id)

  await page.reload()
  await expect(art.locator('svg.parcel')).toBeVisible()
  await expect(art.locator('.tree-sprite')).toHaveCount(0)
  expect(await placing.innerHTML()).not.toContain(gift.id)
})

test('rolls back only a row the server refuses, and ends a private sponsorship locked anonymous', async ({ page }) => {
  await signIn(page, 'erin')
  const presents = page.getByRole('region', { name: 'Your presents' })
  await expect(presents.locator('.items > li')).toHaveCount(12, { timeout: FIRST_LOAD_TIMEOUT })
  const refusedId = (await api(page, 'GET', '/api/account/sponsorships')).json.find((s: { to: { login: string } }) => s.to.login === 'maint-009').id
  await page.route('**/api/account/presents', async (route) => {
    const body = route.request().postDataJSON() as { presents: { id: string }[] }
    const response = await route.fetch({ postData: JSON.stringify({ presents: body.presents.filter(p => p.id !== refusedId) }) })
    const result = await response.json()
    await route.fulfill({ response, json: { ...result, optedOut: body.presents.some(p => p.id === refusedId) ? [refusedId] : [] } })
  })
  for (const login of ['maint-009', 'maint-010', 'maint-012']) {
    await row(presents, login).getByRole('button', { name: /^Place under the tree/ }).click()
  }
  const refused = row(presents, 'maint-009')
  await expect(refused).toContainText('maint-009 does not take gifts on this tree.')
  await expect(refused.getByRole('button', { name: /^Place under the tree/ })).toBeVisible()
  await expect(row(presents, 'maint-010').getByRole('button', { name: /^Remove/ })).toBeEnabled()
  const locked = row(presents, 'maint-012')
  await expect(locked.getByRole('button', { name: /^Remove/ })).toBeEnabled()
  await expect(locked.locator('.account-row__tags > li')).toContainText(['Anonymous', 'On the tree within a few hours', 'Private on GitHub'])
  await expect(locked.getByRole('button', { name: /^Make public/ })).toHaveCount(0)
  const gifts = (await api(page, 'GET', '/api/account/gifts')).json as { to: { login: string }, anonymous: boolean, lockedAnonymous: boolean }[]
  expect(gifts.find(g => g.to.login === 'maint-012')).toMatchObject({ anonymous: true, lockedAnonymous: true })
  expect(gifts.some(g => g.to.login === 'maint-009')).toBe(false)
})

test('leaving the page while placing loses nothing the server accepted', async ({ page }) => {
  await signIn(page, 'dave')
  const presents = page.getByRole('region', { name: 'Your presents' })
  await expect(presents.locator('.items > li')).toHaveCount(150, { timeout: FIRST_LOAD_TIMEOUT })
  for (let i = 1; i <= 6; i++) {
    await row(presents, `maint-00${i}`).getByRole('button', { name: /^Place under the tree/ }).click()
  }
  await page.goto('/gifts')
  await expect.poll(async () => ((await api(page, 'GET', '/api/account/gifts')).json as unknown[]).length).toBe(6)
  await page.goto('/me')
  await expect(presents.locator('.items > li')).toHaveCount(150, { timeout: FIRST_LOAD_TIMEOUT })
  for (let i = 1; i <= 6; i++) {
    await expect(row(presents, `maint-00${i}`).getByRole('button', { name: /^Remove/ })).toBeVisible()
  }
  await expect(presents.getByRole('button', { name: /^Place under the tree/ })).toHaveCount(144)
})
