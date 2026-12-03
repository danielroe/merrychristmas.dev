import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page } from '@playwright/test'
import { api, fakeGitHubServer, signIn } from './support/fake-github'

const server = fakeGitHubServer('tree-live')
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

let present = ''

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\/(avatars\.githubusercontent\.com|github\.com)\//, route => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
  await page.addInitScript(() => {
    window.__TREE_PERF__ = { frames: [] }
  })
})

function tree(page: Page) {
  return page.getByRole('application', { name: /^Christmas tree with/ })
}

test('places public presents to look at', async ({ page }) => {
  await signIn(page, 'erin')
  const sponsorships = (await api(page, 'GET', '/api/account/sponsorships')).json as { id: string, private?: boolean }[]
  const placed = await api(page, 'POST', '/api/account/presents', { presents: sponsorships.slice(0, 11).map(s => ({ id: s.id, anonymous: false })) })
  expect(placed.status).toBe(200)
  const gifts = (await api(page, 'GET', '/api/account/gifts')).json as { id: string, kind: string, pending: boolean }[]
  present = gifts.find(g => g.kind === 'present' && !g.pending)!.id
  expect(present).toMatch(/^[0-9a-f]{20}$/)
})

test('fetches the tree once, from the preload in the page', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/tree') requests.push(request.url())
  })
  const html = await (await page.request.get('/')).text()
  expect(html).toMatch(/<link[^>]+rel="preload"[^>]+href="\/api\/tree"/)
  await page.goto('/')
  await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
  expect(requests).toHaveLength(1)
  const entries = await page.evaluate(() => performance.getEntriesByType('resource').filter(e => new URL(e.name).pathname === '/api/tree').map(e => (e as PerformanceResourceTiming).initiatorType))
  expect(entries).toEqual(['link'])
  await expect(tree(page)).toHaveAccessibleName(/^Christmas tree with 11 presents/)
})

test('refreshes with the validator the first read sent', async ({ page }) => {
  await page.addInitScript(() => {
    window.__TREE_REFRESH_MS__ = 400
  })
  const responses: { status: number, ifNoneMatch?: string }[] = []
  page.on('response', async (response) => {
    if (new URL(response.url()).pathname !== '/api/tree') return
    responses.push({ status: response.status(), ifNoneMatch: (await response.request().allHeaders())['if-none-match'] })
  })
  await page.goto('/')
  await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
  const etag = (await page.request.get('/api/tree')).headers().etag
  await expect.poll(() => responses.filter(r => r.status === 304).length).toBeGreaterThanOrEqual(2)
  expect(responses[0]).toEqual({ status: 200, ifNoneMatch: undefined })
  for (const response of responses.slice(1)) expect(response).toEqual({ status: 304, ifNoneMatch: etag })
})

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`starts the snow ${reducedMotion === 'reduce' ? 'paused' : 'playing'} and toggles it when the site's storage is blocked`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion })
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('The operation is insecure.', 'SecurityError')
        },
      })
    })
    await page.goto('/')
    await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
    const toggle = page.getByRole('button', { name: /snow$/ })
    const first = reducedMotion === 'reduce' ? 'Play snow' : 'Pause snow'
    const second = reducedMotion === 'reduce' ? 'Pause snow' : 'Play snow'
    await expect(toggle).toHaveText(first)
    await toggle.click()
    await expect(toggle).toHaveText(second)
    await toggle.click()
    await expect(toggle).toHaveText(first)
    expect(errors).toEqual([])
  })
}

test('stops checking the tree after leaving it while a check is in flight', async ({ page }) => {
  await page.addInitScript(() => {
    window.__TREE_REFRESH_MS__ = 300
  })
  await page.goto('/')
  await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  let checking!: () => void
  const checked = new Promise<void>((resolve) => {
    checking = resolve
  })
  await page.route('**/api/tree', async (route) => {
    checking()
    await held
    await route.continue().catch(() => {})
  })
  await checked
  const later: string[] = []
  await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' }).click()
  await expect(page).toHaveURL(/\/privacy$/)
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/tree') later.push(request.url())
  })
  release()
  await page.waitForTimeout(1500)
  expect(later).toEqual([])
})

test('fetches the tree once on a client-side navigation to the tree', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/tree') requests.push(request.url())
  })
  await page.goto('/privacy')
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => Object.assign(window, { __sameDocument__: true }))
  await page.getByRole('link', { name: 'merrychristmas.dev, home' }).click()
  await expect(page).toHaveURL(/\/$/)
  await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
  await expect(tree(page)).toHaveAccessibleName(/^Christmas tree with 11 presents/)
  expect(await page.evaluate(() => (window as { __sameDocument__?: boolean }).__sameDocument__)).toBe(true)
  await page.waitForLoadState('networkidle')
  expect(requests).toHaveLength(1)
})

for (const viewport of [{ width: 1440, height: 900 }, { width: 320, height: 640 }]) {
  test(`opens ${viewport.width} pixels wide on the gift in ?gift=, with its whole tag on screen beside it`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.goto(`/?gift=${present}`)
    await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
    const tag = page.locator('.tree-view__tag')
    await expect(tag.getByRole('link', { name: 'Open this gift\'s page' })).toHaveAttribute('href', `/gift/${present}`)
    await expect(tag).toContainText('Sponsoring since')
    const views = await page.evaluate(() => window.__TREE_PERF__!.views!)
    expect(views.length).toBeGreaterThan(0)
    for (const view of views) expect(view.selected).not.toBe(-1)
    await expect.poll(async () => {
      const box = (await tag.boundingBox())!
      return box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width && box.y + box.height <= viewport.height
    }).toBe(true)
    const canvas = (await page.locator('.tree-view__canvas').boundingBox())!
    const box = (await tag.boundingBox())!
    const gift = { x: canvas.x + views.at(-1)!.x, y: canvas.y + views.at(-1)!.y }
    expect(gift.x >= box.x && gift.x <= box.x + box.width && gift.y >= box.y && gift.y <= box.y + box.height, 'tag over its gift').toBe(false)
    expect(await page.evaluate(() => scrollY)).toBe(0)
  })
}

test.describe('on a page short enough to scroll', () => {
  test.use({ viewport: { width: 1280, height: 420 } })

  test('leaves a plain scroll to the page', async ({ page }) => {
    await page.goto('/')
    await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
    expect(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight)).toBe(true)
    const canvas = (await page.locator('.tree-view__canvas').boundingBox())!
    await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2)
    await page.evaluate(() => {
      window.__TREE_PERF__!.views = []
    })
    await page.mouse.wheel(0, 120)
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0)
    const scales = new Set(await page.evaluate(() => window.__TREE_PERF__!.views!.map(v => v.scale)))
    expect(scales.size).toBeLessThanOrEqual(1)
  })
})
