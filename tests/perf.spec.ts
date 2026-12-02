import type { Page } from '@playwright/test'
import { expect, fixtureServer, test } from './helpers'

/**
 * Measures the tree with 50,000 presents and 20,000 ornaments. It prints
 * numbers rather than asserting tight budgets, because timings depend on the
 * machine. Run it with `TREE_PERF=1 pnpm exec playwright test tests/perf.spec.ts`.
 */
test.skip(!process.env.TREE_PERF, 'Set TREE_PERF=1 to measure the tree')
test.describe.configure({ mode: 'serial' })
test.use({ nuxt: fixtureServer('50000x20000'), viewport: { width: 1440, height: 900 } })
test.setTimeout(400_000)

interface Sample {
  work: number[]
  intervals: number[]
  longTasks: number[]
}

function summarise(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0
  return { frames: sorted.length, p50: +at(0.5).toFixed(2), p95: +at(0.95).toFixed(2), p99: +at(0.99).toFixed(2), max: +(sorted.at(-1) ?? 0).toFixed(2) }
}

async function startSampling(page: Page) {
  await page.evaluate(() => {
    window.__TREE_PERF__!.frames.length = 0
    const w = window as unknown as { __intervals: number[], __sampling: boolean, __longTasks: number[], __observer?: PerformanceObserver }
    w.__intervals = []
    w.__longTasks = []
    w.__observer = new PerformanceObserver(list => w.__longTasks.push(...list.getEntries().map(e => e.duration)))
    w.__observer.observe({ type: 'longtask' })
    w.__sampling = true
    let last = 0
    const tick = (t: number) => {
      if (last) w.__intervals.push(t - last)
      last = t
      if (w.__sampling) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
}

async function stopSampling(page: Page): Promise<Sample> {
  return page.evaluate(() => {
    const w = window as unknown as { __intervals: number[], __sampling: boolean, __longTasks: number[], __observer?: PerformanceObserver }
    w.__sampling = false
    w.__observer?.disconnect()
    return { work: [...window.__TREE_PERF__!.frames], intervals: w.__intervals, longTasks: w.__longTasks }
  })
}

async function drag(page: Page, from: { x: number, y: number }, dx: number, dy: number, steps = 60) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(from.x + (dx * i) / steps, from.y + (dy * i) / steps)
  }
  await page.mouse.up()
}

test('first render and pan or zoom frame times at 50,000 presents and 20,000 ornaments', async ({ page, goto }) => {
  await page.addInitScript(() => {
    window.__TREE_PERF__ = { frames: [] }
    Object.defineProperty(window, '__TREE_REFRESH_MS__', { get: () => (window as unknown as { __refreshSoon?: boolean }).__refreshSoon ? 500 : 3_600_000 })
  })
  let arrivals = 0
  let requests = 0
  await page.route('**/_fixtures/api/50000x20000/tree', (route) => {
    requests++
    return route.continue({ url: route.request().url().replace('50000x20000', `${50_000 + arrivals * 3}x20000`) })
  })
  const response = page.waitForResponse(r => r.url().includes('/tree') && r.url().includes('_fixtures'))
  await goto('/', { waitUntil: 'hydration' })
  const tree = await (await response).json() as { presents: string[], ornaments: string[] }
  expect(tree.presents).toHaveLength(50_000)
  expect(tree.ornaments).toHaveLength(20_000)
  await page.waitForFunction(() => !!window.__TREE_PERF__?.ready, undefined, { timeout: 30_000 })
  const ready = await page.evaluate(() => window.__TREE_PERF__!.ready!)
  console.log('first render', ready)

  const canvas = (await page.locator('.tree-view__canvas').boundingBox())!
  const centre = { x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height / 2 }
  const results: Record<string, unknown> = { firstRender: ready }

  for (const [label, zoomSteps] of [['whole tree', 0], ['1 css px per art px', 0], ['2 css px per art px', 1], ['4 css px per art px', 3]] as const) {
    if (label === '1 css px per art px') {
      await page.evaluate(() => {
        const button = [...document.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === 'Show the whole tree')!
        button.click()
      })
      for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Zoom in' }).click()
    }
    for (let i = 0; i < zoomSteps; i++) await page.getByRole('button', { name: 'Zoom in' }).click()
    await page.waitForTimeout(300)
    await startSampling(page)
    for (let pass = 0; pass < 3; pass++) {
      await drag(page, centre, -500, -300)
      await drag(page, centre, 500, 300)
    }
    const sample = await stopSampling(page)
    results[`pan at ${label}`] = { work: summarise(sample.work), interval: summarise(sample.intervals), longTasks: sample.longTasks.map(Math.round) }
    console.log(label, results[`pan at ${label}`])
  }

  // The development tools' overlay makes the page scroll in dev only, and a scroll over a page that scrolls is left to the page.
  await page.evaluate(() => document.querySelector('devframes-onboard')?.remove())
  await page.getByRole('button', { name: 'Show the whole tree' }).click()
  await page.waitForTimeout(300)
  await startSampling(page)
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < 12; i++) {
      await page.mouse.move(centre.x + i * 7, centre.y - i * 5)
      await page.mouse.wheel(0, -100)
      await page.waitForTimeout(60)
    }
    for (let i = 0; i < 12; i++) {
      await page.mouse.wheel(0, 100)
      await page.waitForTimeout(60)
    }
  }
  const zoom = await stopSampling(page)
  results['wheel zoom in and out'] = { work: summarise(zoom.work), interval: summarise(zoom.intervals), longTasks: zoom.longTasks.map(Math.round) }

  await startSampling(page)
  const before = requests
  await page.evaluate(() => {
    (window as unknown as { __refreshSoon?: boolean }).__refreshSoon = true
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect.poll(() => requests, { timeout: 20_000 }).toBeGreaterThanOrEqual(before + 4)
  await page.waitForTimeout(400)
  const unchanged = await stopSampling(page)
  results['4 refreshes that find nothing new'] = { work: summarise(unchanged.work), longTasks: unchanged.longTasks.map(Math.round) }

  await startSampling(page)
  arrivals = 1
  await page.waitForFunction(() => (window.__TREE_PERF__!.stars ?? 0) > 0, undefined, { timeout: 10_000 })
  await page.evaluate(() => {
    (window as unknown as { __refreshSoon?: boolean }).__refreshSoon = false
    document.dispatchEvent(new Event('visibilitychange'))
  })
  const refresh = await stopSampling(page)
  results['refresh that adds 3 presents'] = { work: summarise(refresh.work), longTasks: refresh.longTasks.map(Math.round) }
  await startSampling(page)
  for (let pass = 0; pass < 2; pass++) {
    await drag(page, centre, -400, -200)
    await drag(page, centre, 400, 200)
  }
  const stars = await stopSampling(page)
  results['pan at the whole tree while shooting stars fly'] = { work: summarise(stars.work), interval: summarise(stars.intervals), longTasks: stars.longTasks.map(Math.round) }

  console.log(JSON.stringify(results, null, 2))
  test.info().annotations.push({ type: 'perf', description: JSON.stringify(results) })
  expect(ready.firstFrameMs).toBeGreaterThan(0)
})
