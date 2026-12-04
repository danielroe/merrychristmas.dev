import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page } from '@playwright/test'
import { api, fakeGitHubServer, signIn } from './support/fake-github'

const server = fakeGitHubServer('from-live')
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

const FIRST_LOAD_TIMEOUT = 30_000
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\/(avatars\.githubusercontent\.com|github\.com)\//, route => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
})

interface ListedSponsorship {
  id: string
  to: { login: string }
  placed: boolean
}

interface ListedGift {
  id: string
  to: { login: string }
  kind: string
  anonymous: boolean
  pending: boolean
}

async function accountGifts(page: Page): Promise<ListedGift[]> {
  return (await api(page, 'GET', '/api/account/gifts')).json as ListedGift[]
}

async function place(page: Page, wanted: Record<string, boolean>) {
  const listed = (await api(page, 'GET', '/api/account/sponsorships')).json as ListedSponsorship[]
  const presents = Object.entries(wanted).map(([login, anonymous]) => ({ id: listed.find(s => s.to.login === login)!.id, anonymous }))
  const response = await api(page, 'POST', '/api/account/presents', { presents })
  expect(response.status, response.text).toBe(200)
  return response.text
}

/** The presents share image's path, as the page's metadata gives it. */
async function imagePath(page: Page, login: string): Promise<string> {
  const response = await page.request.get(`/from/${login}`)
  expect(response.status(), login).toBe(200)
  const url = /<meta property="og:image" content="([^"]+)"/.exec(await response.text())?.[1]
  expect(url, login).toBeTruthy()
  return new URL(url!.replaceAll('&amp;', '&')).pathname
}

async function imageBytes(page: Page, login: string): Promise<Buffer> {
  const response = await page.request.get(await imagePath(page, login))
  expect(response.status()).toBe(200)
  expect(response.headers()['content-type']).toBe('image/png')
  return await response.body()
}

test('a public present beside an anonymous one: the page, the API and the image hold neither it nor its coming', async ({ page }) => {
  await signIn(page, 'alice')
  await place(page, { 'maintainer-one': false })

  const imageBefore = await imagePath(page, 'alice')
  const bytesBefore = await imageBytes(page, 'alice')

  await place(page, { 'tiny-org': true })
  const anonymous = (await accountGifts(page)).find(gift => gift.to.login === 'tiny-org')!
  expect(anonymous).toMatchObject({ anonymous: true, pending: true })

  const html = await (await page.request.get('/from/alice')).text()
  expect(html).toContain('maintainer-one')
  expect(html).not.toContain('tiny-org')
  expect(html).not.toContain(anonymous.id)

  const sender = await page.request.get('/api/senders/alice')
  expect(sender.status()).toBe(200)
  expect(await sender.text()).not.toContain('tiny-org')
  expect(await sender.text()).not.toContain(anonymous.id)

  expect(await imagePath(page, 'alice')).toBe(imageBefore)
  expect(await imageBytes(page, 'alice')).toEqual(bytesBefore)
})

test('a presents image URL issued before a change draws the presents the page shows now', async ({ page }) => {
  await signIn(page, 'erin')
  await place(page, { 'maint-001': false, 'maint-002': false })
  const both = await imagePath(page, 'erin')
  const bothBytes = await imageBytes(page, 'erin')

  const [first] = (await accountGifts(page)).filter(gift => !gift.anonymous)
  expect((await api(page, 'PATCH', `/api/account/gifts/${first!.id}`, { anonymous: true })).status).toBe(200)
  const switched = await page.request.get(both)
  expect(switched.status()).toBe(200)
  expect((await switched.body()).equals(bothBytes)).toBe(false)

  const one = await imagePath(page, 'erin')
  const oneBytes = await imageBytes(page, 'erin')
  const [second] = (await accountGifts(page)).filter(gift => !gift.anonymous)
  expect((await api(page, 'DELETE', `/api/account/gifts/${second!.id}`)).status).toBe(204)
  await place(page, { 'maint-003': false })
  expect(await imagePath(page, 'erin')).toBe(one)
  const swapped = await page.request.get(one)
  expect(swapped.status()).toBe(200)
  expect((await swapped.body()).equals(oneBytes)).toBe(false)

  const [remaining] = (await accountGifts(page)).filter(gift => !gift.anonymous)
  expect((await api(page, 'DELETE', `/api/account/gifts/${remaining!.id}`)).status).toBe(204)
  expect((await page.request.get('/from/erin')).status()).toBe(404)
  expect((await page.request.get(one)).status()).toBe(404)
  expect((await page.request.get(`/_og/d/c_Presents,login_erin.png`)).status()).toBe(404)
})

test('a sender\'s page keeps the login their last public present recorded, and moves when they place another', async ({ page }) => {
  await signIn(page, 'bob')
  await place(page, { 'maintainer-one': false })
  expect((await page.request.get('/from/bob')).status()).toBe(200)

  server.updateWorld((world) => {
    world.accounts.find(account => account.id === 1002)!.login = 'bob-renamed'
    world.codes['bob-renamed'] = 'bob-renamed'
    world.sponsorships['bob-renamed'] = world.sponsorships.bob ?? []
  })
  await signIn(page, 'bob-renamed')
  await page.goto('/me')

  const share = page.getByRole('link', { name: 'Share my presents' })
  await expect(share).toHaveAttribute('href', '/from/bob')
  expect((await page.request.get('/from/bob-renamed')).status()).toBe(404)
  const html = await (await page.request.get('/from/bob')).text()
  expect(html).toContain('Presents from bob')
  expect(html).toContain('maintainer-one')

  const [open] = (await accountGifts(page)).filter(gift => !gift.anonymous)
  expect((await api(page, 'PATCH', `/api/account/gifts/${open!.id}`, { anonymous: false })).status).toBe(200)
  expect((await page.request.get('/from/bob-renamed')).status()).toBe(404)
  expect((await page.request.get('/from/bob')).status()).toBe(200)

  server.updateWorld((world) => {
    world.sponsorships['bob-renamed']!.push({ id: 'S_kwDOBobTwo0002', createdAt: '2025-06-01T00:00:00Z', to: 'maintainer-two', tier: { monthlyPriceInCents: 700 } })
  })
  await place(page, { 'maintainer-two': false })
  await page.goto('/me')
  await expect(share).toHaveAttribute('href', '/from/bob-renamed')
  const moved = await (await page.request.get('/from/bob-renamed')).text()
  expect(moved).toContain('Presents from bob-renamed')
  expect(moved).toContain('maintainer-one')
  expect(moved).toContain('maintainer-two')
  expect((await page.request.get('/from/bob')).status()).toBe(404)

  server.updateWorld((world) => {
    world.accounts.push({ id: 1006, login: 'bob', type: 'User' })
    world.codes['bob-taker'] = 'bob'
    world.sponsorships.bob = [{ id: 'S_kwDOBobTaker01', createdAt: '2021-05-05T00:00:00Z', to: 'maintainer-two', tier: { monthlyPriceInCents: 700 } }]
  })
  await signIn(page, 'bob-taker')
  await place(page, { 'maintainer-two': false })

  const taken = await (await page.request.get('/from/bob')).text()
  expect(taken).toContain('Presents from bob')
  expect(taken).toContain('maintainer-two')
  expect(taken).not.toContain('maintainer-one')
  expect(await (await page.request.get('/api/senders/bob')).text()).not.toContain('maintainer-one')
  expect((await page.request.get('/from/bob-renamed')).status()).toBe(200)
})

test('a present made public gives its sender a page, under the login GitHub holds now', async ({ page }) => {
  server.updateWorld((world) => {
    world.accounts.push({ id: 1007, login: 'frank', type: 'User' })
    world.codes.frank = 'frank'
    world.sponsorships.frank = [{ id: 'S_kwDOFrank00001', createdAt: '2025-02-02T00:00:00Z', to: 'maint-003', tier: { monthlyPriceInCents: 300 } }]
  })
  await signIn(page, 'frank')
  await place(page, { 'maint-003': true })
  const [anonymous] = (await accountGifts(page)).filter(gift => gift.to.login === 'maint-003')
  expect(anonymous).toMatchObject({ anonymous: true, pending: true })
  expect((await page.request.get('/from/frank')).status()).toBe(404)

  server.updateWorld((world) => {
    world.accounts.find(account => account.id === 1007)!.login = 'frank-renamed'
    world.codes.frank = 'frank-renamed'
    world.sponsorships['frank-renamed'] = world.sponsorships.frank ?? []
  })

  server.updateWorld((world) => {
    world.viewerFails = true
  })
  expect((await api(page, 'PATCH', `/api/account/gifts/${anonymous!.id}`, { anonymous: false })).status).toBe(502)
  server.updateWorld((world) => {
    world.viewerFails = false
  })
  const [still] = (await accountGifts(page)).filter(gift => gift.to.login === 'maint-003')
  expect(still).toMatchObject({ anonymous: true, pending: true })
  expect((await page.request.get('/from/frank-renamed')).status()).toBe(404)

  expect((await api(page, 'PATCH', `/api/account/gifts/${anonymous!.id}`, { anonymous: false })).status).toBe(200)

  await page.goto('/me')
  const share = page.getByRole('link', { name: 'Share my presents' })
  await expect(share).toHaveAttribute('href', '/from/frank-renamed')
  const html = await (await page.request.get('/from/frank-renamed')).text()
  expect(html).toContain('Presents from frank-renamed')
  expect(html).toContain('maint-003')
  expect((await page.request.get('/from/frank')).status()).toBe(404)
})

test('pages through a heavy sender\'s presents and keeps the page a reasonable size', async ({ page }) => {
  await signIn(page, 'dave')
  const listed = (await api(page, 'GET', '/api/account/sponsorships')).json as ListedSponsorship[]
  for (const batch of [listed.slice(0, 100), listed.slice(100)]) {
    const response = await api(page, 'POST', '/api/account/presents', { presents: batch.map(s => ({ id: s.id, anonymous: false })) })
    expect(response.status, response.text).toBe(200)
  }

  const first = await page.request.get('/from/dave')
  expect(first.status()).toBe(200)
  const html = await first.text()
  // Thirty presents, not all of them: a page that drew every present would be several times this.
  expect(Buffer.byteLength(html)).toBeLessThan(125_000)
  expect(html).toContain('Page 1 of 5')
  const firstPage = [...html.matchAll(/href="\/gift\/([0-9a-f]{20})"/g)].map(match => match[1]!)
  expect(firstPage.length).toBeGreaterThanOrEqual(30)

  await page.goto('/from/dave')
  const pages = page.getByRole('navigation', { name: 'Pages of presents' })
  await pages.getByRole('link', { name: 'Next page' }).click({ timeout: FIRST_LOAD_TIMEOUT })
  await expect(page).toHaveURL(/\/from\/dave\?presents-after=[0-9a-f]{20}#presents$/)
  await expect(pages).toContainText('Page 2 of 5')
  const secondPage = [...(await page.content()).matchAll(/href="\/gift\/([0-9a-f]{20})"/g)].map(match => match[1]!)
  expect(secondPage.filter(id => firstPage.includes(id))).toEqual([])

  await pages.getByRole('link', { name: 'Previous page' }).click({ timeout: FIRST_LOAD_TIMEOUT })
  await expect(page).toHaveURL(/\/from\/dave\?presents-before=[0-9a-f]{20}#presents$/)
  await expect(pages).toContainText('Page 1 of 5')
})

test('an open ornament gives its sender a page, and an image, even with no present', async ({ page }) => {
  await signIn(page, 'carol')
  const hung = await api(page, 'POST', '/api/account/ornaments', { to: 'maintainer-one', message: 'thanks', anonymous: false })
  expect(hung.status, hung.text).toBe(201)

  await page.goto('/from/carol', { timeout: FIRST_LOAD_TIMEOUT })
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ornaments from carol')
  await expect(page.getByRole('main')).toContainText('carol has hung 1 ornament on the tree for the people behind open source.')
  await expect(page.getByRole('list', { name: 'Presents' })).toHaveCount(0)
  await expect(page.getByRole('list', { name: 'Ornaments' }).getByRole('link')).toHaveAttribute('href', `/gift/${hung.json.id}`)
  await expect(page.getByRole('region', { name: 'Share these ornaments' })).toBeVisible()
  expect((await imageBytes(page, 'carol')).length).toBeGreaterThan(0)
})
