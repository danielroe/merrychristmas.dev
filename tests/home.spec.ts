import { expect, test } from '@nuxt/test-utils/playwright'
import type { Locator, Page } from '@playwright/test'
import { api, fakeGitHubServer, signIn } from './support/fake-github'

const server = fakeGitHubServer('home')
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

type Box = { x: number, y: number, width: number, height: number }

function overlaps(a: Box, b: Box) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\/(avatars\.githubusercontent\.com|github\.com)\//, route => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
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
})

function account(page: Page) {
  return page.locator('#account-controls')
}

async function layoutShift(page: Page) {
  return await page.evaluate(() => (window as unknown as { __shifts__: number[] }).__shifts__.reduce((sum, value) => sum + value, 0))
}

async function openTree(page: Page, path = '/') {
  await page.goto(path)
  await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)
  await page.waitForFunction(() => document.fonts.status === 'loaded')
}

/** Waits until a box stops moving, and returns it. */
async function still(locator: Locator) {
  let last = ''
  await expect.poll(async () => {
    const now = JSON.stringify(await locator.boundingBox())
    const same = now === last
    last = now
    return same
  }, { intervals: [400] }).toBe(true)
  return JSON.parse(last) as Box
}

/** Replaces the session the page holds, as signing in or out in another tab and fetching it again would. */
async function setSession(page: Page, session: unknown) {
  await page.evaluate((value) => {
    const app = (document.querySelector('#__nuxt') as unknown as { __vue_app__: { config: { globalProperties: { $nuxt: { payload: { state: Record<string, unknown> } } } } } }).__vue_app__
    app.config.globalProperties.$nuxt.payload.state['$snuxt-session'] = value
  }, session)
}

let present = ''

/** Places the first of the user's sponsorships under the tree as a public present, so Find mine has something to find. */
async function placePresents(page: Page, count = 6) {
  const sponsorships = (await api(page, 'GET', '/api/account/sponsorships')).json as { id: string }[]
  expect((await api(page, 'POST', '/api/account/presents', { presents: sponsorships.slice(0, count).map(s => ({ id: s.id, anonymous: false })) })).status).toBe(200)
}

test('places public presents to look at', async ({ page }) => {
  await signIn(page, 'erin')
  await placePresents(page)
  const gifts = (await api(page, 'GET', '/api/account/gifts')).json as { id: string, kind: string, pending: boolean }[]
  present = gifts.find(g => g.kind === 'present' && !g.pending)!.id
  expect(gifts.filter(g => !g.pending).length).toBeGreaterThan(1)
})

test('names the page and its share card in the server HTML', async ({ request }) => {
  const html = await (await request.get('/')).text()
  const meta = (attribute: string, name: string) => new RegExp(`<meta[^>]*\\b${attribute}="${name}"[^>]*>`).exec(html)?.[0].match(/\bcontent="([^"]*)"/)?.[1]
  expect(html).toMatch(/<title>merrychristmas\.dev<\/title>/)
  expect(meta('property', 'og:title')).toBe('Merry Christmas to everyone who makes open source')
  expect(meta('name', 'description')).toBe('Thank the people behind your dependencies.')
  expect(meta('property', 'og:description')).toBe('Thank the people behind your dependencies.')
  expect(html).not.toContain('Christmas tree of thanks')
})

test('has no header and no account controls on the tree signed out, so the first stop after the skip link is Make a gift', async ({ page }) => {
  for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    const label = `at ${viewport.width}`
    await page.setViewportSize(viewport)
    await openTree(page)
    await expect(page.getByRole('banner'), label).toHaveCount(0)
    await expect(page.getByRole('navigation'), label).toHaveCount(0)
    await expect(account(page), label).toHaveCount(0)
    await expect(page.getByRole('link', { name: /sign in/i }), label).toHaveCount(0)
    await expect(page.locator('a[href^="/auth/"]'), label).toHaveCount(0)
    expect(await page.evaluate(() => document.querySelector('.site__skip')?.nextElementSibling?.id), label).toBe('main')
    expect((await page.locator('.tree-view__canvas').boundingBox())!.y, `${label}: the canvas starts at the top`).toBe(0)
    await page.keyboard.press('Tab')
    await expect(page.getByRole('link', { name: 'Skip to content' }), label).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('link', { name: 'Make a gift', exact: true }), label).toBeFocused()
  }
})

test('has no header on the tree signed in, with the account controls on the canvas straight after the skip link', async ({ page }) => {
  await signIn(page, 'erin')
  const control = account(page).locator('summary')
  for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    const label = `at ${viewport.width}`
    await page.setViewportSize(viewport)
    await openTree(page)
    await expect(page.getByRole('banner'), label).toHaveCount(0)
    await expect(page.getByRole('navigation', { name: 'Main' }), label).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'merrychristmas.dev, home', exact: true }), label).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'All gifts', exact: true }), label).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Discover', exact: true }), label).toHaveCount(0)
    await expect(page.getByRole('navigation', { name: 'Account' }), label).toBeVisible()
    expect(await page.evaluate(() => document.getElementById('account-controls')?.previousElementSibling?.textContent), label).toBe('Skip to content')

    const canvas = (await page.locator('.tree-view__canvas').boundingBox())!
    expect(canvas.y, `${label}: the canvas starts at the top`).toBe(0)
    const box = (await control.boundingBox())!
    expect(await account(page).boundingBox(), `${label}: the toggle itself, with no surface around it`).toEqual(box)
    expect(box.y, `${label}: the control at the top of the canvas`).toBeGreaterThanOrEqual(canvas.y)
    expect(box.y + box.height, `${label}: the control at the top of the canvas`).toBeLessThanOrEqual(canvas.y + 80)
    expect(box.x + box.width, `${label}: the control on screen`).toBeLessThanOrEqual(viewport.width)
    for (const panel of [...viewport.width < 768 ? [] : ['.home__intro'], '.tree-stats-plate', '.tree-view__controls']) {
      expect(overlaps(box, (await page.locator(panel).boundingBox())!), `${label}: the control clear of ${panel}`).toBe(false)
    }
    const fit = await page.evaluate(() => window.__TREE_PERF__!.fit!)
    const place = (b: Box) => ({ ...b, x: canvas.x + b.x, y: canvas.y + b.y })
    expect(overlaps(box, place(fit.star!)), `${label}: the controls clear of the star`).toBe(false)
    expect(overlaps(box, place(fit.trunk!)), `${label}: the controls clear of the trunk`).toBe(false)
    expect(await page.evaluate(() => document.documentElement.scrollWidth), label).toBeLessThanOrEqual(viewport.width)

    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    await expect(control, label).toBeFocused()
  }
})

test('opens the panel with Make a gift, a link to /discover, hidden from assistive technology', async ({ page }) => {
  for (const width of [320, 390, 1280]) {
    const label = `at ${width}`
    await page.setViewportSize({ width, height: 800 })
    await openTree(page)
    const action = page.locator('.home__intro').getByRole('link', { name: 'Make a gift', exact: true })
    await expect(action, label).toHaveAccessibleName('Make a gift')
    await expect(action, label).toHaveText('Make a gift')
    await expect(action, label).toHaveAttribute('href', '/discover')
    await expect(action, label).toHaveAttribute('class', /button--primary/)
    expect(await action.ariaSnapshot(), label).toBe('- link "Make a gift":\n  - /url: /discover')
    await expect(action.locator('svg'), label).toHaveAttribute('aria-hidden', 'true')
  }
})

test('puts the present of the stats panel beside Make a gift, from 384 pixels wide', async ({ page }) => {
  for (const width of [390, 1280]) {
    const label = `at ${width}`
    await page.setViewportSize({ width, height: 800 })
    await openTree(page)
    const action = page.locator('.home__intro').getByRole('link', { name: 'Make a gift', exact: true })
    const icon = action.locator('svg')
    await expect(icon, label).toBeVisible()
    const read = await action.evaluate((link) => {
      const svg = link.querySelector('svg')!
      const stat = document.querySelector('.tree-stats__row--present dt svg')!
      const range = document.createRange()
      range.selectNodeContents(link)
      const text = [...range.getClientRects()].filter(r => r.width > 0 && r.height > 12).at(-1)!
      const box = svg.getBoundingClientRect()
      const button = link.getBoundingClientRect()
      return {
        same: svg.innerHTML === stat.innerHTML && svg.getAttribute('viewBox') === stat.getAttribute('viewBox'),
        size: [box.width, box.height],
        before: box.right <= text.left,
        inside: box.left >= button.left && box.right <= button.right && box.top >= button.top && box.bottom <= button.bottom,
      }
    })
    expect(read, label).toEqual({ same: true, size: [24, 24], before: true, inside: true })
  }
})

test('drops that present below 384 pixels wide, where the two panel actions need the whole row', async ({ page }) => {
  for (const width of [320, 360]) {
    const label = `at ${width}`
    await page.setViewportSize({ width, height: 800 })
    await openTree(page)
    const action = page.locator('.home__intro').getByRole('link', { name: 'Make a gift', exact: true })
    await expect(action.locator('svg'), label).toHaveCount(1)
    await expect(action.locator('svg'), label).toBeHidden()
  }
})

test('puts the account control in the panel\'s top-right corner, on the row of Merry Christmas, below 48rem signed in', async ({ page }) => {
  await signIn(page, 'erin')
  const control = account(page).locator('summary')
  for (const viewport of [{ width: 320, height: 568 }, { width: 320, height: 800 }, { width: 390, height: 844 }, { width: 480, height: 800 }, { width: 767, height: 1024 }]) {
    const label = `at ${viewport.width} by ${viewport.height}`
    await page.setViewportSize(viewport)
    await openTree(page)
    await expect(control, label).toBeVisible()
    const read = await page.evaluate(() => {
      const rect = (r: DOMRect) => ({ x: r.left, y: r.top, width: r.width, height: r.height })
      const texts = (selector: string) => {
        const range = document.createRange()
        range.selectNodeContents(document.querySelector(selector)!)
        return [...range.getClientRects()].filter(r => r.width > 0).map(rect)
      }
      const intro = document.querySelector<HTMLElement>('.home__intro')!
      const box = intro.getBoundingClientRect()
      const inner = { x: box.left + intro.clientLeft, y: box.top + intro.clientTop, width: intro.clientWidth, height: intro.clientHeight }
      const toggle = document.querySelector<HTMLElement>('#account-controls summary')!
      const wrapper = document.getElementById('account-controls')!
      const fit = window.__TREE_PERF__!.fit!
      const canvas = document.querySelector('.tree-view__canvas')!.getBoundingClientRect()
      const place = (b: { x: number, y: number, width: number, height: number }) => ({ ...b, x: canvas.left + b.x, y: canvas.top + b.y })
      return {
        inner,
        toggle: rect(toggle.getBoundingClientRect()),
        wrapper: rect(wrapper.getBoundingClientRect()),
        greeting: texts('.home__greeting'),
        rest: texts('.home__for'),
        links: [...document.querySelectorAll('.home__links a')].map(a => rect(a.getBoundingClientRect())),
        star: place(fit.star!),
        trunk: place(fit.trunk!),
      }
    })
    const { inner, toggle: box, wrapper } = read
    expect(wrapper, `${label}: the toggle itself, with no surface around it`).toEqual(box)
    expect(box.x, `${label}: inside the panel's border`).toBeGreaterThanOrEqual(inner.x)
    expect(box.y, `${label}: inside the panel's border`).toBeGreaterThanOrEqual(inner.y)
    expect(box.x + box.width, `${label}: inside the panel's border`).toBeLessThanOrEqual(inner.x + inner.width + 0.5)
    expect(box.y + box.height, `${label}: inside the panel's border`).toBeLessThanOrEqual(inner.y + inner.height)
    expect(inner.x + inner.width - (box.x + box.width), `${label}: in the right corner`).toBeLessThan(1)
    expect(box.y - inner.y, `${label}: in the top corner`).toBeLessThan(1)
    expect(new Set(read.greeting.map(r => Math.round(r.y))).size, `${label}: Merry Christmas on one line`).toBe(1)
    for (const r of read.greeting) {
      expect(r.y < box.y + box.height && box.y < r.y + r.height, `${label}: on the row of Merry Christmas`).toBe(true)
    }
    for (const [i, r] of [...read.greeting, ...read.rest].entries()) expect(overlaps(r, box), `${label}: clear of the heading's text, part ${i}`).toBe(false)
    for (const [i, r] of read.links.entries()) expect(overlaps(r, box), `${label}: clear of link ${i}`).toBe(false)
    expect(overlaps(read.star, box), `${label}: clear of the star`).toBe(false)
    expect(overlaps(read.trunk, box), `${label}: clear of the trunk`).toBe(false)

    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    await expect(control, label).toBeFocused()
    const ring = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement
      const style = getComputedStyle(el)
      const reach = Number.parseFloat(style.outlineOffset) + Number.parseFloat(style.outlineWidth)
      const r = el.getBoundingClientRect()
      const panel = document.querySelector<HTMLElement>('.home__intro')!
      const b = panel.getBoundingClientRect()
      return el.matches(':focus-visible') && r.left - reach >= b.left && r.top - reach >= b.top && r.right + reach <= b.right && r.bottom + reach <= b.bottom
    })
    expect(ring, `${label}: the focus ring inside the panel's border`).toBe(true)
  }
})

test('opens the panel with Merry Christmas on one line, read as one sentence with the line under it', async ({ page }) => {
  for (const width of [320, 360, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await openTree(page)
    const heading = page.getByRole('heading', { level: 1 })
    await expect(heading).toHaveAccessibleName('Merry Christmas to everyone who makes open source')
    const read = await heading.evaluate((h) => {
      const walker = document.createTreeWalker(h, NodeFilter.SHOW_TEXT)
      const texts: Text[] = []
      while (walker.nextNode()) texts.push(walker.currentNode as Text)
      const lines = (node: Text) => {
        const range = document.createRange()
        range.selectNodeContents(node)
        return [...new Set([...range.getClientRects()].filter(r => r.width > 0).map(r => Math.round(r.top)))]
      }
      const box = (node: Text) => {
        const range = document.createRange()
        range.selectNodeContents(node)
        return range.getBoundingClientRect()
      }
      const greeting = texts.find(t => t.data.trim() === 'Merry Christmas')!
      const rest = texts.find(t => t.data.trim() === 'to everyone who makes open source')!
      const ellipsis = texts.find(t => t.data.includes('…'))
      const style = getComputedStyle(greeting.parentElement!)
      const panel = h.closest('section')!.getBoundingClientRect()
      return {
        greetingLines: lines(greeting).length,
        greetingInPanel: box(greeting).right <= panel.right,
        restBelow: box(rest).top >= box(greeting).bottom - 1,
        ellipsisHidden: !!ellipsis?.parentElement?.closest('[aria-hidden="true"]'),
        breaks: h.querySelectorAll('br').length,
        face: style.fontFamily.split(',')[0]!.replaceAll('"', '').trim(),
        size: Number.parseFloat(style.fontSize),
        loaded: [...document.fonts].some(font => font.family.replaceAll('"', '') === 'Jersey 10' && font.status === 'loaded'),
      }
    })
    expect(read, `at ${width}`).toEqual({ greetingLines: 1, greetingInPanel: true, restBelow: true, ellipsisHidden: true, breaks: 0, face: 'Jersey 10', size: expect.any(Number), loaded: true })
    expect(read.size, `at ${width}`).toBeGreaterThanOrEqual(width < 360 ? 28 : width < 640 ? 36 : 48)
  }
})

for (const { room, ...viewport } of [{ width: 320, height: 568, room: false }, { width: 390, height: 844, room: true }, { width: 1280, height: 800, room: true }]) {
  test(`keeps a gift's tag out from under the account controls and the open account menu at ${viewport.width} by ${viewport.height}`, async ({ page }) => {
    await signIn(page, 'erin')
    await page.setViewportSize(viewport)
    await openTree(page, `/?gift=${present}`)
    const tag = page.locator('.tree-view__tag')
    await expect(tag.getByRole('link', { name: 'Open this gift\'s page' })).toBeVisible()
    await expect(tag.getByRole('group', { name: 'Your gifts' })).toBeVisible()
    const canvas = (await page.locator('.tree-view__canvas').boundingBox())!
    const gift = async () => {
      await page.evaluate(() => {
        window.__TREE_PERF__!.views = []
      })
      await page.waitForFunction(() => (window.__TREE_PERF__!.views ?? []).length > 0)
      return await page.evaluate(() => window.__TREE_PERF__!.views!.at(-1)!)
    }
    const from = await gift()
    await page.mouse.move(canvas.x + from.x, canvas.y + from.y)
    await page.mouse.down()
    await page.mouse.move(canvas.x + canvas.width - 40, canvas.y + 40, { steps: 8 })
    await page.mouse.up()

    const expectClear = async (label: string, menu: boolean) => {
      const box = await still(tag)
      const obstacles = [(await account(page).boundingBox())!]
      if (menu) obstacles.push((await account(page).locator('.account-menu__panel').boundingBox())!)
      for (const obstacle of obstacles) expect(overlaps(box, obstacle), `${label}: the tag clear of the account controls and the menu`).toBe(false)
      expect(box.y + box.height, `${label}: inside the view`).toBeLessThanOrEqual(canvas.y + canvas.height)
      const shown = await gift()
      expect(overlaps({ x: canvas.x + shown.x - 2, y: canvas.y + shown.y - 2, width: 4, height: 4 }, box), `${label}: off its gift`).toBe(false)
      for (const control of await tag.locator('a, button').all()) {
        const hit = await control.evaluate((el) => {
          const r = el.getBoundingClientRect()
          return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
        })
        expect(hit, `${label}: ${await control.textContent() || await control.getAttribute('aria-label')} uncovered`).toBe(true)
      }
    }
    await expectClear('dragged towards the account controls', false)
    await account(page).locator('summary').click()
    await expect(account(page).getByRole('link', { name: 'Your gifts' })).toBeVisible()
    if (room) {
      await expect(tag.getByRole('link', { name: 'Open this gift\'s page' })).toBeVisible()
      await expectClear('with the menu open', true)
    }
    else {
      await expect(tag).toBeHidden()
      await expect(tag.getByRole('link', { name: 'Open this gift\'s page' })).toBeHidden()
    }
    await page.keyboard.press('Escape')
    await expect(account(page).getByRole('link', { name: 'Your gifts' })).toBeHidden()
    await expect(tag.getByRole('link', { name: 'Open this gift\'s page' })).toBeVisible()
    await expectClear('with the menu closed again', false)
  })
}

test('keeps the page still as it loads, signed out and signed in, and when the session changes', async ({ page }) => {
  await signIn(page, 'erin')
  const session = (await api(page, 'GET', '/api/_auth/session')).json as { user: unknown }
  expect(session.user).toBeTruthy()
  for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(viewport)
    const boxes: Record<string, Box[]> = {}
    for (const signedIn of [true, false]) {
      const label = `${signedIn ? 'signed in' : 'signed out'} at ${viewport.width}`
      if (!signedIn) await page.context().clearCookies()
      await openTree(page)
      await page.waitForTimeout(1000)
      expect(await layoutShift(page), label).toBeLessThan(0.01)
      boxes[label] = await Promise.all(['.home__intro', '.tree-view__canvas'].map(async s => (await page.locator(s).boundingBox())!))
    }
    expect(boxes[`signed in at ${viewport.width}`], `the panel and the canvas at ${viewport.width}`).toEqual(boxes[`signed out at ${viewport.width}`])

    const before = await layoutShift(page)
    await setSession(page, session)
    await expect(account(page).locator('summary')).toBeVisible()
    await page.waitForTimeout(500)
    expect(await layoutShift(page) - before, `as the session arrives at ${viewport.width}`).toBeLessThan(0.01)
    await setSession(page, {})
    await expect(account(page)).toHaveCount(0)
    await page.waitForTimeout(500)
    expect(await layoutShift(page) - before, `as the session ends at ${viewport.width}`).toBeLessThan(0.01)
  }
})

test('drops the account controls and Find mine from the tree when the session ends', async ({ page }) => {
  await signIn(page, 'erin')
  await openTree(page)
  await expect(account(page).locator('summary')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Find mine' })).toBeVisible()
  await setSession(page, {})
  await expect(account(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Find mine' })).toHaveCount(0)
})

test('puts Make a gift and See all gifts on one row inside the panel on a phone', async ({ page }) => {
  for (const width of [320, 360, 390, 430]) {
    const label = `at ${width} pixels wide`
    await page.setViewportSize({ width, height: 844 })
    await openTree(page)
    const read = await page.evaluate(() => {
      const rect = (el: Element) => {
        const r = el.getBoundingClientRect()
        return { x: r.x, y: r.y, width: r.width, height: r.height }
      }
      const [gift, all] = [...document.querySelectorAll('.home__links > *')].map(rect)
      return {
        gift: gift!,
        all: all!,
        greeting: rect(document.querySelector('.home__greeting')!),
        forWhom: rect(document.querySelector('.home__for')!),
        links: rect(document.querySelector('.home__links')!),
        panel: rect(document.querySelector('.home__intro')!),
      }
    })
    expect(read.all.x, `${label}: beside Make a gift`).toBeGreaterThanOrEqual(read.gift.x + read.gift.width)
    expect(read.all.y, `${label}: on the same row`).toBeLessThan(read.gift.y + read.gift.height)
    expect(read.all.x + read.all.width, `${label}: inside the panel`).toBeLessThanOrEqual(read.panel.x + read.panel.width)
    expect(read.forWhom.y - (read.greeting.y + read.greeting.height), `${label}: room under Merry Christmas`).toBeGreaterThanOrEqual(3)
    expect(read.links.y - (read.forWhom.y + read.forWhom.height), `${label}: room above the links`).toBeGreaterThanOrEqual(9)
  }
})

test('keeps the tree controls and the stats clear of each other on a phone, with Find mine and the snow button', async ({ page }) => {
  await signIn(page, 'erin')
  await placePresents(page, 1)
  for (const { width, oneRow } of [{ width: 320, oneRow: false }, { width: 360, oneRow: true }, { width: 375, oneRow: true }, { width: 390, oneRow: true }, { width: 430, oneRow: true }]) {
    const label = `at ${width} pixels wide`
    await page.setViewportSize({ width, height: 844 })
    await openTree(page)
    await expect(page.getByRole('button', { name: 'Find mine' }), label).toBeVisible()
    await expect(page.getByRole('button', { name: /^(Pause|Play) snow$/ }), label).toBeVisible()
    expect((await page.locator('.tree-view__wide').boundingBox())!.width, `${label}: the snow label is clipped`).toBeLessThan(2)
    const plate = (await page.locator('.tree-stats-plate').boundingBox())!
    for (const [i, control] of (await page.locator('.tree-view__controls > *').all()).entries()) {
      expect(overlaps(plate, (await control.boundingBox())!), `${label}: the stats over control ${i}`).toBe(false)
    }
    const middles = await page.evaluate(() => [...document.querySelectorAll('.tree-view__controls > *')].map((control) => {
      const box = control.getBoundingClientRect()
      return Math.round(box.y + box.height / 2)
    }))
    if (oneRow) expect(new Set(middles).size, `${label}: all the controls on one row`).toBe(1)
  }
  await page.setViewportSize({ width: 1280, height: 800 })
  await openTree(page)
  expect((await page.locator('.tree-view__wide').boundingBox())!.width, 'the snow button is named in full on a wide screen').toBeGreaterThan(20)
})

for (const width of [320, 390, 600, 767]) {
  test(`lays out the panel and fits the tree the same signed in and signed out at ${width} pixels wide`, async ({ page }) => {
    await signIn(page, 'alice')
    const cookies = await page.context().cookies()
    for (const height of [568, 640, 844]) {
      const label = `at ${width} by ${height}`
      await page.setViewportSize({ width, height })
      const read: unknown[] = []
      for (const signedIn of [false, true]) {
        await page.context().clearCookies()
        if (signedIn) await page.context().addCookies(cookies)
        await openTree(page)
        await expect(account(page), label).toHaveCount(signedIn ? 1 : 0)
        read.push(await page.evaluate(() => {
          const { x, y, width, height } = document.querySelector('.home__intro')!.getBoundingClientRect()
          return { intro: { x, y, width, height }, fit: window.__TREE_PERF__!.fit }
        }))
      }
      expect(read[1], `${label}: signed in as signed out`).toEqual(read[0])
    }
  })
}
