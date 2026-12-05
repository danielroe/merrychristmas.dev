import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page } from '@playwright/test'
import { api, fakeGitHubServer, signIn, waitForHydration } from './support/fake-github'

const server = fakeGitHubServer('account-reads')
server.updateWorld((world) => {
  for (const [index, login] of ['read-failed', 'read-stale', 'read-in-flight', 'read-signed-out', 'read-discover-home', 'read-discover-me'].entries()) {
    world.accounts.push({ id: 9500 + index, login, type: 'User' })
    world.codes[login] = login
  }
  world.sponsorships['read-in-flight'] = ['maint-001', 'maint-002'].map((to, index) => ({
    id: `S_kwDOInFlight${index}`,
    createdAt: '2024-01-01T00:00:00Z',
    to,
    tier: { monthlyPriceInCents: 500 },
  }))
  world.sponsorships['read-discover-home'] = [{ id: 'S_kwDODiscoverHome', createdAt: '2024-01-01T00:00:00Z', to: 'maint-001' }]
})
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

/** The count `RATE_LIMITS.read` allows in its minute. */
const READ_LIMIT = 60
const FIRST_LOAD_TIMEOUT = 30_000
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

/** What a scenario spends of the account's `read` bucket, found by listing gifts until the bucket runs out. */
async function spent(page: Page, scenario: () => Promise<void>) {
  await scenario()
  let listed = 0
  for (;;) {
    if ((await api(page, 'GET', '/api/account/gifts')).status === 429) break
    listed++
  }
  return READ_LIMIT - listed
}

test('reads the account gifts once on the pages that show them', async ({ page }) => {
  // Landing on /me after signing in reads the gifts, the received gifts and the declined ones.
  expect(await spent(page, async () => {
    await signIn(page, 'alice')
  })).toBe(3)

  // /gifts shows the tree's gifts, not the account's, so it reads none of them.
  expect(await spent(page, async () => {
    await signIn(page, 'bob')
    expect((await page.request.get('/gifts')).status()).toBe(200)
  })).toBe(3)

  expect(await spent(page, async () => {
    await signIn(page, 'carol')
    expect((await page.request.get('/')).status()).toBe(200)
  })).toBe(4)
})

test('reads the account gifts once as the visitor moves between pages', async ({ page }) => {
  expect(await spent(page, async () => {
    await signIn(page, 'dave')
    await page.getByRole('link', { name: 'Discover' }).first().click()
    await expect(page.getByRole('heading', { name: 'Choose what to scan' })).toBeVisible()
  })).toBe(3)

  // Coming back to /me re-reads the received gifts and the declined ones, and not the placed ones.
  expect(await spent(page, async () => {
    await signIn(page, 'erin')
    await page.getByRole('link', { name: 'Discover' }).first().click()
    await expect(page.getByRole('heading', { name: 'Choose what to scan' })).toBeVisible()
    await page.goBack()
    await expect(page.getByRole('heading', { level: 1, name: 'Your presents and ornaments' })).toBeVisible()
  })).toBe(5)
})

/** Counts the client's own reads of the account gifts. */
function giftReads(page: Page) {
  const reads: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/account/gifts') reads.push(request.url())
  })
  return reads
}

/** Makes the last successful read older than the freshness window, so the next visit reads the gifts again. */
async function ageTheRead(page: Page) {
  await page.evaluate(() => {
    const state = (window as unknown as { useNuxtApp: () => { payload: { state: Record<string, unknown> } } }).useNuxtApp().payload.state
    state['$saccount-gifts-read-at'] = Date.now() - 60_000
  })
}

/** Moves to a page in the browser, as following a link would. */
function visit(page: Page, path: string) {
  return page.evaluate(path => (window as unknown as { useNuxtApp: () => { $router: { push: (to: string) => Promise<void> } } }).useNuxtApp().$router.push(path), path)
}

test('reads the account gifts again on a later visit once the last read is a while old', async ({ page, goto }) => {
  await signIn(page, 'read-stale')
  const reads = giftReads(page)
  await goto('/me', { waitUntil: 'hydration' })
  await ageTheRead(page)
  await page.getByRole('link', { name: 'All gifts' }).first().click()
  await expect(page.getByRole('heading', { level: 1, name: 'Every gift on the tree' })).toBeVisible()
  expect(reads).toHaveLength(0)

  await page.goBack()
  await expect(page.getByRole('heading', { level: 1, name: 'Your presents and ornaments' })).toBeVisible()
  expect(reads).toHaveLength(1)
})

test('reads the account gifts again on the next visit when the last read failed', async ({ page, goto }) => {
  await signIn(page, 'read-failed')
  const reads = giftReads(page)
  await goto('/gifts', { waitUntil: 'hydration' })
  await ageTheRead(page)

  await page.route('**/api/account/gifts', route => route.fulfill({ status: 429, contentType: 'application/json', headers: { 'retry-after': '40' }, body: JSON.stringify({ statusCode: 429, message: 'Too many requests. Wait a moment and try again.' }) }))
  await visit(page, '/me')
  await expect(page.getByRole('heading', { level: 1, name: 'Your presents and ornaments' })).toBeVisible()
  const afterTheFailure = reads.length
  expect(afterTheFailure).toBeGreaterThan(0)

  await page.unroute('**/api/account/gifts')
  await visit(page, '/gifts')
  await expect(page.getByRole('heading', { level: 1, name: 'Every gift on the tree' })).toBeVisible()
  await visit(page, '/me')
  await expect(page.getByRole('heading', { level: 1, name: 'Your presents and ornaments' })).toBeVisible()
  expect(reads.length).toBeGreaterThan(afterTheFailure)
})

test('reads the account gifts on a client visit to / after a full load of /discover', async ({ page, goto }) => {
  await signIn(page, 'read-discover-home')
  const sponsorships = (await api(page, 'GET', '/api/account/sponsorships')).json as { id: string }[]
  expect((await api(page, 'POST', '/api/account/presents', { presents: sponsorships.map(s => ({ id: s.id, anonymous: false })) })).status).toBe(200)
  // /discover reads the gifts in the browser to mark its rows, and the next page uses that read.
  const reads = giftReads(page)
  await goto('/discover', { waitUntil: 'hydration' })
  await expect(page.getByRole('heading', { name: 'Choose what to scan' })).toBeVisible()

  await page.getByRole('banner').getByRole('link', { name: 'merrychristmas.dev, home' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('main').getByRole('button', { name: 'Find mine' })).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT })
  expect(reads).toHaveLength(1)
})

test('reads the account gifts on a client visit to /me after a full load of /discover', async ({ page, goto }) => {
  await signIn(page, 'read-discover-me')
  // /discover reads the gifts in the browser to mark its rows, and the next page uses that read.
  const reads = giftReads(page)
  await goto('/discover', { waitUntil: 'hydration' })
  await expect(page.getByRole('heading', { name: 'Choose what to scan' })).toBeVisible()

  await page.locator('.account-menu__toggle').click()
  await page.getByRole('link', { name: 'Your gifts' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Your presents and ornaments' })).toBeVisible()
  const ornaments = page.getByRole('region', { name: 'Your ornaments' })
  await expect(ornaments.getByText('You have not hung any ornaments yet.')).toBeVisible()
  await expect(ornaments.getByText('Reading your ornaments.')).toHaveCount(0)
  expect(reads).toHaveLength(1)
})

test('reads the gifts after a change rather than the read that started before it', async ({ page }) => {
  await signIn(page, 'read-in-flight')
  const presents = page.getByRole('region', { name: 'Your presents' })
  await expect(presents.locator('.items > li')).toHaveCount(2, { timeout: FIRST_LOAD_TIMEOUT })

  await presents.getByRole('button', { name: 'Place under the tree Present for maint-001' }).click()
  await expect(presents.getByRole('link', { name: 'View it Present for maint-001' }))
    .toHaveAttribute('href', /^\/gift\/[0-9a-f]{20}$/, { timeout: FIRST_LOAD_TIMEOUT })

  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  let arrived!: () => void
  const arriving = new Promise<void>((resolve) => {
    arrived = resolve
  })
  let holding = true
  await page.route('**/api/account/gifts', async (route) => {
    if (route.request().method() !== 'GET' || !holding) return route.fallback()
    holding = false
    // The answer the server gives before the change, delivered after it.
    const response = await route.fetch()
    arrived()
    await held
    await route.fulfill({ response })
  })
  await presents.getByRole('button', { name: 'Place under the tree Present for maint-002' }).click()
  await arriving

  const status = page.getByRole('main').getByRole('status').first()
  await presents.getByRole('button', { name: 'Make anonymous Present for maint-001' }).click()
  await presents.getByRole('button', { name: 'Make it anonymous' }).click()
  await expect(presents.getByRole('button', { name: 'Make public Present for maint-001' })).toBeVisible()
  await expect(presents.getByRole('link', { name: 'View it Present for maint-001' })).toHaveCount(0)

  release()
  await expect(status).toHaveText('It is anonymous now, with a new link. It will appear on the tree within a few hours.')
  await expect(presents.getByRole('button', { name: 'Make public Present for maint-001' })).toBeVisible()
  await expect(presents.getByRole('link', { name: 'View it Present for maint-001' })).toHaveCount(0)

  await presents.getByRole('button', { name: 'Make public Present for maint-001' }).click()
  await presents.getByRole('button', { name: 'Make it public' }).click()
  await expect(status).toHaveText('It is public now, with a new link.')
  const gifts = (await api(page, 'GET', '/api/account/gifts')).json as { id: string, to: { login: string } }[]
  await expect(presents.getByRole('link', { name: 'View it Present for maint-001' }))
    .toHaveAttribute('href', `/gift/${gifts.find(gift => gift.to.login === 'maint-001')!.id}`)
})

test('makes no gifts read on a page whose session has ended', async ({ page }) => {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.addInitScript(() => {
    const reads: string[] = []
    Object.assign(window, { __giftReads__: reads })
    const send = window.fetch.bind(window)
    window.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (new URL(url, location.href).pathname === '/api/account/gifts') reads.push(url)
      return send(input, init)
    }
  })
  await page.route(/^https:\/\/(avatars\.githubusercontent\.com|github\.com)\//, route => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
  await signIn(page, 'read-signed-out')
  await page.goto('/gifts')
  await expect(page.getByRole('heading', { level: 1, name: 'Every gift on the tree' })).toBeVisible()
  await waitForHydration(page)
  const origin = new URL(page.url()).origin
  expect((await page.request.post('/auth/sign-out', { headers: { origin, 'sec-fetch-site': 'same-origin' }, maxRedirects: 0 })).status()).toBe(303)

  const reads = await page.evaluate(async () => {
    const recorded = (window as unknown as { __giftReads__: string[] }).__giftReads__
    recorded.length = 0
    // The session ends elsewhere and this page learns of it, as it would when another tab signs out.
    const app = (document.querySelector('#__nuxt') as unknown as { __vue_app__: { config: { globalProperties: { $nuxt: { payload: { state: Record<string, unknown> } } } } } }).__vue_app__
    app.config.globalProperties.$nuxt.payload.state['$snuxt-session'] = null
    await new Promise((resolve) => {
      setTimeout(resolve, 0)
    })
    return [...recorded]
  })

  expect(reads).toEqual([])
  expect(errors).toEqual([])
})
