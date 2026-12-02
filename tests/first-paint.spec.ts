import type { Page } from '@playwright/test'
import { expect, fixtureServer, test } from './helpers'

test.use({ nuxt: fixtureServer('medium') })

const TREE = '**/_fixtures/api/medium/tree'

async function measure(page: Page) {
  await page.addInitScript(() => {
    window.__TREE_PERF__ = { frames: [] }
    const w = window as unknown as { __noteVisibleAt?: number, __noteFirstSeen?: string }
    const poll = () => {
      const note = document.querySelector('.home__gathering')
      if (note) w.__noteFirstSeen ??= getComputedStyle(note).visibility
      if (note && getComputedStyle(note).visibility === 'visible') w.__noteVisibleAt ??= performance.now()
      if (!window.__TREE_PERF__?.ready) requestAnimationFrame(poll)
    }
    requestAnimationFrame(poll)
  })
}

async function ready(page: Page) {
  await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
  return page.evaluate(() => ({ marks: window.__TREE_PERF__!.marks!, backdropFor: window.__TREE_PERF__!.backdropFor }))
}

test.describe('first paint', () => {
  test('fetches the tree once, from a request the page head starts', async ({ page, goto }) => {
    await measure(page)
    const requests: string[] = []
    page.on('request', (request) => {
      if (request.url().endsWith('/_fixtures/api/medium/tree')) requests.push(request.url())
    })
    await goto('/', { waitUntil: 'hydration' })
    const { marks } = await ready(page)
    expect(requests).toHaveLength(1)
    const started = await page.evaluate(() => performance.getEntriesByType('resource').find(e => e.name.endsWith('/medium/tree'))!.startTime)
    expect(started).toBeLessThan(marks.setup!)
  })

  test('starts the backdrop before the gifts arrive and draws the first frame soon after', async ({ page, goto }) => {
    await measure(page)
    await goto('/', { waitUntil: 'hydration' })
    const { marks, backdropFor } = await ready(page)
    expect(marks.backdropRequested).toBeLessThan(marks.snapshot!)
    expect(marks.backdrop).toBeLessThan(marks.worker ?? Infinity)
    expect(backdropFor).toBe('2000x1000')
    expect(marks.frame! - Math.max(marks.backdrop!, marks.scene!)).toBeLessThan(1000)
    expect(marks.frame! - marks.setup!).toBeLessThan(8000)
  })

  for (const size of ['2003x1001', '120x80']) {
    test(`sizes the first frame for the gifts that arrive when the page expected others (${size})`, async ({ page, goto }) => {
      await measure(page)
      await page.route(TREE, async (route) => {
        await page.waitForFunction(() => !!window.__TREE_PERF__?.marks?.backdrop)
        await route.continue({ url: route.request().url().replace('/medium/', `/${size}/`) })
      })
      await goto('/', { waitUntil: 'hydration' })
      const { backdropFor } = await ready(page)
      expect(backdropFor).toBe(size)
      expect(await page.evaluate(() => window.__TREE_PERF__!.backdropCovered)).toBe(true)
    })
  }

  test('keeps the gathering note hidden when the page first paints', async ({ page, goto }) => {
    await measure(page)
    await goto('/', { waitUntil: 'hydration' })
    await ready(page)
    expect(await page.evaluate(() => (window as unknown as { __noteFirstSeen?: string }).__noteFirstSeen)).toBe('hidden')
  })

  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    test.describe(`with ${reducedMotion} motion`, () => {
      test.use({ reducedMotion })

      test('shows the gathering note after a short wait while the gifts are slow', async ({ page, goto }) => {
        await measure(page)
        await page.route(TREE, async (route) => {
          await new Promise(resolve => setTimeout(resolve, 1500))
          await route.continue()
        })
        await goto('/', { waitUntil: 'commit' })
        await expect(page.getByText('Gathering the presents')).toBeVisible()
        const shown = await page.evaluate(() => (window as unknown as { __noteVisibleAt?: number }).__noteVisibleAt)
        const arrived = await page.evaluate(() => performance.getEntriesByType('navigation')[0]!.toJSON().responseStart as number)
        expect(shown! - arrived).toBeGreaterThanOrEqual(380)
        await ready(page)
        await expect(page.getByText('Gathering the presents')).toHaveCount(0)
      })
    })
  }

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false })

    test('shows only the note that drawing the tree needs JavaScript', async ({ page }) => {
      await page.goto('/')
      await page.waitForTimeout(600)
      await expect(page.getByText('Drawing the tree needs JavaScript.')).toBeVisible()
      await expect(page.getByText('Gathering the presents')).toBeHidden()
    })
  })

  test('says at once when the tree cannot be loaded', async ({ page, goto }) => {
    await page.route(TREE, route => route.fulfill({ status: 500, body: '' }))
    await goto('/', { waitUntil: 'hydration' })
    const alert = page.getByRole('alert')
    await expect(alert).toContainText('The tree could not be loaded')
    expect(await alert.evaluate(el => getComputedStyle(el).animationName)).toBe('none')
    await expect(page.getByText('Gathering the presents')).toHaveCount(0)
  })
})
