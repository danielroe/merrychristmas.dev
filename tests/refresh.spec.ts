import type { Page } from '@playwright/test'
import type { TreeSnapshot } from '../shared/types/gift'
import { expect, fixtureServer, fixtureTree, test } from './helpers'

test.use({ nuxt: fixtureServer('small') })

interface Served {
  requests: number
  next: TreeSnapshot
}

async function serveTree(page: Page, first: TreeSnapshot): Promise<Served> {
  const served: Served = { requests: 0, next: first }
  await page.addInitScript(() => {
    window.__TREE_REFRESH_MS__ = 400
    window.__TREE_PERF__ = { frames: [] }
  })
  await page.route('**/_fixtures/api/small/tree', async (route) => {
    served.requests++
    await route.fulfill({ json: served.next })
  })
  return served
}

function stat(page: Page, term: string) {
  return page.locator('.tree-stats > div').filter({ has: page.getByRole('term').filter({ hasText: term }) }).getByRole('definition').locator('.tree-stats__value')
}

function grow(tree: TreeSnapshot, extra: TreeSnapshot, count: number): TreeSnapshot {
  const presents = [...tree.presents, ...extra.presents.slice(0, count)]
  return { ...tree, presents, stats: { ...tree.stats, presents: presents.length } }
}

test.describe('tree refresh', () => {
  test('adds new gifts, updates the counts and says so once a minute at most', async ({ page, goto, request }) => {
    const small = await fixtureTree(request)
    const medium = await fixtureTree(request, 'medium')
    const served = await serveTree(page, small)
    await goto('/', { waitUntil: 'hydration' })
    await expect(stat(page, 'Presents')).toHaveText(String(small.stats.presents))

    served.next = grow(small, medium, 2)
    await expect(stat(page, 'Presents')).toHaveText(String(small.stats.presents + 2))
    const arrivals = page.locator('[data-arrivals]')
    await expect(arrivals).toHaveText(`2 new gifts have arrived. The tree now has ${small.stats.presents + 2} presents and ${small.stats.ornaments} ornaments.`)
    await expect.poll(() => page.evaluate(() => window.__TREE_PERF__?.stars ?? 0)).toBe(2)

    served.next = grow(small, medium, 7)
    await expect(stat(page, 'Presents')).toHaveText(String(small.stats.presents + 7))
    await page.waitForTimeout(1000)
    await expect(arrivals).toContainText('2 new gifts have arrived.')
    expect(await page.evaluate(() => window.__TREE_PERF__?.stars ?? 0)).toBe(5)

    await page.getByRole('button', { name: 'Pause snow' }).click()
    served.next = grow(small, medium, 9)
    await expect(stat(page, 'Presents')).toHaveText(String(small.stats.presents + 9))
    expect(await page.evaluate(() => window.__TREE_PERF__?.stars ?? 0)).toBe(5)

    const removed = small.presents[0]!
    served.next = { ...small, presents: small.presents.slice(1), stats: { ...small.stats, presents: small.stats.presents - 1 } }
    await expect(stat(page, 'Presents')).toHaveText(String(small.stats.presents - 1))
    await page.goto(`/?gift=${removed}`)
    await expect(page.getByText('That gift is not on the tree.')).toBeVisible()
  })

  test('waits for the tree to stop moving before drawing a refresh', async ({ page, goto, request }) => {
    const small = await fixtureTree(request)
    const medium = await fixtureTree(request, 'medium')
    const served = await serveTree(page, small)
    await goto('/', { waitUntil: 'hydration' })
    await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
    const box = (await page.locator('.tree-view__canvas').boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    served.next = grow(small, medium, 2)
    const requests = served.requests
    for (let i = 0; i < 20; i++) {
      await page.mouse.move(box.x + box.width / 2 + (i % 2 ? 40 : -40), box.y + box.height / 2, { steps: 2 })
      await page.waitForTimeout(40)
    }
    await page.waitForTimeout(1200)
    expect(served.requests).toBeGreaterThan(requests)
    expect(await page.evaluate(() => window.__TREE_PERF__?.stars ?? 0)).toBe(0)
    await page.mouse.up()
    await expect.poll(() => page.evaluate(() => window.__TREE_PERF__?.stars ?? 0)).toBe(2)
  })

  test.describe('on the main thread', () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(() => {
        const w = window as unknown as { __bigParses: number }
        w.__bigParses = 0
        const parse = JSON.parse
        JSON.parse = function (text: string, reviver?: (key: string, value: unknown) => unknown) {
          if (typeof text === 'string' && text.length > 2000) w.__bigParses++
          return parse.call(JSON, text, reviver)
        } as typeof JSON.parse
      })
    })
    const bigParses = (page: Page) => page.evaluate(() => (window as unknown as { __bigParses: number }).__bigParses)
    const rebuilds = (page: Page) => page.evaluate(() => window.__TREE_PERF__!.rebuilds ?? 0)

    test('neither parses nor redraws a tree that has not changed', async ({ page, goto, request }) => {
      const small = await fixtureTree(request)
      const served = await serveTree(page, small)
      await goto('/', { waitUntil: 'hydration' })
      await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
      const parsed = await bigParses(page)
      const drawn = await rebuilds(page)
      const requests = served.requests
      await expect.poll(() => served.requests).toBeGreaterThan(requests + 3)
      expect(await bigParses(page)).toBe(parsed)
      expect(await rebuilds(page)).toBe(drawn)
    })

    test('asks with the validator the server gave and stops at a 304', async ({ page, goto, request }) => {
      const small = await fixtureTree(request)
      await page.addInitScript(() => {
        window.__TREE_REFRESH_MS__ = 400
        window.__TREE_PERF__ = { frames: [] }
      })
      const validators: (string | undefined)[] = []
      await page.route('**/_fixtures/api/small/tree', async (route) => {
        const sent = route.request().headers()['if-none-match']
        validators.push(sent)
        if (sent === '"tree-1"') await route.fulfill({ status: 304, headers: { etag: '"tree-1"' } })
        else await route.fulfill({ json: small, headers: { etag: '"tree-1"' } })
      })
      await goto('/', { waitUntil: 'hydration' })
      await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
      const drawn = await rebuilds(page)
      await expect.poll(() => validators.length).toBeGreaterThan(3)
      expect(validators[0]).toBeUndefined()
      expect(validators.slice(1).every(v => v === '"tree-1"')).toBe(true)
      expect(await rebuilds(page)).toBe(drawn)
      await expect(page.getByRole('alert')).toHaveCount(0)
    })

    test('parses a changed tree in the worker', async ({ page, goto, request }) => {
      const small = await fixtureTree(request)
      const medium = await fixtureTree(request, 'medium')
      const served = await serveTree(page, small)
      await goto('/', { waitUntil: 'hydration' })
      await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
      const parsed = await bigParses(page)
      served.next = grow(small, medium, 4)
      await expect(stat(page, 'Presents')).toHaveText(String(small.stats.presents + 4))
      await expect.poll(() => page.evaluate(() => window.__TREE_PERF__?.stars ?? 0)).toBe(3)
      expect(await bigParses(page)).toBe(parsed)
    })
  })

  test('stops checking while the tab is hidden', async ({ page, goto, request }) => {
    const small = await fixtureTree(request)
    const served = await serveTree(page, small)
    await goto('/', { waitUntil: 'hydration' })
    await expect.poll(() => served.requests).toBeGreaterThan(2)
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await page.waitForTimeout(500)
    const before = served.requests
    await page.waitForTimeout(1500)
    expect(served.requests).toBe(before)
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await expect.poll(() => served.requests).toBeGreaterThan(before)
  })

  test.describe('with reduced motion', () => {
    test.use({ reducedMotion: 'reduce' })

    test('shows new gifts without shooting stars', async ({ page, goto, request }) => {
      const small = await fixtureTree(request)
      const medium = await fixtureTree(request, 'medium')
      const served = await serveTree(page, small)
      await goto('/', { waitUntil: 'hydration' })
      served.next = grow(small, medium, 3)
      await expect(stat(page, 'Presents')).toHaveText(String(small.stats.presents + 3))
      expect(await page.evaluate(() => window.__TREE_PERF__?.stars ?? 0)).toBe(0)
    })
  })
})
