import type { Page } from '@playwright/test'
import { expect, fixtureGifts, fixtureServer, fixtureTree, test } from './helpers'
import type { TreeStar } from '../shared/types/gift'

test.use({ nuxt: fixtureServer('small') })
// Every test here reads the fixtures and writes nothing, so they run side by side.
test.describe.configure({ mode: 'parallel' })

function tree(page: Page) {
  return page.getByRole('application', { name: /^Christmas tree with/ })
}

function announcement(page: Page) {
  return page.locator('.tree-view [role="status"]')
}

function stat(page: Page, term: string) {
  return page.locator('.tree-stats > div').filter({ has: page.getByRole('term').filter({ hasText: term }) }).getByRole('definition')
}

/** Serves another fixture size in place of the page's own, once the page has loaded. */
async function useFixture(page: Page, size: string) {
  await page.route('**/_fixtures/api/small/**', route => route.continue({ url: route.request().url().replace('/_fixtures/api/small/', `/_fixtures/api/${size}/`) }))
}

type Box = { x: number, y: number, width: number, height: number }

function overlaps(a: Box, b: Box) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

function overlapArea(a: Box, b: Box) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  return w > 0 && h > 0 ? w * h : 0
}

/** Checks that a panel over the whole-tree view leaves the star and the trunk clear and covers at most a quarter of the pile. */
async function expectTreeClearOf(page: Page, panel: Box, label = '') {
  const canvas = (await page.locator('.tree-view__canvas').boundingBox())!
  const fit = await page.evaluate(() => window.__TREE_PERF__!.fit!)
  const place = (box: Box) => ({ ...box, x: canvas.x + box.x, y: canvas.y + box.y })
  expect(overlaps(panel, place(fit.star!)), `${label} panel over the star`).toBe(false)
  expect(overlaps(panel, place(fit.trunk!)), `${label} panel over the trunk`).toBe(false)
  const pile = place(fit.pile!)
  expect(overlapArea(panel, pile), `${label} panel over the pile`).toBeLessThanOrEqual(pile.width * pile.height * 0.25 + 1)
}

test.describe('tree', () => {
  test('names today\'s star on hover and opens their gifts when the star is clicked', async ({ page, goto, request }) => {
    const { star } = await (await request.get('/_fixtures/api/small/tree/star')).json() as TreeStar
    test.skip(!star, 'The fixtures have no gift from before today.')
    await page.addInitScript(() => {
      window.__TREE_PERF__ = { frames: [] }
    })
    await goto('/', { waitUntil: 'hydration' })
    await page.waitForFunction(() => !!window.__TREE_PERF__?.fit?.star)
    const note = page.locator('.tree-view__star-note')
    await expect(note).toHaveCount(0)
    await expect(page.locator('#tree-help')).toContainText(`Today the star shines for ${star!.login}.`)

    const canvas = (await page.locator('.tree-view__canvas').boundingBox())!
    const box = await page.evaluate(() => window.__TREE_PERF__!.fit!.star!)
    // The star's box runs from twice its radius above its centre to its radius below.
    const centre = { x: canvas.x + box.x + box.width / 2, y: canvas.y + box.y + (box.height * 2) / 3 }
    await page.mouse.move(centre.x, centre.y)
    await expect(note).toHaveText(`Today the star shines for ${star!.login}`)
    await page.mouse.move(centre.x + 200, centre.y + 200)
    await expect(note).toHaveCount(0)

    await page.mouse.click(centre.x, centre.y)
    await expect(page).toHaveURL(`/to/${star!.login}`)
  })

  test('shows the stats in the page', async ({ page, goto, request }) => {
    const { stats } = await fixtureTree(request)
    await goto('/', { waitUntil: 'hydration' })
    await expect(page).toHaveTitle('merrychristmas.dev')
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Merry Christmas to everyone who makes open source')
    await expect(stat(page, 'Lights')).toHaveText(`${stats.newThisChristmas} new sponsorships this Christmas`)
    await expect(stat(page, 'Presents')).toHaveText(`${stats.presents} sponsorships in all`)
    await expect(stat(page, 'Ornaments')).toHaveText(`${stats.ornaments} thank-yous`)
    await expect(stat(page, 'Tree height')).toHaveText(/^[\d,]+\.\d (m|ft) tall$/)
    await expect(page.locator('.tree-stats dt svg')).toHaveCount(4)
    await expect(page.locator('.tree-stats-plate')).not.toContainText('Zoom in to see more.', { useInnerText: true })
    await expect(page.locator('.tree-stats__more')).toBeHidden()
    await expect(tree(page)).toHaveAccessibleName(`Christmas tree with ${stats.presents} presents and ${stats.ornaments} ornaments`)
    await expect(tree(page)).toHaveAccessibleDescription(/ Scroll or pinch to zoom, drag to pan, and double-click or double-tap to zoom in\. /)
  })

  test('drops each stat\'s qualifier on a narrow screen, keeping the count', async ({ page, goto, request }) => {
    const { stats } = await fixtureTree(request)
    await page.setViewportSize({ width: 390, height: 844 })
    await goto('/', { waitUntil: 'hydration' })
    await expect(stat(page, 'Lights')).toHaveText(`${stats.newThisChristmas} new sponsorships`, { useInnerText: true })
    await expect(stat(page, 'Presents')).toHaveText(`${stats.presents} sponsorships`, { useInnerText: true })
    await expect(stat(page, 'Ornaments')).toHaveText(`${stats.ornaments} thank-yous`, { useInnerText: true })
    await page.setViewportSize({ width: 1280, height: 800 })
    await expect(stat(page, 'Lights')).toHaveText(`${stats.newThisChristmas} new sponsorships this Christmas`, { useInnerText: true })
    await expect(stat(page, 'Presents')).toHaveText(`${stats.presents} sponsorships in all`, { useInnerText: true })
  })

  test('reads naturally with one of each and with none', async ({ page, goto }) => {
    await useFixture(page, '1x1x1')
    await goto('/', { waitUntil: 'hydration' })
    await expect(stat(page, 'Lights')).toHaveText('1 new sponsorship this Christmas')
    await expect(stat(page, 'Presents')).toHaveText('1 sponsorship in all')
    await expect(stat(page, 'Ornaments')).toHaveText('1 thank-you')

    await page.unrouteAll()
    await useFixture(page, '1x0x0')
    await page.reload({ waitUntil: 'networkidle' })
    await expect(stat(page, 'Lights')).toHaveText('0 new sponsorships this Christmas')
    await expect(stat(page, 'Ornaments')).toHaveText('0 thank-yous')
  })

  test('states no ratios and no gift per anything, on the page or in its metadata', async ({ page, goto }) => {
    await useFixture(page, '50000x20000')
    await goto('/', { waitUntil: 'hydration' })
    await expect(stat(page, 'Presents')).toHaveText('50,000 sponsorships in all')
    await tree(page).focus()
    await page.keyboard.press('-')
    await expect(page.locator('.tree-stats-plate')).toContainText('Zoom in to see more.')
    const text = await page.locator('body').innerText()
    expect(text).not.toMatch(/\d\s*\/\s*\d|represents|each (light|present|ornament)|every .* becomes/i)
    const descriptions = await page.evaluate(() => [...document.querySelectorAll('meta[name$="description"], meta[property$="description"]')].map(m => m.getAttribute('content') ?? ''))
    expect(descriptions.length).toBeGreaterThan(0)
    for (const content of descriptions) expect(content).not.toMatch(/becomes|each|every|\d\/\d/i)
  })

  for (const [width, height] of [[1440, 900], [1280, 720], [390, 700], [320, 700]] as const) {
    test(`opens the panel with who the tree is for and the way to discover, whole at ${width} pixels wide, without covering the star, the trunk or most of the pile`, async ({ page, goto }) => {
      await page.setViewportSize({ width, height })
      await page.addInitScript(() => {
        window.__TREE_PERF__ = { frames: [] }
      })
      await goto('/', { waitUntil: 'hydration' })
      await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
      const heading = page.getByRole('heading', { level: 1, name: 'Merry Christmas to everyone who makes open source' })
      await expect(heading).toBeVisible()
      const intro = (await page.locator('.home__intro').boundingBox())!
      const line = (await heading.boundingBox())!
      expect(line.y - intro.y, 'the line opens the panel').toBeLessThan(24)
      expect(line.x + line.width).toBeLessThanOrEqual(intro.x + intro.width)
      const panel = page.locator('.home__intro')
      await expect(panel.getByRole('link')).toHaveText(['Make a gift', 'See all gifts'])
      await expect(panel.getByRole('link', { name: 'See all gifts' })).toHaveAttribute('href', '/gifts')
      await expect(panel.getByRole('link', { name: 'Make a gift', exact: true })).toHaveAttribute('href', '/discover')
      await expect(panel.getByRole('link', { name: 'Make a gift', exact: true })).toHaveClass(/button--primary/)
      for (const link of await panel.getByRole('link').all()) {
        const box = (await link.boundingBox())!
        expect(box.x + box.width, 'link inside the panel').toBeLessThanOrEqual(intro.x + intro.width)
      }
      expect(intro.x + intro.width).toBeLessThanOrEqual(width)
      await expectTreeClearOf(page, intro)
      await expect(page.locator('#account-controls')).toHaveCount(0)
    })
  }

  for (const size of ['3x2', '200x100', '2000x1000', '50000x20000']) {
    test(`fills most of the view's height with the whole tree of ${size} gifts`, async ({ page, goto }) => {
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.addInitScript(() => {
        window.__TREE_PERF__ = { frames: [] }
      })
      await useFixture(page, size)
      await goto('/', { waitUntil: 'hydration' })
      await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
      const canvas = (await page.locator('.tree-view__canvas').boundingBox())!
      const footer = (await page.getByRole('contentinfo').boundingBox())!
      const room = Math.min(canvas.height, footer.y - canvas.y)
      const fit = await page.evaluate(() => window.__TREE_PERF__!.fit!)
      expect(fit.height).toBeGreaterThan(room * 0.92)
      expect(fit.y).toBeGreaterThanOrEqual(0)
      expect(fit.y + fit.height).toBeLessThanOrEqual(room)
      for (const panel of ['.home__intro', '.tree-stats-plate', '.tree-view__controls']) {
        await expectTreeClearOf(page, (await page.locator(panel).boundingBox())!, panel)
      }
    })
  }

  for (const { least, ...viewport } of [{ width: 320, height: 568, least: { width: 100, height: 130 } }, { width: 320, height: 640, least: { width: 115.75, height: 150.75 } }, { width: 360, height: 640, least: { width: 128, height: 166.25 } }, { width: 390, height: 844, least: { width: 270, height: 351 } }, { width: 430, height: 932, least: { width: 337.5, height: 438.75 } }]) {
    test(`shows the whole tree at least ${least.width} by ${least.height} pixels on a phone of ${viewport.width} by ${viewport.height}`, async ({ page, goto }) => {
      await page.setViewportSize(viewport)
      await page.addInitScript(() => {
        window.__TREE_PERF__ = { frames: [] }
      })
      await goto('/', { waitUntil: 'hydration' })
      await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
      await page.waitForFunction(() => document.fonts.status === 'loaded')
      await expect.poll(() => page.evaluate(() => window.__TREE_PERF__!.thinned)).not.toBeUndefined()
      const fit = await page.evaluate(() => window.__TREE_PERF__!.fit!)
      expect(fit.width).toBeGreaterThanOrEqual(least.width)
      expect(fit.height).toBeGreaterThanOrEqual(least.height)
      const note = page.locator('.tree-stats__more')
      await expect(note).toBeVisible({ visible: await page.evaluate(() => !!window.__TREE_PERF__!.thinned) })
      for (const panel of ['.home__intro', '.tree-view__controls', '.tree-stats-plate', ...await note.isVisible() ? ['.tree-stats__more'] : []]) {
        await expectTreeClearOf(page, (await page.locator(panel).boundingBox())!, panel)
      }
    })
  }

  test('keeps the whole tree out from under the footer on the snow at 1440 by 900', async ({ page, goto }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.addInitScript(() => {
      window.__TREE_PERF__ = { frames: [] }
    })
    for (const size of ['1x1', '200x100', '50000x20000']) {
      await page.unrouteAll()
      await useFixture(page, size)
      await goto('/', { waitUntil: 'hydration' })
      await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
      const canvas = (await page.locator('.tree-view__canvas').boundingBox())!
      const footer = (await page.getByRole('contentinfo').boundingBox())!
      expect(footer.y + footer.height, size).toBeLessThanOrEqual(canvas.y + canvas.height)
      const fit = await page.evaluate(() => window.__TREE_PERF__!.fit!)
      expect(overlaps({ ...fit, x: canvas.x + fit.x, y: canvas.y + fit.y }, footer), size).toBe(false)
    }
  })

  test('fits the stats at 320 pixels wide without covering the star, the trunk, most of the pile or the zoom controls', async ({ page, goto }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await page.addInitScript(() => {
      window.__TREE_PERF__ = { frames: [] }
    })
    for (const size of ['empty', 'one', '1x1', '50000x20000']) {
      await page.unrouteAll()
      await useFixture(page, size)
      await goto('/', { waitUntil: 'hydration' })
      await page.waitForFunction(() => !!window.__TREE_PERF__?.fit)
      await tree(page).focus()
      await page.keyboard.press('-')
      await page.keyboard.press('0')
      const panel = (await page.locator('.tree-stats-plate').boundingBox())!
      expect(panel.x).toBeGreaterThanOrEqual(0)
      expect(panel.x + panel.width).toBeLessThanOrEqual(320)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
      for (const button of await page.locator('.tree-view__controls button').all()) {
        expect(overlaps(panel, (await button.boundingBox())!), `${size}: panel over a control`).toBe(false)
      }
      if (size !== 'empty') await expectTreeClearOf(page, panel, size)
    }
  })

  test('moves from gift to gift with the keyboard and opens the selected gift', async ({ page, goto }) => {
    await goto('/', { waitUntil: 'hydration' })
    await expect(tree(page)).toHaveAccessibleName(/presents and/)
    await page.waitForFunction(() => !!document.querySelector('.tree-view'))
    await tree(page).focus()
    await page.keyboard.press('ArrowRight')
    await expect(announcement(page)).toContainText(/^(Present|Ornament|Anonymous)/)
    const first = await announcement(page).textContent()
    await page.keyboard.press('ArrowDown')
    await expect(announcement(page)).not.toHaveText(first!)
    await expect(announcement(page)).toContainText('Press Enter to open its page.')
    const tag = page.locator('.tree-view__tag')
    await expect(tag).toBeVisible()
    const href = await tag.getByRole('link', { name: 'Open this gift\'s page' }).getAttribute('href')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(new RegExp(`${href}$`))
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  })

  test('reaches every control with Tab, in reading order', async ({ page, goto }) => {
    await goto('/', { waitUntil: 'hydration' })
    await expect(tree(page)).toHaveAccessibleName(/presents and/)
    const names: string[] = []
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab')
      names.push(await page.evaluate(() => {
        const el = document.activeElement as HTMLElement
        return el.getAttribute('aria-label') ?? el.textContent?.trim() ?? ''
      }))
    }
    expect(names).toEqual([
      'Skip to content',
      'Make a gift',
      'See all gifts',
      expect.stringMatching(/^Christmas tree with/),
      'Zoom in',
      'Zoom out',
      'Show the whole tree',
      expect.stringMatching(/^(Pause|Play) snow$/),
    ])
  })

  test('centres and tags the gift named in ?gift=', async ({ page, goto, request }) => {
    const gift = (await fixtureGifts(request)).find(g => !g.anonymous && g.kind === 'ornament')!
    await goto(`/?gift=${gift.id}`, { waitUntil: 'hydration' })
    const tag = page.locator('.tree-view__tag')
    await expect(tag).toContainText(`Ornament for ${gift.anonymous ? '' : gift.to.login}`)
    await expect(tag.getByRole('link', { name: 'Open this gift\'s page' })).toHaveAttribute('href', `/gift/${gift.id}`)
    await expect(tree(page)).toBeFocused()
    await tag.getByRole('button', { name: 'Close tag' }).click()
    await expect(tag).toHaveCount(0)

    const box = (await page.locator('.tree-view__canvas').boundingBox())!
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await expect(tag.getByRole('link', { name: 'Open this gift\'s page' })).toHaveAttribute('href', /^\/gift\/[0-9a-f]{20}$/)
    await expect(tag).toContainText(/Present for |Ornament for /)
  })

  test('says so when ?gift= names a gift that is not on the tree', async ({ page, goto }) => {
    await page.addInitScript(() => {
      window.__TREE_PERF__ = { frames: [] }
    })
    await goto('/?gift=00000000000000000000', { waitUntil: 'hydration' })
    await expect(page.getByText('That gift is not on the tree.')).toBeVisible()
    const views = await page.evaluate(() => window.__TREE_PERF__!.views!)
    expect(views[0]!.selected).toBe(-1)
    expect(views[0]!.scale).toBeLessThan(4)
  })

  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    test.describe(`with ${reducedMotion} motion`, () => {
      test.use({ reducedMotion })

      test('opens on the gift named in ?gift=, tagged, with no whole-tree frame and no animation', async ({ page, goto, request }) => {
        const gift = (await fixtureGifts(request, '2000x1000')).find(g => g.kind === 'present' && !g.anonymous)!
        await page.addInitScript(() => {
          window.__TREE_PERF__ = { frames: [] }
          const w = window as unknown as { __tagAtReady?: boolean, __settlingAtReady?: number }
          const poll = () => {
            if (window.__TREE_PERF__?.ready) {
              w.__tagAtReady = !!document.querySelector('.tree-view__tag')
              w.__settlingAtReady = window.__TREE_PERF__.settling ?? 0
            }
            else requestAnimationFrame(poll)
          }
          requestAnimationFrame(poll)
        })
        await useFixture(page, '2000x1000')
        await goto(`/?gift=${gift.id}`, { waitUntil: 'hydration' })
        await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
        await expect(page.locator('.tree-view__tag')).toContainText(`Present for ${gift.anonymous ? '' : gift.to.login}`)
        const result = await page.evaluate(() => ({ perf: structuredClone(window.__TREE_PERF__!), tag: (window as unknown as { __tagAtReady?: boolean }).__tagAtReady, settling: (window as unknown as { __settlingAtReady?: number }).__settlingAtReady }))
        const canvas = (await page.locator('.tree-view__canvas').boundingBox())!
        expect(result.perf.views!.length).toBeGreaterThan(0)
        for (const view of result.perf.views!) {
          expect(view.scale).toBeGreaterThanOrEqual(4)
          expect(view.selected).not.toBe(-1)
          expect(Math.abs(view.x - canvas.width / 2)).toBeLessThanOrEqual(2)
          expect(Math.abs(view.y - canvas.height / 2)).toBeLessThanOrEqual(2)
        }
        expect(result.tag).toBe(true)
        expect(result.perf.fades ?? 0).toBe(0)
        expect(result.settling).toBe(0)
        await expect(tree(page)).toBeFocused()
      })

      test(`moves to a gift on a tree already on screen ${reducedMotion === 'reduce' ? 'without' : 'with'} a cross-fade`, async ({ page, goto, request }) => {
        const gift = (await fixtureGifts(request, '2000x1000')).find(g => g.kind === 'present' && !g.anonymous)!
        await page.addInitScript(() => {
          window.__TREE_PERF__ = { frames: [] }
        })
        await useFixture(page, '2000x1000')
        await goto('/', { waitUntil: 'hydration' })
        await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
        await page.evaluate((id) => {
          const app = (document.querySelector('#__nuxt') as unknown as { __vue_app__: { config: { globalProperties: { $router: { push: (to: string) => void } } } } }).__vue_app__
          app.config.globalProperties.$router.push(`/?gift=${id}`)
        }, gift.id)
        await expect(page.locator('.tree-view__tag').getByRole('link', { name: 'Open this gift\'s page' })).toHaveAttribute('href', `/gift/${gift.id}`)
        expect(await page.evaluate(() => window.__TREE_PERF__!.fades ?? 0)).toBe(reducedMotion === 'reduce' ? 0 : 1)
      })
    })
  }

  test('shows a tag on hover', async ({ page, goto, request }) => {
    const gift = (await fixtureGifts(request)).find(g => !g.anonymous)!
    await goto(`/?gift=${gift.id}`, { waitUntil: 'hydration' })
    const tag = page.locator('.tree-view__tag')
    await expect(tag).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(tag).toHaveCount(0)
    const box = (await page.locator('.tree-view__canvas').boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await expect(tag).toBeVisible()
    await expect(tag.getByRole('link', { name: 'Open this gift\'s page' })).toHaveCount(0)
    await expect(tag).toContainText(/Present for |Ornament for /)
    for (const link of await tag.getByRole('link').all()) {
      expect(await link.getAttribute('href')).toBe(`https://github.com/${await link.textContent()}`)
    }
  })

  test('lays each hovered tag out once, in its own place and size, as its gift arrives', async ({ page, goto }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript(() => {
      window.__TREE_PERF__ = { frames: [] }
      const boxes: string[] = []
      Object.assign(window, { __tagBoxes: boxes })
      const sample = () => {
        const tag = document.querySelector('.tree-view__tag')
        if (tag && getComputedStyle(tag).visibility === 'visible') {
          const r = tag.getBoundingClientRect()
          const box = [r.x, r.y, r.width, r.height].map(Math.round).join(' ')
          if (boxes.at(-1) !== box) boxes.push(box)
        }
        requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    })
    await goto('/', { waitUntil: 'hydration' })
    await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
    await page.waitForFunction(() => document.fonts.status === 'loaded')
    const canvas = (await page.locator('.tree-view__canvas').boundingBox())!
    /** What the canvas draws, sampled small, so that the page's own settling is over before a tag is measured. */
    const view = () => page.evaluate(() => {
      const probe = Object.assign(document.createElement('canvas'), { width: 24, height: 24 })
      const context = probe.getContext('2d')!
      context.drawImage(document.querySelector<HTMLCanvasElement>('.tree-view__canvas')!, 0, 0, probe.width, probe.height)
      const data = context.getImageData(0, 0, probe.width, probe.height).data
      let hash = 0
      for (let i = 0; i < data.length; i += 4) hash = (Math.imul(hash, 31) + (data[i]! << 16 | data[i + 1]! << 8 | data[i + 2]!)) | 0
      return hash
    })
    let last = await view()
    await expect.poll(async () => {
      const now = await view()
      const still = now === last
      last = now
      return still
    }, { intervals: [200], timeout: 15_000 }).toBe(true)
    const boxes = () => page.evaluate(() => (window as unknown as { __tagBoxes: string[] }).__tagBoxes)
    const clearBoxes = () => page.evaluate(() => {
      (window as unknown as { __tagBoxes: string[] }).__tagBoxes.length = 0
    })
    const title = () => page.evaluate(() => document.querySelector('.tree-view__tag .visually-hidden')?.textContent?.trim() ?? null)
    const frames = (count: number) => page.evaluate((n) => {
      return new Promise<void>((resolve) => {
        const tick = () => n-- <= 0 ? resolve() : requestAnimationFrame(tick)
        requestAnimationFrame(tick)
      })
    }, count)
    const hovered: { title: string, boxes: string[] }[] = []
    for (const fx of [0.58, 0.5, 0.66]) {
      for (let fy = 0.35; fy <= 0.95 && hovered.length < 2; fy += 0.04) {
        await page.mouse.move(0, 0)
        await frames(1)
        await clearBoxes()
        await page.mouse.move(canvas.x + canvas.width * fx, canvas.y + canvas.height * fy)
        await page.waitForFunction(selector => !!document.querySelector(selector), '.tree-view__tag .visually-hidden', { timeout: 300 }).catch(() => {})
        const found = await title()
        if (!found || hovered.some(gift => gift.title === found)) continue
        await frames(2)
        hovered.push({ title: found, boxes: await boxes() })
      }
      if (hovered.length === 2) break
    }
    expect(hovered.map(gift => gift.title), 'two gifts to hover').toHaveLength(2)
    for (const gift of hovered) expect(gift.boxes, `the tag for ${gift.title}`).toHaveLength(1)
    expect(hovered[0]!.boxes, 'a tag in a place of its own').not.toEqual(hovered[1]!.boxes)
  })

  test('leaves some gifts out when zoomed far out, and says to zoom in', async ({ page, goto, request }) => {
    const { stats } = await fixtureTree(request)
    await goto('/', { waitUntil: 'hydration' })
    await tree(page).focus()
    for (let i = 0; i < 6; i++) await page.keyboard.press('-')
    const more = page.locator('.tree-stats-plate p').filter({ hasText: 'Zoom in to see more.' })
    await expect(more).toHaveText('Zoom in to see more.')
    await expect(announcement(page)).toHaveText('Zoom in to see more.')
    await expect(tree(page)).toBeFocused()
    await expect(stat(page, 'Presents')).toHaveText(`${stats.presents} sponsorships in all`)

    await page.keyboard.press('ArrowRight')
    await expect(announcement(page)).toContainText(/^(Present|Ornament|Anonymous)/)
    await expect(more).toBeHidden()
    await page.waitForTimeout(800)
    await expect(announcement(page)).not.toContainText('Zoom in')
  })

  test('ends on saying to zoom in when a zoom step comes after the view was already thinned', async ({ page, goto }) => {
    await goto('/', { waitUntil: 'hydration' })
    await tree(page).focus()
    const more = page.locator('.tree-stats-plate p').filter({ hasText: 'Zoom in to see more.' })
    for (let i = 0; i < 6 && !await more.isVisible(); i++) {
      await page.keyboard.press('-')
      await page.waitForTimeout(300)
    }
    await expect(announcement(page)).toHaveText('Zoom in to see more.')
    await page.keyboard.press('-')
    await expect(announcement(page)).toHaveText(/^Zoom \d+ of \d+\.$/)
    await expect(announcement(page)).toHaveText('Zoom in to see more.')
  })

  test('ends the stats panel at its last row, with only its own padding below, with and without the note to zoom in', async ({ page, goto }) => {
    const more = page.locator('.tree-stats-plate p').filter({ hasText: 'Zoom in to see more.' })
    const below = () => page.locator('.tree-stats-plate').evaluate((plate) => {
      const style = getComputedStyle(plate)
      const inner = plate.getBoundingClientRect().bottom - Number.parseFloat(style.borderBottomWidth)
      const rows = [...plate.querySelectorAll('.tree-stats > div'), ...[...plate.querySelectorAll('p')].filter(p => p.textContent!.trim())]
      return { space: inner - Math.max(...rows.map(row => row.getBoundingClientRect().bottom)), padding: Number.parseFloat(style.paddingBottom) }
    })
    for (const width of [320, 360, 390, 430]) {
      await page.setViewportSize({ width, height: 844 })
      await goto('/', { waitUntil: 'hydration' })
      await tree(page).focus()
      for (let i = 0; i < 8 && await more.isVisible(); i++) {
        await page.keyboard.press('+')
        await page.waitForTimeout(300)
      }
      await expect(more, `${width}`).toBeHidden()
      const shown = await below()
      expect(shown.space, `${width}, all shown`).toBeCloseTo(shown.padding, 1)
      for (let i = 0; i < 10 && !await more.isVisible(); i++) {
        await page.keyboard.press('-')
        await page.waitForTimeout(300)
      }
      await expect(more, `${width}`).toBeVisible()
      const thinned = await below()
      expect(thinned.space, `${width}, thinned`).toBeCloseTo(thinned.padding, 1)
    }
  })

  for (const { size, ...viewport } of [{ width: 320, height: 568, size: 'small' }, { width: 320, height: 640, size: 'small' }, { width: 390, height: 844, size: '50000x20000' }, { width: 1280, height: 800, size: '50000x20000' }]) {
    test(`shows the note to zoom in as a tab on the stats panel, with the panel still and the tree fitted clear of both from the first frame, at ${viewport.width} by ${viewport.height}`, async ({ page, goto }) => {
      await page.setViewportSize(viewport)
      await page.addInitScript(() => {
        window.__TREE_PERF__ = { frames: [] }
        const shifts: number[] = []
        Object.assign(window, { __shifts__: shifts })
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries() as (PerformanceEntry & { value: number, hadRecentInput: boolean })[]) {
            if (!entry.hadRecentInput) shifts.push(entry.value)
          }
        }).observe({ type: 'layout-shift', buffered: true })
      })
      if (size === 'small') {
        // The development server sends no font preloads, so a first load here has the fonts cached as a preload would.
        await goto('/', { waitUntil: 'hydration' })
        await page.waitForFunction(() => document.fonts.status === 'loaded')
      }
      else {
        await useFixture(page, size)
      }
      await goto('/', { waitUntil: 'hydration' })
      await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
      const note = page.locator('.tree-stats__more')
      await expect(note).toBeVisible()
      await expect(note).toHaveText('Zoom in to see more.')
      await page.waitForFunction(() => document.fonts.status === 'loaded')
      await page.waitForTimeout(500)
      expect(await page.evaluate(() => (window as unknown as { __shifts__: number[] }).__shifts__.reduce((sum, value) => sum + value, 0)), 'layout shift on load').toBeLessThan(0.01)

      const read = () => page.evaluate(() => {
        const rect = (el: Element) => {
          const r = el.getBoundingClientRect()
          return { x: r.x, y: r.y, width: r.width, height: r.height }
        }
        const plate = document.querySelector('.tree-stats-plate')!
        return { plate: rect(plate), border: Number.parseFloat(getComputedStyle(plate).borderTopWidth), note: rect(plate.querySelector('.tree-stats__more')!), fit: window.__TREE_PERF__!.fit! }
      })
      const loaded = await read()
      const { plate, note: tab } = loaded
      expect(tab.y, 'the tab above the panel').toBeLessThan(plate.y)
      expect(tab.y + tab.height, 'the tab on the panel\'s top edge').toBeGreaterThan(plate.y)
      expect(tab.y + tab.height, 'the tab on the panel\'s top edge').toBeLessThanOrEqual(plate.y + loaded.border + 0.5)
      expect(Math.abs(tab.x + tab.width - (plate.x + plate.width)), 'the tab at the panel\'s right').toBeLessThan(1)
      expect(tab.x, 'the tab inside the panel\'s width').toBeGreaterThan(plate.x)

      const canvas = (await page.locator('.tree-view__canvas').boundingBox())!
      const place = (box: Box) => ({ ...box, x: canvas.x + box.x, y: canvas.y + box.y })
      for (const [name, box] of [['panel', plate], ['note', tab]] as const) {
        expect(overlaps(box, place(loaded.fit.star!)), `the ${name} clear of the star`).toBe(false)
        expect(overlaps(box, place(loaded.fit.trunk!)), `the ${name} clear of the trunk`).toBe(false)
      }
      const pile = place(loaded.fit.pile!)
      const inner = { x: plate.x, y: plate.y + loaded.border, width: plate.width, height: plate.height - loaded.border }
      expect(overlapArea(inner, pile) + overlapArea(tab, pile), 'the panel and the note over the pile').toBeLessThanOrEqual(pile.width * pile.height * 0.25 + 1)

      await tree(page).focus()
      for (let i = 0; i < 8 && await note.isVisible(); i++) {
        await page.keyboard.press('+')
        await page.waitForTimeout(300)
      }
      await expect(note).toBeHidden()
      expect((await read()).plate, 'the panel with the note gone').toEqual(plate)
      await page.keyboard.press('0')
      await expect(note).toBeVisible()
      expect(await read(), 'the whole tree again').toEqual(loaded)
    })
  }

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })

    test('keeps the drawn tree as it is while the height changes, with no blank frame and no rebuild', async ({ page, goto }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.addInitScript(() => {
        window.__TREE_PERF__ = { frames: [] }
      })
      await goto('/', { waitUntil: 'hydration' })
      await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
      const pixels = (height: number) => page.evaluate((rows) => {
        const canvas = document.querySelector<HTMLCanvasElement>('.tree-view__canvas')!
        const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, Math.min(rows, canvas.height)).data
        let hash = 0
        for (let i = 0; i < data.length; i += 4) hash = (Math.imul(hash, 31) + (data[i]! << 16 | data[i + 1]! << 8 | data[i + 2]!)) | 0
        return hash
      }, height)
      let settled = await pixels(1200)
      await expect.poll(async () => {
        const now = await pixels(1200)
        const still = now === settled
        settled = now
        return still
      }, { intervals: [500] }).toBe(true)
      const before = await page.evaluate(() => ({ rebuilds: window.__TREE_PERF__!.rebuilds, fit: JSON.stringify(window.__TREE_PERF__!.fit), settling: window.__TREE_PERF__!.settling ?? 0 }))
      await page.evaluate(() => {
        const canvas = document.querySelector<HTMLCanvasElement>('.tree-view__canvas')!
        const probe = Object.assign(document.createElement('canvas'), { width: 24, height: 24 })
        const context = probe.getContext('2d', { willReadFrequently: true })!
        const blank: number[] = []
        Object.assign(window, { __blank__: blank })
        const check = () => {
          context.drawImage(canvas, 0, 0, probe.width, probe.height)
          const data = context.getImageData(0, 0, probe.width, probe.height).data
          const colours = new Set<number>()
          for (let i = 0; i < data.length; i += 4) colours.add(data[i]! << 16 | data[i + 1]! << 8 | data[i + 2]!)
          if (colours.size <= 1) blank.push(performance.now())
          requestAnimationFrame(check)
        }
        requestAnimationFrame(check)
      })
      for (const height of [720, 780, 720, 780, 720, 780]) {
        await page.setViewportSize({ width: 390, height })
        await page.waitForTimeout(60)
      }
      await page.waitForTimeout(600)
      expect(await page.evaluate(() => (window as unknown as { __blank__: number[] }).__blank__)).toEqual([])
      const after = await page.evaluate(() => ({ rebuilds: window.__TREE_PERF__!.rebuilds, fit: JSON.stringify(window.__TREE_PERF__!.fit), settling: window.__TREE_PERF__!.settling ?? 0 }))
      expect(after).toEqual(before)
      expect(await pixels(1200)).toBe(settled)
    })
  })

  test.describe('with nothing focused', () => {
    test('sends the first arrow key to the tree, focused with its ring', async ({ page, goto }) => {
      await goto('/', { waitUntil: 'hydration' })
      await expect(tree(page)).toHaveAccessibleName(/presents and/)
      // The development tools' overlay makes the page 24px taller than the viewport in dev only.
      await page.evaluate(() => document.querySelector('devframes-onboard')?.remove())
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(await page.evaluate(() => innerHeight))
      expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
      await page.keyboard.press('ArrowRight')
      await expect(tree(page)).toBeFocused()
      expect(await tree(page).evaluate(el => el.matches(':focus-visible'))).toBe(true)
      await expect(announcement(page)).toContainText(/^(Present|Ornament|Anonymous)/)
      await expect(page.locator('.tree-view__hint')).toBeVisible()
    })

    test('leaves character keys alone', async ({ page, goto }) => {
      await goto('/', { waitUntil: 'hydration' })
      await expect(tree(page)).toHaveAccessibleName(/presents and/)
      await page.evaluate(() => document.querySelector('devframes-onboard')?.remove())
      const before = await page.getByRole('button', { name: 'Zoom out' }).isEnabled()
      await page.keyboard.press('+')
      await page.keyboard.press('0')
      expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
      await expect(announcement(page)).toHaveText('')
      expect(await page.getByRole('button', { name: 'Zoom out' }).isEnabled()).toBe(before)
    })

    test('leaves arrow keys alone while a link has focus or a modifier is held', async ({ page, goto }) => {
      await goto('/', { waitUntil: 'hydration' })
      await expect(tree(page)).toHaveAccessibleName(/presents and/)
      await page.evaluate(() => document.querySelector('devframes-onboard')?.remove())
      await page.getByRole('link', { name: 'See all gifts' }).focus()
      await page.keyboard.press('ArrowDown')
      await expect(page.getByRole('link', { name: 'See all gifts' })).toBeFocused()
      await page.evaluate(() => (document.activeElement as HTMLElement).blur())
      await page.keyboard.press('Shift+ArrowDown')
      expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
      await expect(announcement(page)).toHaveText('')
    })

    test('focuses the tree on a pointer press', async ({ page, goto }) => {
      await goto('/', { waitUntil: 'hydration' })
      await expect(tree(page)).toHaveAccessibleName(/presents and/)
      const box = (await page.locator('.tree-view__canvas').boundingBox())!
      await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.3)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.35, { steps: 4 })
      await page.mouse.up()
      await expect(tree(page)).toBeFocused()
      await expect(page.locator('.tree-view__hint')).toHaveCount(0)
      await page.getByRole('link', { name: 'See all gifts' }).focus()
      await page.keyboard.press('Tab')
      await expect(tree(page)).toBeFocused()
      await expect(page.locator('.tree-view__hint')).toBeVisible()
    })

    test.describe('on a touch screen', () => {
      test.use({ hasTouch: true })

      test('focuses the tree on a touch drag', async ({ page, goto }) => {
        await goto('/', { waitUntil: 'hydration' })
        await expect(tree(page)).toHaveAccessibleName(/presents and/)
        const box = (await page.locator('.tree-view__canvas').boundingBox())!
        const at = { x: box.x + box.width * 0.85, y: box.y + box.height * 0.3 }
        const cdp = await page.context().newCDPSession(page)
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] })
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: at.x - 40, y: at.y + 30 }] })
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        await expect(tree(page)).toBeFocused()
      })
    })

    test('leaves arrow keys alone while a dialog or a tag is open', async ({ page, goto }) => {
      await page.addInitScript(() => {
        window.__TREE_PERF__ = { frames: [] }
      })
      await goto('/', { waitUntil: 'hydration' })
      await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
      await page.evaluate(() => document.querySelector('devframes-onboard')?.remove())
      await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<dialog id="test-dialog" open></dialog>'))
      await page.keyboard.press('ArrowDown')
      expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
      await page.evaluate(() => document.querySelector('#test-dialog')?.remove())
      const box = (await page.locator('.tree-view__canvas').boundingBox())!
      const fit = await page.evaluate(() => window.__TREE_PERF__!.fit!)
      await page.mouse.move(box.x + fit.x + fit.width / 2, box.y + fit.y + fit.height - 8)
      await expect(page.locator('.tree-view__tag')).toBeVisible()
      expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
      await page.keyboard.press('ArrowDown')
      expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
    })

    test.describe('on a page short enough to scroll', () => {
      test.use({ viewport: { width: 800, height: 380 } })

      test('keeps arrow keys scrolling the page', async ({ page, goto }) => {
        await goto('/', { waitUntil: 'hydration' })
        await expect(tree(page)).toHaveAccessibleName(/presents and/)
        expect(await page.evaluate(() => document.documentElement.scrollHeight > document.documentElement.clientHeight)).toBe(true)
        await page.keyboard.press('ArrowDown')
        expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
      })
    })
  })

  test.describe('stepping through a list of gifts', () => {
    async function setSequence(page: Page, ids: string[]) {
      await page.evaluate((list) => {
        const app = (document.querySelector('#__nuxt') as unknown as { __vue_app__: { config: { globalProperties: { $nuxt: { payload: { state: Record<string, unknown> } } } } } }).__vue_app__
        app.config.globalProperties.$nuxt.payload.state['$stree-sequence'] = list
      }, ids)
    }

    test('jumps to them with Find mine and steps through them on the tag, wrapping, skipping missing gifts', async ({ page, goto, request }) => {
      const { presents, ornaments } = await fixtureTree(request)
      const mine = [presents[3]!, '00000000000000000000', ornaments[5]!, presents[9]!]
      await goto('/', { waitUntil: 'hydration' })
      await expect(tree(page)).toHaveAccessibleName(/presents and/)
      const find = page.getByRole('button', { name: 'Find mine' })
      await expect(find).toHaveCount(0)
      await setSequence(page, mine)
      await find.click()
      const tag = page.locator('.tree-view__tag')
      await expect(tag.getByRole('link', { name: 'Open this gift\'s page' })).toHaveAttribute('href', `/gift/${mine[0]}`)
      const stepper = tag.getByRole('group', { name: 'Your gifts' })
      await expect(stepper).toContainText('1 of 3')
      const next = stepper.getByRole('button', { name: 'Next of your gifts' })
      const previous = stepper.getByRole('button', { name: 'Previous of your gifts' })
      for (const button of [next, previous]) {
        const box = (await button.boundingBox())!
        expect(box.width).toBeGreaterThanOrEqual(24)
        expect(box.height).toBeGreaterThanOrEqual(24)
      }
      await next.focus()
      await page.keyboard.press('Enter')
      await expect(stepper).toContainText('2 of 3')
      await expect(tag.getByRole('link', { name: 'Open this gift\'s page' })).toHaveAttribute('href', `/gift/${mine[2]}`)
      await expect(next).toBeFocused()
      await expect(announcement(page)).toContainText(/^2 of 3\. /)
      await page.keyboard.press('Enter')
      await page.keyboard.press('Enter')
      await expect(stepper).toContainText('1 of 3')
      await expect(next).toBeFocused()
      await previous.click()
      await expect(stepper).toContainText('3 of 3')
      await expect(tag.getByRole('link', { name: 'Open this gift\'s page' })).toHaveAttribute('href', `/gift/${mine[3]}`)
      await find.click()
      await expect(stepper).toContainText('1 of 3')

      await page.getByRole('link', { name: 'See all gifts' }).click()
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Every gift on the tree')
      await expect(page.getByRole('group', { name: 'Your gifts' })).toHaveCount(0)
      await page.getByRole('link', { name: /^View it:/ }).first().click()
      await expect(page).toHaveURL(/\/gift\//)
      await expect(page.getByRole('group', { name: 'Your gifts' })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Find mine' })).toHaveCount(0)
    })

    test('holds the tag it shows, with its focus, while the next gift loads', async ({ page, goto, request }) => {
      const { presents } = await fixtureTree(request)
      const [first, second] = [presents[3]!, presents[9]!]
      const next = (await fixtureGifts(request)).find(gift => gift.id === second)!
      await goto('/', { waitUntil: 'hydration' })
      await setSequence(page, [first, second])
      await page.getByRole('button', { name: 'Find mine' }).click()
      const tag = page.locator('.tree-view__tag')
      await expect(tag.getByRole('link', { name: 'Open this gift\'s page' })).toHaveAttribute('href', `/gift/${first}`)
      await expect(tag).toBeVisible()
      const step = tag.getByRole('button', { name: 'Next of your gifts' })
      await step.focus()
      const shown = (await tag.boundingBox())!
      let loaded = () => {}
      let release = () => {}
      await page.route(`**/gifts/${second}`, async (route) => {
        loaded()
        await new Promise<void>((resolve) => {
          release = resolve
        })
        await route.continue()
      })
      const requested = new Promise<void>((resolve) => {
        loaded = resolve
      })
      await page.keyboard.press('Enter')
      await requested
      await page.evaluate(() => new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      }))
      await expect(step).toBeFocused()
      expect(await tag.boundingBox()).toEqual(shown)
      release()
      await expect(tag).toContainText(`${next.kind === 'present' ? 'Present' : 'Ornament'} for ${next.to.login}`)
    })

    test('says a tag could not be loaded in place of the gift it showed before', async ({ page, goto, request }) => {
      const { presents } = await fixtureTree(request)
      const [first, second] = [presents[3]!, presents[9]!]
      const shown = (await fixtureGifts(request)).find(gift => gift.id === first)!
      await goto('/', { waitUntil: 'hydration' })
      await setSequence(page, [first, second])
      await page.getByRole('button', { name: 'Find mine' }).click()
      const tag = page.locator('.tree-view__tag')
      await expect(tag).toContainText(`Present for ${shown.to.login}`)
      await page.route(`**/gifts/${second}`, route => route.fulfill({ status: 500, body: '' }))
      await tag.getByRole('button', { name: 'Next of your gifts' }).click()
      await expect(tag).toContainText('This tag could not be loaded. Select the gift again to retry.')
      await expect(tag).not.toContainText(shown.to.login)
    })

    test('jumps to a single gift without a stepper and keeps the tag no wider at 320 pixels', async ({ page, goto, request }) => {
      await page.setViewportSize({ width: 320, height: 640 })
      const { presents } = await fixtureTree(request)
      await goto('/', { waitUntil: 'hydration' })
      await expect(tree(page)).toHaveAccessibleName(/presents and/)
      await setSequence(page, [presents[3]!])
      await page.getByRole('button', { name: 'Find mine' }).click()
      const tag = page.locator('.tree-view__tag')
      await expect(tag.getByRole('link', { name: 'Open this gift\'s page' })).toHaveAttribute('href', `/gift/${presents[3]}`)
      await expect(tag.getByRole('group', { name: 'Your gifts' })).toHaveCount(0)
      const single = (await tag.boundingBox())!.width
      await setSequence(page, [presents[3]!, presents[4]!])
      await expect(tag.getByRole('group', { name: 'Your gifts' })).toContainText('1 of 2')
      expect((await tag.boundingBox())!.width).toBe(single)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
      const panel = (await page.locator('.tree-stats-plate').boundingBox())!
      for (const button of await page.locator('.tree-view__controls button').all()) {
        expect(overlaps(panel, (await button.boundingBox())!)).toBe(false)
      }
    })
  })

  test.describe('zoom gestures', () => {
    /** The view after the next frame: its scale in device pixels per art pixel over the pixel ratio, and the world point under a CSS point of the canvas. */
    async function view(page: Page) {
      await page.evaluate(() => {
        window.__TREE_PERF__!.views = []
      })
      await page.waitForFunction(() => (window.__TREE_PERF__!.views?.length ?? 0) > 0)
      return page.evaluate(() => window.__TREE_PERF__!.views![0]!)
    }
    const under = (v: { scale: number, origin: { x: number, y: number } }, p: { x: number, y: number }) => ({ x: (p.x - v.origin.x) / v.scale, y: (p.y - v.origin.y) / v.scale })

    async function open(page: Page, goto: (url: string, options: { waitUntil: 'hydration' }) => Promise<unknown>) {
      await page.addInitScript(() => {
        window.__TREE_PERF__ = { frames: [] }
      })
      await goto('/', { waitUntil: 'hydration' })
      await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
      await page.evaluate(() => document.querySelector('devframes-onboard')?.remove())
      const canvas = (await page.locator('.tree-view__canvas').boundingBox())!
      const fit = await page.evaluate(() => window.__TREE_PERF__!.fit!)
      const pile = fit.pile!
      return { canvas, point: { x: pile.x + pile.width * 0.6, y: pile.y + pile.height * 0.5 } }
    }

    async function dispatch(page: Page, type: string, init: Record<string, unknown>, at: { x: number, y: number }) {
      return page.locator('.tree-view__canvas').evaluate((canvas, { type, init, at }) => {
        const box = canvas.getBoundingClientRect()
        const position = { clientX: box.left + at.x, clientY: box.top + at.y }
        const event = type === 'wheel'
          ? new WheelEvent('wheel', { bubbles: true, cancelable: true, ...position, ...init })
          : Object.assign(new Event(type, { bubbles: true, cancelable: true }), position, init)
        canvas.dispatchEvent(event)
        return event.defaultPrevented
      }, { type, init, at })
    }

    test('leaves the filled whole-tree view for whole-pixel scales on any zoom, anchored at the pointer, and comes back to it', async ({ page, goto }) => {
      const whole = (scale: number) => Number.isInteger(scale) || Number.isInteger(Math.round(1 / scale * 1e6) / 1e6)
      await useFixture(page, '2000x1000')
      const { point } = await open(page, goto)
      const filled = await view(page)
      expect(whole(filled.scale)).toBe(false)

      expect(await dispatch(page, 'wheel', { deltaY: -100 }, point)).toBe(true)
      const closer = await view(page)
      expect(whole(closer.scale)).toBe(true)
      expect(closer.scale).toBeGreaterThan(filled.scale)
      const a = under(filled, point)
      const b = under(closer, point)
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThanOrEqual(2 / closer.scale + 1)

      await page.getByRole('button', { name: 'Show the whole tree' }).click()
      expect((await view(page)).scale).toBe(filled.scale)
      await dispatch(page, 'wheel', { deltaY: 100 }, point)
      const further = await view(page)
      expect(whole(further.scale)).toBe(true)
      expect(further.scale).toBeLessThan(filled.scale)

      await tree(page).focus()
      await page.keyboard.press('0')
      expect((await view(page)).scale).toBe(filled.scale)
      await dispatch(page, 'wheel', { deltaY: 6.5 }, point)
      expect((await view(page)).scale).toBe(filled.scale)
      for (let i = 0; i < 12; i++) {
        await dispatch(page, 'wheel', { deltaY: 12.5 }, point)
        await page.waitForTimeout(16)
      }
      const scrolled = await view(page)
      expect(whole(scrolled.scale)).toBe(true)
      expect(scrolled.scale).toBeLessThan(filled.scale)

      await page.keyboard.press('0')
      await page.getByRole('button', { name: 'Zoom in' }).click()
      expect(whole((await view(page)).scale)).toBe(true)
    })

    test('zooms in a step towards a double-click, and out with Shift, without selecting the gift there', async ({ page, goto }) => {
      const { canvas, point } = await open(page, goto)
      const before = await view(page)
      await page.mouse.dblclick(canvas.x + point.x, canvas.y + point.y)
      const after = await view(page)
      expect(after.scale).toBeGreaterThan(before.scale)
      const a = under(before, point)
      const b = under(after, point)
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThanOrEqual(2 / after.scale + 1)
      await expect(page.getByRole('link', { name: 'Open this gift\'s page' })).toHaveCount(0)
      await expect(announcement(page)).toHaveText('')
      expect(after.selected).toBe(-1)
      await page.keyboard.down('Shift')
      await page.mouse.dblclick(canvas.x + point.x, canvas.y + point.y)
      await page.keyboard.up('Shift')
      expect((await view(page)).scale).toBeLessThan(after.scale)
      await expect(page.getByRole('link', { name: 'Open this gift\'s page' })).toHaveCount(0)
      await page.mouse.click(canvas.x + point.x, canvas.y + point.y)
      const picked = (await view(page)).selected
      expect(picked).not.toBe(-1)
      await page.mouse.move(canvas.x + 40, canvas.y + canvas.height / 2)
      await page.mouse.dblclick(canvas.x + 40, canvas.y + canvas.height / 2)
      expect((await view(page)).selected).toBe(picked)
      await expect(announcement(page)).not.toHaveText('No gift selected.')
    })

    test('still selects with a single click', async ({ page, goto }) => {
      const { canvas, point } = await open(page, goto)
      const started = Date.now()
      await page.mouse.click(canvas.x + point.x, canvas.y + point.y)
      await expect(page.getByRole('link', { name: 'Open this gift\'s page' })).toBeVisible()
      expect(Date.now() - started).toBeLessThan(2000)
    })

    test('zooms with Safari\'s pinch gestures, anchored at the pinch, and keeps the page from zooming', async ({ page, goto }) => {
      const { point } = await open(page, goto)
      const before = await view(page)
      expect(await dispatch(page, 'gesturestart', { scale: 1 }, point)).toBe(true)
      expect(await dispatch(page, 'gesturechange', { scale: 2.1 }, point)).toBe(true)
      const pinched = await view(page)
      expect(pinched.scale / before.scale).toBeGreaterThan(1.5)
      expect(pinched.scale / before.scale).toBeLessThan(3)
      const a = under(before, point)
      const b = under(pinched, point)
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThanOrEqual(2 / pinched.scale + 1)
      expect(await dispatch(page, 'wheel', { deltaY: 100 }, point)).toBe(true)
      expect((await view(page)).scale).toBe(pinched.scale)
      expect(await dispatch(page, 'gestureend', { scale: 2.1 }, point)).toBe(true)
      expect(await dispatch(page, 'wheel', { deltaY: 100 }, point)).toBe(true)
      expect((await view(page)).scale).toBeLessThan(pinched.scale)
    })

    test('zooms towards the pointer with a scroll, a step per notch of a wheel, and pans with a sideways scroll', async ({ page, goto }) => {
      const { point } = await open(page, goto)
      const before = await view(page)
      for (let i = 0; i < 12; i++) {
        expect(await dispatch(page, 'wheel', { deltaY: -12.5 }, point)).toBe(true)
        await page.waitForTimeout(16)
      }
      const scrolled = await view(page)
      expect(scrolled.scale).toBeGreaterThan(before.scale)
      const a = under(before, point)
      const b = under(scrolled, point)
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThanOrEqual(2 / scrolled.scale + 1)
      await dispatch(page, 'wheel', { deltaY: 100 }, point)
      expect(scrolled.scale / (await view(page)).scale).toBeGreaterThanOrEqual(1.3)
      const level = await view(page)
      await dispatch(page, 'wheel', { deltaX: 80.5, deltaY: 3 }, point)
      const panned = await view(page)
      expect(panned.scale).toBe(level.scale)
      expect(panned.origin.x).toBeLessThan(level.origin.x)
      expect(panned.origin.y).toBe(level.origin.y)
    })

    test('runs on only so far while a trackpad\'s scroll coasts', async ({ page, goto }) => {
      const { point } = await open(page, goto)
      const before = await view(page)
      const took = await page.locator('.tree-view__canvas').evaluate(async (canvas, at) => {
        const box = canvas.getBoundingClientRect()
        const started = performance.now()
        for (let i = 0; i < 10; i++) {
          canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: box.left + at.x, clientY: box.top + at.y, deltaY: -120.5 }))
          await new Promise(resolve => setTimeout(resolve, 16))
        }
        return performance.now() - started
      }, point)
      const after = await view(page)
      expect(after.scale).toBeGreaterThan(before.scale)
      expect(after.scale).toBeLessThan(16)
      expect(Math.log2(after.scale / before.scale)).toBeLessThanOrEqual((4 * took) / 1000 + 0.75)
    })

    test('stops at the closest zoom without passing the scroll to the page', async ({ page, goto }) => {
      const { point } = await open(page, goto)
      for (let i = 0; i < 40; i++) await dispatch(page, 'wheel', { deltaY: -100 }, point)
      const most = await view(page)
      await expect(page.getByRole('button', { name: 'Zoom in' })).toBeDisabled()
      expect(await dispatch(page, 'wheel', { deltaY: -100 }, point)).toBe(true)
      expect((await view(page)).scale).toBe(most.scale)
      expect(await page.evaluate(() => window.scrollY)).toBe(0)
    })

    test.describe('on a page short enough to scroll', () => {
      test.use({ viewport: { width: 800, height: 380 } })

      test('leaves a plain scroll to the page and still zooms with a pinch', async ({ page, goto }) => {
        const { point } = await open(page, goto)
        const before = await view(page)
        expect(await dispatch(page, 'wheel', { deltaY: 100 }, point)).toBe(false)
        expect((await view(page)).scale).toBe(before.scale)
        for (let i = 0; i < 12; i++) {
          expect(await dispatch(page, 'wheel', { deltaY: -30, ctrlKey: true }, point)).toBe(true)
          await page.waitForTimeout(16)
        }
        expect((await view(page)).scale).toBeGreaterThan(before.scale)
      })
    })
  })

  test('zooms with the buttons and the keyboard', async ({ page, goto }) => {
    await goto('/', { waitUntil: 'hydration' })
    const zoomIn = page.getByRole('button', { name: 'Zoom in' })
    const zoomOut = page.getByRole('button', { name: 'Zoom out' })
    await tree(page).focus()
    for (let i = 0; i < 20; i++) await page.keyboard.press('-')
    await expect(zoomOut).toBeDisabled()
    await zoomIn.click()
    await expect(zoomOut).toBeEnabled()
    await tree(page).focus()
    for (let i = 0; i < 20; i++) await page.keyboard.press('+')
    await expect(zoomIn).toBeDisabled()
    await page.keyboard.press('0')
    await expect(zoomIn).toBeEnabled()
  })

  for (const [locale, pattern] of [['en-US', /^\d+\.\d ft$/], ['en-GB', /^\d+\.\d m$/]] as const) {
    test.describe(`for an ${locale} visitor`, () => {
      test.use({ locale })

      test(`shows the tree height in ${locale === 'en-US' ? 'feet' : 'metres'} without a hydration mismatch`, async ({ page, goto }) => {
        const warnings: string[] = []
        page.on('console', (message) => {
          if (/hydrat/i.test(message.text())) warnings.push(message.text())
        })
        const response = await goto('/', { waitUntil: 'hydration' })
        const height = page.locator('.tree-stats > div').filter({ has: page.getByRole('term').filter({ hasText: 'Tree height' }) }).getByRole('definition')
        expect(await response!.text()).toMatch(new RegExp(pattern.source.replace('^', '>').replace('$', '<')))
        await expect(height).toHaveText(new RegExp(pattern.source.replace('$', ' tall$')))
        await expect(tree(page)).toHaveAccessibleName(/presents and/)
        await page.waitForTimeout(500)
        expect(warnings).toEqual([])
      })
    })
  }

  test('shows the night sky, never a black canvas, and says it is gathering the presents until the tree is drawn', async ({ page, goto }) => {
    await page.addInitScript(() => {
      window.__TREE_PERF__ = { frames: [] }
      const w = window as unknown as { __black: number, __samples: number, __goneBeforeReady?: boolean }
      w.__black = 0
      w.__samples = 0
      const sample = () => {
        const canvas = document.querySelector<HTMLCanvasElement>('.tree-view__canvas')
        const sized = canvas && (canvas.width !== 300 || canvas.height !== 150)
        const ctx = sized ? canvas.getContext('2d') : null
        if (canvas && ctx) {
          const [r, g, b, a] = ctx.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 4), 1, 1).data
          w.__samples++
          if (r === 0 && g === 0 && b === 0 && a === 255) w.__black++
        }
        if (!window.__TREE_PERF__?.ready) requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
      new MutationObserver(() => {
        if (w.__goneBeforeReady === undefined && document.querySelector('.home__status') && !document.querySelector('.home__status')!.textContent!.includes('Gathering the presents')) {
          w.__goneBeforeReady = !window.__TREE_PERF__?.ready
        }
      }).observe(document, { subtree: true, childList: true, characterData: true })
    })
    await goto('/', { waitUntil: 'hydration' })
    await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
    await expect(page.getByText('Gathering the presents')).toHaveCount(0)
    const result = await page.evaluate(() => {
      const w = window as unknown as { __black: number, __samples: number, __goneBeforeReady?: boolean }
      return { black: w.__black, samples: w.__samples, goneBeforeReady: w.__goneBeforeReady }
    })
    expect(result.samples).toBeGreaterThan(0)
    expect(result.black).toBe(0)
    expect(result.goneBeforeReady).toBe(false)
  })

  test('paints the whole backdrop in the first frame and settles the gifts in', async ({ page, goto }) => {
    await page.addInitScript(() => {
      window.__TREE_PERF__ = { frames: [] }
    })
    await goto('/', { waitUntil: 'hydration' })
    await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
    expect(await page.evaluate(() => window.__TREE_PERF__!.backdropCovered)).toBe(true)
    await expect.poll(() => page.evaluate(() => window.__TREE_PERF__!.settling ?? 0)).toBeGreaterThan(0)
  })

  test('moves near snow more than far snow with a pan, and grows and thins it with the zoom', async ({ page, goto }) => {
    await page.addInitScript(() => {
      window.__TREE_PERF__ = { frames: [], snow: { grow: 0, near: 0, farX: [], nearX: [] } }
    })
    await goto('/', { waitUntil: 'hydration' })
    await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
    const snow = () => page.evaluate(() => structuredClone(window.__TREE_PERF__!.snow!))
    const whole = await snow()
    expect(whole.grow).toBe(1)
    const surface = page.locator('.tree-view__surface')
    await surface.focus()
    for (let i = 0; i < 4; i++) await page.keyboard.press('+')
    await expect.poll(async () => (await snow()).grow).toBeGreaterThan(1)
    const near = await snow()
    expect(near.grow).toBeLessThanOrEqual(3)
    expect(near.near).toBeLessThan(whole.near)

    const box = (await surface.boundingBox())!
    const before = await snow()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2, { steps: 6 })
    await page.mouse.up()
    const after = await snow()
    const median = (xs: number[], ys: number[]) => {
      const d = xs.map((x, i) => Math.abs(ys[i]! - x)).sort((a, b) => a - b)
      return d[Math.floor(d.length / 2)]!
    }
    expect(median(before.nearX, after.nearX)).toBeGreaterThan(median(before.farX, after.farX) * 3)
    expect(median(before.farX, after.farX)).toBeGreaterThan(0)
  })

  test('keeps near snow off the selected gift as the flakes grow', async ({ page, goto, request }) => {
    const gift = (await fixtureGifts(request)).find(g => g.kind === 'present' && !g.anonymous)!
    await page.addInitScript(() => {
      window.__TREE_PERF__ = { frames: [], snow: { grow: 0, near: 0, farX: [], nearX: [] } }
    })
    await goto(`/?gift=${gift.id}`, { waitUntil: 'hydration' })
    await expect(page.locator('.tree-view__tag')).toBeVisible()
    for (let i = 0; i < 3; i++) await page.keyboard.press('+')
    await expect.poll(async () => (await page.evaluate(() => window.__TREE_PERF__!.snow!.grow))).toBeGreaterThan(1)
    let frames = 0
    let flakes = 0
    const deadline = Date.now() + 2500
    while (Date.now() < deadline) {
      const snow = await page.evaluate(() => structuredClone(window.__TREE_PERF__!.snow!))
      expect(snow.gifts!.length).toBeGreaterThan(0)
      for (const r of snow.gifts!) {
        for (const [x, y, size] of snow.drawn!) {
          expect(overlaps({ x, y, width: size, height: size }, r)).toBe(false)
        }
      }
      frames++
      flakes += snow.drawn!.length
      await page.waitForTimeout(50)
    }
    expect(frames).toBeGreaterThan(10)
    expect(flakes).toBeGreaterThan(0)
  })

  test('lets the snow fall without copying the tiles again for every frame', async ({ page, goto }) => {
    await page.addInitScript(() => {
      window.__TREE_PERF__ = { frames: [] }
      const w = window as unknown as { __blits: number, __blitFrames: number }
      w.__blits = 0
      w.__blitFrames = 0
      const drawImage = CanvasRenderingContext2D.prototype.drawImage as (...args: unknown[]) => void
      CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
        if (args[0] instanceof ImageBitmap) w.__blits++
        drawImage.apply(this, args)
      } as typeof CanvasRenderingContext2D.prototype.drawImage
      const raf = window.requestAnimationFrame.bind(window)
      window.requestAnimationFrame = callback => raf((time) => {
        const blits = w.__blits
        callback(time)
        if (w.__blits > blits) w.__blitFrames++
      })
    })
    await goto('/', { waitUntil: 'hydration' })
    await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
    await page.waitForTimeout(1000)
    const count = () => page.evaluate(() => ({ frames: window.__TREE_PERF__!.frames.length, blitFrames: (window as unknown as { __blitFrames: number }).__blitFrames }))
    const before = await count()
    await page.waitForTimeout(2000)
    const after = await count()
    const frames = after.frames - before.frames
    expect(frames).toBeGreaterThan(20)
    expect(after.blitFrames - before.blitFrames).toBeLessThan(frames / 4)
  })

  test('draws nothing and asks for nothing while the tab is hidden, and carries on when it is shown', async ({ page, goto }) => {
    await page.addInitScript(() => {
      window.__TREE_PERF__ = { frames: [] }
      window.__TREE_REFRESH_MS__ = 300
      const w = window as unknown as { __hidden: boolean }
      w.__hidden = false
      Object.defineProperty(document, 'hidden', { get: () => w.__hidden })
      Object.defineProperty(document, 'visibilityState', { get: () => (w.__hidden ? 'hidden' : 'visible') })
    })
    let polls = 0
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.endsWith('/tree')) polls++
    })
    await goto('/', { waitUntil: 'hydration' })
    await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
    const setHidden = (hidden: boolean) => page.evaluate((hidden) => {
      (window as unknown as { __hidden: boolean }).__hidden = hidden
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)
    const frames = () => page.evaluate(() => window.__TREE_PERF__!.frames.length)
    await setHidden(true)
    await page.waitForTimeout(300)
    const hiddenFrames = await frames()
    const hiddenPolls = polls
    await page.waitForTimeout(1500)
    expect(await frames()).toBe(hiddenFrames)
    expect(polls).toBe(hiddenPolls)
    await setHidden(false)
    await expect.poll(frames).toBeGreaterThan(hiddenFrames + 20)
    await expect.poll(() => polls).toBeGreaterThan(hiddenPolls)
  })

  test('draws no frames while the snow is paused', async ({ page, goto }) => {
    await page.addInitScript(() => {
      window.__TREE_PERF__ = { frames: [] }
    })
    await goto('/', { waitUntil: 'hydration' })
    await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
    await page.getByRole('button', { name: 'Pause snow' }).click()
    await page.mouse.move(0, 0)
    await page.waitForTimeout(600)
    const frames = await page.evaluate(() => window.__TREE_PERF__!.frames.length)
    await page.waitForTimeout(1500)
    expect(await page.evaluate(() => window.__TREE_PERF__!.frames.length)).toBe(frames)
  })

  test('keeps the snow playing after a trip to another page and back', async ({ page, goto }) => {
    await page.addInitScript(() => {
      window.__TREE_PERF__ = { frames: [] }
    })
    await goto('/', { waitUntil: 'hydration' })
    await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
    await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' }).click()
    await expect(page).toHaveURL(/\/privacy$/)
    await page.evaluate(() => {
      window.__TREE_PERF__ = { frames: [] }
    })
    await page.goBack()
    await expect(page).toHaveURL(/\/$/)
    await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
    await expect(page.getByRole('button', { name: /snow$/ })).toHaveText('Pause snow')
    await page.waitForTimeout(600)
    const frames = await page.evaluate(() => window.__TREE_PERF__!.frames.length)
    await expect.poll(() => page.evaluate(() => window.__TREE_PERF__!.frames.length)).toBeGreaterThan(frames + 20)
  })

  test.describe('at a pixel ratio of 2', () => {
    test.use({ deviceScaleFactor: 2, viewport: { width: 1280, height: 800 } })

    test('fills the canvas with the whole tree', async ({ page, goto }) => {
      await page.addInitScript(() => {
        window.__TREE_PERF__ = { frames: [] }
      })
      await useFixture(page, '50000x20000')
      await goto('/', { waitUntil: 'hydration' })
      await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
      await tree(page).focus()
      await page.keyboard.press('0')
      const canvas = (await page.locator('.tree-view__canvas').boundingBox())!
      const fit = await page.evaluate(() => window.__TREE_PERF__!.fit!)
      expect(fit.height).toBeGreaterThan(canvas.height * 0.9)
      expect(fit.y + fit.height).toBeLessThanOrEqual(canvas.height)
    })
  })

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false })

    test('says drawing the tree needs JavaScript and points to the list', async ({ page }) => {
      await page.goto('/')
      const note = page.getByText('Drawing the tree needs JavaScript.')
      await expect(note).toBeVisible()
      await expect(note.getByRole('link', { name: 'list of gifts' })).toHaveAttribute('href', '/gifts')
    })
  })

  test.describe('with reduced motion', () => {
    test.use({ reducedMotion: 'reduce' })

    test('paints the gifts without the dissolve', async ({ page, goto }) => {
      await page.addInitScript(() => {
        window.__TREE_PERF__ = { frames: [] }
      })
      await goto('/', { waitUntil: 'hydration' })
      await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
      await page.waitForTimeout(800)
      expect(await page.evaluate(() => window.__TREE_PERF__!)).toMatchObject({ backdropCovered: true })
      expect(await page.evaluate(() => window.__TREE_PERF__!.settling ?? 0)).toBe(0)
    })

    test('draws no frames once the tree is drawn', async ({ page, goto }) => {
      await page.addInitScript(() => {
        window.__TREE_PERF__ = { frames: [] }
      })
      await goto('/', { waitUntil: 'hydration' })
      await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
      await page.waitForTimeout(600)
      const frames = await page.evaluate(() => window.__TREE_PERF__!.frames.length)
      await page.waitForTimeout(1500)
      expect(await page.evaluate(() => window.__TREE_PERF__!.frames.length)).toBe(frames)
    })

    test('starts with the snow paused and lets it play', async ({ page, goto }) => {
      await goto('/', { waitUntil: 'hydration' })
      const toggle = page.getByRole('button', { name: /snow$/ })
      await expect(toggle).toHaveText('Play snow')
      await toggle.click()
      await expect(toggle).toHaveText('Pause snow')
      await page.reload()
      await expect(page.getByRole('button', { name: /snow$/ })).toHaveText('Pause snow')
    })

    test('starts paused and lets the snow play when the site\'s storage refuses writes', async ({ page, goto }) => {
      const errors: string[] = []
      page.on('pageerror', error => errors.push(error.message))
      await page.addInitScript(() => {
        Storage.prototype.setItem = () => {
          throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
        }
      })
      await goto('/', { waitUntil: 'hydration' })
      const toggle = page.getByRole('button', { name: /snow$/ })
      await expect(toggle).toHaveText('Play snow')
      await toggle.click()
      await expect(toggle).toHaveText('Pause snow')
      await toggle.click()
      await expect(toggle).toHaveText('Play snow')
      expect(errors).toEqual([])
    })
  })

  test('follows a change to the reduced-motion setting until the visitor chooses', async ({ page, goto }) => {
    await goto('/', { waitUntil: 'hydration' })
    const toggle = page.getByRole('button', { name: /snow$/ })
    await expect(toggle).toHaveText('Pause snow')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(toggle).toHaveText('Play snow')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await expect(toggle).toHaveText('Pause snow')
  })

  test('keeps the visitor\'s choice when the reduced-motion setting changes', async ({ page, goto }) => {
    await goto('/', { waitUntil: 'hydration' })
    const toggle = page.getByRole('button', { name: /snow$/ })
    await toggle.click()
    await expect(toggle).toHaveText('Play snow')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await expect(toggle).toHaveText('Play snow')
    await toggle.click()
    await expect(toggle).toHaveText('Pause snow')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.waitForTimeout(300)
    await expect(toggle).toHaveText('Pause snow')
  })

  test('starts with the snow playing and pauses it', async ({ page, goto }) => {
    await goto('/', { waitUntil: 'hydration' })
    const toggle = page.getByRole('button', { name: /snow$/ })
    await expect(toggle).toHaveText('Pause snow')
    await toggle.click()
    await expect(toggle).toHaveText('Play snow')
  })
})

test.describe('a gift\'s tag', () => {
  const directions = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]] as const
  const obstacles = ['.tree-view__controls', '.tree-stats-plate', '.tree-stats__more', '.home__intro', '.site-footer']

  /** The selected gift's centre, relative to the canvas, as last drawn, once the view holds still. */
  async function selectedGift(page: Page) {
    let settled = ''
    await expect.poll(async () => {
      await page.evaluate(() => {
        window.__TREE_PERF__!.views = []
      })
      await page.waitForFunction(() => (window.__TREE_PERF__!.views ?? []).length > 0)
      const now = JSON.stringify(await page.evaluate(() => window.__TREE_PERF__!.views!.at(-1)!))
      const still = now === settled
      settled = now
      return still
    }, { intervals: [200] }).toBe(true)
    return JSON.parse(settled) as { x: number, y: number }
  }

  /** The point furthest in a direction where a tap reaches the canvas past the panels and controls, if any. */
  async function tappableEdge(page: Page, [dx, dy]: readonly [number, number]) {
    return await page.evaluate(({ dx, dy }) => {
      const canvas = document.querySelector('.tree-view__canvas')!
      const box = canvas.getBoundingClientRect()
      const reaches = (x: number, y: number) => [[0, 0], [-16, -16], [16, -16], [-16, 16], [16, 16]].every(([ox, oy]) => document.elementFromPoint(x + ox!, y + oy!) === canvas)
      const centre = { x: box.left + box.width / 2, y: box.top + box.height / 2 }
      let point: { x: number, y: number } | null = null
      let best = -Infinity
      for (let x = box.left + 24; x <= box.right - 24; x += 8) {
        for (let y = box.top + 24; y <= box.bottom - 24; y += 8) {
          const score = dx * (x - centre.x) + dy * (y - centre.y) - Math.abs(dy * (x - centre.x) - dx * (y - centre.y)) * 0.01
          if (score > best && reaches(x, y)) {
            best = score
            point = { x, y }
          }
        }
      }
      return point
    }, { dx, dy })
  }

  for (const viewport of [{ width: 1440, height: 900 }, { width: 320, height: 568 }]) {
    for (const stepper of [false, true]) {
      test(`stays whole and clear of the controls, the panels and the footer for a gift at each edge and corner at ${viewport.width} by ${viewport.height}${stepper ? ', with the stepper' : ''}`, async ({ page, goto, request }) => {
        test.setTimeout(180_000)
        await page.setViewportSize(viewport)
        await page.addInitScript(() => {
          window.__TREE_PERF__ = { frames: [] }
        })
        const gift = (await fixtureGifts(request)).find(g => g.kind === 'present' && !g.anonymous)!
        const ids = stepper ? (await fixtureTree(request)).presents : []
        const tag = page.locator('.tree-view__tag')
        const open = async (path: string) => {
          await goto(path, { waitUntil: 'hydration' })
          await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
          if (stepper) {
            await page.evaluate(list => Object.assign((window as unknown as { useNuxtApp: () => { payload: { state: Record<string, unknown> } } }).useNuxtApp().payload.state, { '$stree-sequence': list }), ids)
            await expect(page.getByRole('button', { name: 'Find mine' })).toBeVisible()
          }
        }
        const drag = async (from: { x: number, y: number }, to: { x: number, y: number }) => {
          if (Math.hypot(to.x - from.x, to.y - from.y) < 24) return
          await page.mouse.move(from.x, from.y)
          await page.mouse.down()
          await page.mouse.move(to.x, to.y, { steps: 8 })
          await page.mouse.up()
        }
        const expectClear = async (label: string) => {
          await expect(tag.getByRole('link', { name: 'Open this gift\'s page' }), label).toBeVisible()
          if (stepper) await expect(tag.getByRole('group', { name: 'Your gifts' }), label).toBeVisible()
          let last = ''
          await expect.poll(async () => {
            const now = JSON.stringify(await tag.boundingBox())
            const still = now === last
            last = now
            return still
          }, { intervals: [400] }).toBe(true)
          const canvas = (await page.locator('.tree-view__canvas').boundingBox())!
          const box = (await tag.boundingBox())!
          expect(box.x, `${label}: inside the view`).toBeGreaterThanOrEqual(canvas.x)
          expect(box.y, `${label}: inside the view`).toBeGreaterThanOrEqual(canvas.y)
          expect(box.x + box.width, `${label}: inside the view`).toBeLessThanOrEqual(canvas.x + canvas.width)
          expect(box.y + box.height, `${label}: inside the view`).toBeLessThanOrEqual(canvas.y + canvas.height)
          for (const selector of obstacles) {
            const element = page.locator(selector)
            if (!await element.isVisible()) continue
            expect(overlaps(box, (await element.boundingBox())!), `${label}: clear of ${selector}`).toBe(false)
          }
          const shown = await selectedGift(page)
          expect(overlaps(box, { x: canvas.x + shown.x - 2, y: canvas.y + shown.y - 2, width: 4, height: 4 }), `${label}: off its gift`).toBe(false)
        }

        /** Whether the selected gift is under a panel its tag has hidden, and if so, that the tag had no other room and that the tag and the gift are uncovered. */
        const underYielded = async (label: string) => {
          const canvas = (await page.locator('.tree-view__canvas').boundingBox())!
          const shown = await selectedGift(page)
          const gift = { x: canvas.x + shown.x - 2, y: canvas.y + shown.y - 2, width: 4, height: 4 }
          let under = false
          for (const selector of ['.home__intro', '.tree-stats-plate']) {
            const panel = page.locator(selector)
            if (!await panel.isVisible() && overlaps(gift, (await panel.boundingBox())!)) under = true
          }
          if (!under) return false
          expect(await page.evaluate(() => window.__TREE_PERF__!.settledUnderYielded), `${label}: under a hidden panel only when no place clear of it had room`).toBe(true)
          expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y) === document.querySelector('.tree-view__canvas'), { x: canvas.x + shown.x, y: canvas.y + shown.y }), `${label}: the gift uncovered`).toBe(true)
          const box = (await tag.boundingBox())!
          expect(await tag.evaluate((el, b) => [[0.02, 0.02], [0.98, 0.02], [0.5, 0.5], [0.02, 0.98], [0.98, 0.98]].every(([fx, fy]) => el.contains(document.elementFromPoint(b.x + b.width * fx!, b.y + b.height * fy!))), box), `${label}: the whole tag uncovered`).toBe(true)
          return true
        }

        await open('/')
        const tappable = []
        for (const direction of directions) tappable.push(await tappableEdge(page, direction))
        let tapped = 0
        for (const [d, direction] of directions.entries()) {
          const label = `towards ${direction.join(',')}`
          await open(`/?gift=${gift.id}`)
          await expect(tag.getByRole('link', { name: 'Open this gift\'s page' })).toBeVisible()
          const canvas = (await page.locator('.tree-view__canvas').boundingBox())!
          const start = await selectedGift(page)
          const corner = { x: canvas.x + canvas.width / 2 + direction[0] * (canvas.width / 2 - 24), y: canvas.y + canvas.height / 2 + direction[1] * (canvas.height / 2 - 24) }
          await drag({ x: canvas.x + start.x, y: canvas.y + start.y }, corner)
          await expectClear(`dragged ${label}`)

          const target = tappable[d]
          if (!target) continue
          await open(`/?gift=${gift.id}`)
          await expect(tag.getByRole('link', { name: 'Open this gift\'s page' })).toBeVisible()
          const from = await selectedGift(page)
          await drag({ x: canvas.x + from.x, y: canvas.y + from.y }, target)
          await expectClear(`dragged near ${label}`)
          if (await underYielded(`dragged near ${label}`)) continue
          const moved = await selectedGift(page)
          await page.keyboard.press('Escape')
          await expect(tag).toHaveCount(0)
          await page.mouse.click(canvas.x + moved.x, canvas.y + moved.y)
          await expectClear(`tapped ${label}`)
          tapped++
        }
        if (viewport.width > 320 || !stepper) expect(tapped, 'taps checked').toBeGreaterThan(0)
      })
    }
  }

  test.describe('with the focus on the page', () => {
    test('closes a pinned tag with Escape after a panel takes the focus from the tree', async ({ page, goto, request }) => {
      const gift = (await fixtureGifts(request)).find(g => g.kind === 'present' && !g.anonymous)!
      await goto(`/?gift=${gift.id}`, { waitUntil: 'hydration' })
      const tag = page.locator('.tree-view__tag')
      await expect(tag.getByRole('link', { name: 'Open this gift\'s page' })).toBeVisible()
      await page.getByRole('heading', { level: 1 }).click()
      expect(await page.evaluate(() => document.activeElement === document.body), 'the page has the focus').toBe(true)
      await expect(tag).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(tag).toHaveCount(0)
      expect(await page.evaluate(() => document.activeElement === document.body), 'the focus stays where it was').toBe(true)
    })

    test('leaves Escape in a text field alone', async ({ page, goto, request }) => {
      const gift = (await fixtureGifts(request)).find(g => g.kind === 'present' && !g.anonymous)!
      await goto(`/?gift=${gift.id}`, { waitUntil: 'hydration' })
      const tag = page.locator('.tree-view__tag')
      await expect(tag.getByRole('link', { name: 'Open this gift\'s page' })).toBeVisible()
      // The tree's page has no text field of its own.
      await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<input id="test-field" aria-label="Test field">'))
      await page.locator('#test-field').fill('a gift')
      await page.keyboard.press('Escape')
      await expect(tag.getByRole('link', { name: 'Open this gift\'s page' })).toBeVisible()
      expect(await page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.value), 'the field has the focus still').toBe('a gift')
    })
  })

  test.describe('in a browser without Element.checkVisibility', () => {
    for (const { size, ...viewport } of [{ width: 320, height: 568, size: 'small' }, { width: 1280, height: 800, size: '50000x20000' }]) {
      test(`stays clear of the panels and the note to zoom in for a gift selected on the thinned first frame, with the view settling, at ${viewport.width} by ${viewport.height}`, async ({ page, goto }) => {
        await page.setViewportSize(viewport)
        await page.addInitScript(() => {
          window.__TREE_PERF__ = { frames: [] }
          delete (Element.prototype as Partial<Element>).checkVisibility
        })
        const errors: string[] = []
        page.on('pageerror', error => errors.push(error.message))
        if (size !== 'small') await useFixture(page, size)
        await goto('/', { waitUntil: 'hydration' })
        await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
        expect(await page.evaluate(() => 'checkVisibility' in Element.prototype)).toBe(false)
        const note = page.locator('.tree-stats__more')
        await expect(note).toBeVisible()

        const tag = page.locator('.tree-view__tag')
        const canvas = (await page.locator('.tree-view__canvas').boundingBox())!
        const fit = await page.evaluate(() => window.__TREE_PERF__!.fit!)
        const points = await page.evaluate(({ fit, canvas }) => {
          const target = document.querySelector('.tree-view__canvas')
          const found: { x: number, y: number }[] = []
          for (const box of [fit.pile!, fit]) {
            for (let y = box.y + box.height - 2; y > box.y; y -= 3) {
              for (let x = box.x + 2; x < box.x + box.width; x += 3) {
                if (document.elementFromPoint(canvas.x + x, canvas.y + y) === target) found.push({ x: canvas.x + x, y: canvas.y + y })
              }
            }
          }
          return found
        }, { fit, canvas })
        let at: { x: number, y: number } | undefined
        for (const point of points) {
          await page.mouse.move(point.x, point.y)
          if (await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(!!document.querySelector('.tree-view__tag')))))) {
            at = point
            break
          }
        }
        expect(at, 'a gift to select').toBeDefined()
        await page.mouse.click(at!.x, at!.y)
        await expect(tag.getByRole('link', { name: 'Open this gift\'s page' })).toBeVisible()

        const view = () => page.evaluate(() => JSON.stringify(window.__TREE_PERF__!.views?.at(-1) ?? null))
        let held = 0
        let lastView = ''
        await expect.poll(async () => {
          const now = await view()
          held = now === lastView ? held + 1 : 0
          lastView = now
          return held
        }, { intervals: [200] }).toBeGreaterThanOrEqual(2)
        expect(JSON.parse(lastView), 'the drawn view').not.toBeNull()
        expect(await page.evaluate(() => window.__TREE_PERF__!.thinned), 'still thinned').toBe(true)
        expect(errors, 'errors in the page').toEqual([])
        const box = (await tag.boundingBox())!
        expect(box.x, 'inside the view').toBeGreaterThanOrEqual(canvas.x)
        expect(box.y, 'inside the view').toBeGreaterThanOrEqual(canvas.y)
        expect(box.x + box.width, 'inside the view').toBeLessThanOrEqual(canvas.x + canvas.width)
        expect(box.y + box.height, 'inside the view').toBeLessThanOrEqual(canvas.y + canvas.height)
        for (const selector of obstacles) {
          const element = page.locator(selector)
          if (!await element.isVisible()) continue
          expect(overlaps(box, (await element.boundingBox())!), `clear of ${selector}`).toBe(false)
        }
      })
    }
  })
})
