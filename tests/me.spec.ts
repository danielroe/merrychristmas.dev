import { readFileSync } from 'node:fs'
import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page, Response } from '@playwright/test'
import { api, fakeGitHubServer, signIn } from './support/fake-github'

const server = fakeGitHubServer('me')
server.updateWorld((world) => {
  world.accounts.push({ id: 9600, login: 'me-refused', type: 'User' })
  world.codes['me-refused'] = 'me-refused'
  world.sponsorships['me-refused'] = [{ id: 'S_kwDOMeRefused01', createdAt: '2025-01-01T00:00:00Z', to: 'maintainer-one' }]
  world.accounts.push({ id: 9601, login: 'me-polled', type: 'User' })
  world.codes['me-polled'] = 'me-polled'
  world.sponsorships['me-polled'] = [
    { id: 'S_kwDOMePolled001', createdAt: '2025-01-01T00:00:00Z', to: 'maintainer-one' },
    { id: 'S_kwDOMePolled002', createdAt: '2025-02-01T00:00:00Z', to: 'old-timer' },
  ]
  world.accounts.push({ id: 9602, login: 'me-loaded', type: 'User' })
  world.codes['me-loaded'] = 'me-loaded'
  world.sponsorships['me-loaded'] = [{ id: 'S_kwDOMeLoaded001', createdAt: '2025-03-01T00:00:00Z', to: 'maintainer-one' }]
  world.accounts.push({ id: 9603, login: 'me-toast', type: 'User' })
  world.codes['me-toast'] = 'me-toast'
  world.sponsorships['me-toast'] = Array.from({ length: 16 }, (_, i) => ({ id: `S_kwDOMeToast${String(i + 1).padStart(4, '0')}`, createdAt: '2025-01-01T00:00:00Z', to: `maint-${130 + i}` }))
  for (const [id, login] of [[9604, 'me-phone-390'], [9605, 'me-phone-320']] as const) {
    world.accounts.push({ id, login, type: 'User' })
    world.codes[login] = login
    world.sponsorships[login] = [
      { id: `S_kwDOMePhone${id}1`, createdAt: '2022-03-04T10:00:00Z', to: 'maintainer-one' },
      { id: `S_kwDOMePhone${id}2`, createdAt: '2026-12-01T00:00:00Z', to: 'tiny-org' },
      { id: `S_kwDOMePhone${id}3`, createdAt: '2025-01-01T00:00:00Z', to: 'maint-001' },
    ]
  }
})
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

const FIRST_LOAD_TIMEOUT = 30_000
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

const consoleErrors = new WeakMap<Page, string[]>()

test.afterEach(async ({ page }) => {
  expect(consoleErrors.get(page)).toEqual([])
})

test.beforeEach(async ({ page }) => {
  const errors: string[] = []
  consoleErrors.set(page, errors)
  page.on('console', (message) => {
    if (message.type() === 'error' && /status of 429/.test(message.text()) && /\/api\/account\/(received|declined)$/.test(message.location().url)) return
    if (message.type() === 'error' && /status of 401/.test(message.text()) && /\/api\/account\/sponsorships$/.test(message.location().url)) return
    if (message.type() === 'error' || /hydration/i.test(message.text())) errors.push(message.text())
  })
  await page.route(/^https:\/\/(avatars\.githubusercontent\.com|github\.com)\//, route => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
  await page.addInitScript(() => {
    const shifts: number[] = []
    Object.assign(window, { __shifts__: shifts })
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number, hadRecentInput: boolean })[]) {
        if (!entry.hadRecentInput) shifts.push(entry.value)
      }
    }).observe({ type: 'layout-shift', buffered: true })
  })
})

async function layoutShift(page: Page) {
  return await page.evaluate(() => (window as unknown as { __shifts__: number[] }).__shifts__.reduce((sum, value) => sum + value, 0))
}

async function scrollTo(page: Page, y: number) {
  await page.evaluate(top => window.scrollTo({ top, behavior: 'instant' }), y)
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(y)
}

test('places a present and an ornament to show', async ({ page }) => {
  await signIn(page, 'alice')
  const sponsorships = (await api(page, 'GET', '/api/account/sponsorships')).json as { id: string, to: { login: string } }[]
  const one = sponsorships.find(s => s.to.login === 'maintainer-one')!
  expect((await api(page, 'POST', '/api/account/presents', { presents: [{ id: one.id, anonymous: false }] })).status).toBe(200)
  expect((await api(page, 'POST', '/api/account/ornaments', { to: 'helper', message: 'thanks', anonymous: false })).status).toBe(201)
})

test('renders gifts from the database on the server and keeps the layout still while sponsorships load', async ({ page }) => {
  await signIn(page, 'alice')
  const html = await (await page.request.get('/me')).text()
  expect(html).toContain('Present for maintainer-one')
  expect(html).toContain('Ornament for helper')
  expect(html).not.toContain('Reading your gifts')

  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/account/sponsorships', async (route) => {
    await held
    await route.continue()
  })
  await page.goto('/me')
  const presents = page.getByRole('region', { name: 'Your presents' })
  await expect(presents.getByRole('list').first()).toHaveAttribute('aria-busy', 'true')
  await expect(presents.getByRole('status')).toHaveText('Loading your sponsorships.')
  await expect(presents.locator('.row-skeleton')).toHaveCount(2)
  release()
  await expect(presents.locator('.items > li')).toHaveCount(3, { timeout: FIRST_LOAD_TIMEOUT })
  await expect(presents.getByRole('status')).toHaveText('')
  await expect(presents.getByRole('list').first()).not.toHaveAttribute('aria-busy', /./)
  expect(await layoutShift(page)).toBeLessThan(0.01)
})

test('puts Place all above the first row, in room the skeleton keeps for it', async ({ page }) => {
  await signIn(page, 'alice')
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/account/sponsorships', async (route) => {
    await held
    await route.continue()
  })
  await page.goto('/me')
  const presents = page.getByRole('region', { name: 'Your presents' })
  const slot = presents.locator('.account__place-all')
  await expect(presents.locator('.row-skeleton')).toHaveCount(2)
  const kept = (await slot.boundingBox())!
  const firstRow = (await presents.locator('.items > li').first().boundingBox())!
  release()
  const placeAll = presents.getByRole('button', { name: 'Place all 2 under the tree' })
  await expect(placeAll).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT })
  const button = (await placeAll.boundingBox())!
  expect(button.y).toBe(kept.y)
  expect(button.height).toBeLessThanOrEqual(kept.height)
  expect(button.y + button.height).toBeLessThanOrEqual(firstRow.y)
  expect((await presents.locator('.items > li').first().boundingBox())!.y).toBe(firstRow.y)
  expect(await layoutShift(page)).toBeLessThan(0.01)
})

test('shows the way to discover, drawn on a bare patch of snow, when there is nothing to place', async ({ page }) => {
  await signIn(page, 'carol')
  const presents = page.getByRole('region', { name: 'Your presents' })
  const empty = presents.locator('.account-empty')
  await expect(empty).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT })
  await expect(empty).toContainText('Nothing to place yet')
  await expect(empty.getByRole('link', { name: 'Find a dev to sponsor' })).toHaveAttribute('href', '/discover')
  await expect(empty.locator('svg')).toHaveAttribute('aria-hidden', 'true')
  await expect(presents.locator('.items')).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Your ornaments' })).toContainText('You have not hung any ornaments yet.')
  await expect(page.getByRole('region', { name: 'Gifts for you' })).toContainText('Nothing has been placed for you yet.')
  expect(await layoutShift(page)).toBeLessThan(0.01)
})

test('says the gifts placed for you could not be read, instead of that none were', async ({ page }) => {
  await signIn(page, 'dave')
  await page.goto('/me')
  const received = page.getByRole('region', { name: 'Gifts for you' })
  const empty = received.getByText('Nothing has been placed for you yet.')
  await expect(empty).toBeVisible()

  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/account/received', async (route) => {
    await held
    await route.fulfill({ status: 429, contentType: 'application/json', headers: { 'retry-after': '40' }, body: JSON.stringify({ statusCode: 429, message: 'Too many requests. Wait a moment and try again.' }) })
  })
  await received.getByRole('switch', { name: 'No gifts for me' }).click()
  await received.getByRole('button', { name: 'Yes, remove them' }).click()
  await expect(received).toContainText('Reading the gifts placed for you.')
  await expect(empty).toHaveCount(0)

  await page.evaluate(() => (window as unknown as { __shifts__: number[] }).__shifts__.splice(0))
  release()
  await expect(received.getByRole('alert')).toHaveText('Too many requests. Wait a moment and try again.')
  await expect(empty).toHaveCount(0)
  expect(await layoutShift(page)).toBeLessThan(0.01)
})

test('says the ornaments your recipients removed could not be read, instead of that you hung none', async ({ page }) => {
  await signIn(page, 'carol')
  await page.goto('/me')
  const ornaments = page.getByRole('region', { name: 'Your ornaments' })
  await expect(ornaments).toContainText('You have not hung any ornaments yet.')

  await page.route('**/api/account/declined', route => route.fulfill({ status: 429, contentType: 'application/json', headers: { 'retry-after': '40' }, body: JSON.stringify({ statusCode: 429, message: 'Too many requests. Wait a moment and try again.' }) }))
  await page.getByRole('link', { name: 'Discover' }).first().click()
  await expect(page.getByRole('heading', { name: 'Choose what to scan' })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { level: 1, name: 'Your presents and ornaments' })).toBeVisible()
  await expect(ornaments.getByRole('alert')).toHaveText('Too many requests. Wait a moment and try again.')
  await expect(ornaments).not.toContainText('You have not hung any ornaments yet.')
})

test('ends the header at the lead paragraph, with no room kept for a message', async ({ page }) => {
  await signIn(page, 'carol')
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/me')
    await expect(page.locator('.account-empty')).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT })
    const gap = await page.evaluate(() => {
      const header = document.querySelector('.account__header')!
      const lead = [...header.querySelectorAll('.account__lead')].at(-1)!
      return Math.round(header.getBoundingClientRect().bottom - lead.getBoundingClientRect().bottom)
    })
    expect(gap, `at ${width}`).toBe(0)
  }
})

async function openToastAccount(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height })
  await page.goto('/me')
  const presents = page.getByRole('region', { name: 'Your presents' })
  await expect(presents.locator('.items > li').first()).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT })
  await expect(presents.locator('.row-skeleton')).toHaveCount(0, { timeout: FIRST_LOAD_TIMEOUT })
  return {
    status: page.getByRole('main').getByRole('status').first(),
    place: presents.getByRole('button', { name: /^Place under the tree/ }),
  }
}

test('shows a message over the rows, from the status region on the page before it, without moving a row', async ({ page }) => {
  await signIn(page, 'me-toast')
  for (const width of [1280, 390]) {
    const { status, place } = await openToastAccount(page, width, 700)
    await expect(status).toHaveText('')
    await status.evaluate(el => Object.assign(window, { __status__: el }))
    await place.last().scrollIntoViewIfNeeded()
    const { boxes } = presentRows(page)
    const rowTops = async () => (await boxes()).map(box => box.y)
    const before = await rowTops()
    const shiftBefore = await layoutShift(page)

    await place.last().click()
    await expect(status).toHaveText('Placed 1 present under the tree.')
    await expect(status, `at ${width}`).toBeInViewport({ ratio: 1 })
    expect(await status.evaluate(el => el === (window as unknown as { __status__: Element }).__status__)).toBe(true)
    expect(await rowTops(), `at ${width}`).toEqual(before)
    expect(await layoutShift(page) - shiftBefore, `at ${width}`).toBeLessThan(0.01)
  }
})

test('lets taps through the message, and its close button take them only once it has settled', async ({ page }) => {
  await signIn(page, 'me-toast')
  const { status, place } = await openToastAccount(page, 390, 844)
  interface Hit { at: number, text: string, close: boolean, through: boolean }
  await status.evaluate((status) => {
    const toast = status.parentElement!
    const hits: Hit[] = []
    Object.assign(window, { __hits__: hits })
    const centre = (el: Element) => {
      const box = el.getBoundingClientRect()
      return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
    }
    new MutationObserver(() => {
      const close = toast.querySelector('button')
      const text = status.textContent!.trim()
      hits.push({ at: performance.now(), text, close: !!close && close.contains(centre(close)), through: !text || !toast.contains(centre(status)) })
    }).observe(toast, { attributes: true, attributeFilter: ['class'], childList: true, characterData: true, subtree: true })
  })
  const hits = () => page.evaluate(() => (window as unknown as { __hits__: Hit[] }).__hits__)

  await place.first().click()
  await expect(status).toHaveText('Placed 1 present under the tree.')
  await expect.poll(async () => (await hits()).some(hit => hit.close)).toBe(true)
  const settled = await hits()
  const shown = settled.find(hit => hit.text)!
  expect(shown.close).toBe(false)
  expect(settled.find(hit => hit.close)!.at - shown.at).toBeGreaterThanOrEqual(550)
  expect(settled.every(hit => hit.through)).toBe(true)

  const rows = page.getByRole('region', { name: 'Your presents' }).locator('.items > li')
  await rows.filter({ has: page.getByRole('button', { name: /^Place under the tree/ }) }).first().getByRole('checkbox', { name: 'Place anonymously' }).check()
  await place.first().click()
  const replaced = 'Placed 1 present under the tree. It will appear there within a few hours.'
  await expect(status).toHaveText(replaced)
  const again = (await hits()).slice(settled.length)
  expect(again.find(hit => hit.text === replaced)).toMatchObject({ close: true, through: true })
  expect(again.every(hit => hit.close)).toBe(true)
})

test('keeps the message in view and clear of the focused control, down to the end of the page', async ({ page }) => {
  await signIn(page, 'me-toast')
  for (const width of [1280, 390]) {
    const { status, place } = await openToastAccount(page, width, 700)
    await place.first().focus()
    await page.keyboard.press('Enter')
    await expect(status).toHaveText('Placed 1 present under the tree.')
    await status.evaluate(el => Promise.all(el.parentElement!.getAnimations().map(animation => animation.finished)))
    const check = async () => {
      const state = await status.evaluate((status) => {
        const focused = document.activeElement!
        const toast = status.parentElement!.getBoundingClientRect()
        const box = focused.getBoundingClientRect()
        return {
          name: focused.textContent?.trim() || focused.getAttribute('aria-label'),
          last: !!focused.closest('footer') && focused.textContent?.trim() === 'Vercel',
          inToast: status.parentElement!.contains(focused),
          messageInView: toast.top >= 0 && toast.bottom <= document.documentElement.clientHeight,
          covered: box.bottom > toast.top && box.top < toast.bottom && box.right > toast.left && box.left < toast.right,
        }
      })
      expect(state.messageInView, `at ${width}, on ${state.name}`).toBe(true)
      if (!state.inToast) expect(state.covered, `at ${width}, on ${state.name}`).toBe(false)
      return state
    }
    await check()
    await page.locator('.account-menu__toggle').focus()
    for (let step = 0; ; step++) {
      expect(step, `at ${width}`).toBeLessThan(100)
      await page.keyboard.press('Tab')
      if ((await check()).last) break
    }
  }
})

test('keeps the focused control clear when the message grows, and leaves a page scrolled away from focus where it is', async ({ page }) => {
  await signIn(page, 'me-toast')
  const { place } = await openToastAccount(page, 400, 700)
  const toast = page.locator('.account__toast')
  const rows = page.getByRole('region', { name: 'Your presents' }).locator('.items > li')
  await rows.filter({ has: page.getByRole('button', { name: /^Place under the tree/ }) }).first().getByRole('checkbox', { name: 'Place anonymously' }).check()
  await place.first().focus()
  await page.keyboard.press('Enter')
  await expect(toast).toContainText('It will appear there within a few hours.')
  await toast.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)))
  const covered = () => toast.evaluate((toast) => {
    const box = toast.getBoundingClientRect()
    const focused = document.activeElement!.getBoundingClientRect()
    return focused.bottom > box.top && focused.top < box.bottom && focused.right > box.left && focused.left < box.right
  })
  await toast.evaluate((toast) => {
    window.scrollBy({ top: document.activeElement!.getBoundingClientRect().bottom - toast.getBoundingClientRect().top + 4, behavior: 'instant' })
  })
  expect(await covered()).toBe(false)
  const height = await toast.evaluate(el => (el as HTMLElement).offsetHeight)

  await page.setViewportSize({ width: 320, height: 700 })
  await expect.poll(() => toast.evaluate(el => (el as HTMLElement).offsetHeight)).toBeGreaterThan(height)
  await expect.poll(covered).toBe(false)

  await scrollTo(page, 0)
  await page.setViewportSize({ width: 400, height: 700 })
  await expect.poll(() => toast.evaluate(el => (el as HTMLElement).offsetHeight)).toBe(height)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
})

test('closes the message from its button or with Escape, without an entrance under reduced motion, and returns focus', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await signIn(page, 'me-toast')
  const { status, place } = await openToastAccount(page, 390, 844)
  const close = page.getByRole('button', { name: 'Close message' })
  const toggle = page.locator('.account-menu__toggle')

  await place.first().click()
  await expect(status).toHaveText('Placed 1 present under the tree.')
  expect(await status.evaluate(el => getComputedStyle(el.parentElement!).animationName)).toBe('none')
  await toggle.focus()
  await page.keyboard.press('Tab')
  await expect(close).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(status).toHaveText('')
  await expect(close).toHaveCount(0)
  await expect(toggle).toBeFocused()

  await place.first().click()
  await expect(status).toHaveText('Placed 1 present under the tree.')
  await toggle.focus()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Escape')
  await expect(status).toHaveText('')
  await expect(toggle).toBeFocused()

  await place.first().click()
  await expect(status).toHaveText('Placed 1 present under the tree.')
  const doomed = page.locator(`[id="${await place.first().getAttribute('id')}"]`)
  const rows = page.getByRole('region', { name: 'Your presents' }).locator('.items > li')
  const login = (await rows.filter({ has: doomed }).locator('.account-row__title').textContent())!.trim()
  await doomed.focus()
  await close.focus()
  await doomed.dispatchEvent('click')
  await expect(doomed).toHaveCount(0)
  await expect(rows.filter({ hasText: login }).getByRole('link', { name: /^View it/ })).toBeVisible()
  await expect(close).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(status).toHaveText('')
  await expect(page.getByRole('heading', { level: 1, name: 'Your presents and ornaments' })).toBeFocused()

  const focusedId = () => page.evaluate(() => document.activeElement!.id)
  await place.first().click()
  await expect(status).toHaveText('Placed 1 present under the tree.')
  const from = await focusedId()
  expect(from).not.toBe('')
  await scrollTo(page, 0)
  await expect(page.locator(`[id="${from}"]`)).not.toBeInViewport()
  await close.click()
  await expect(status).toHaveText('')
  await expect(status).toBeAttached()
  expect(await focusedId()).toBe(from)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)

  await place.first().click()
  await expect(status).toHaveText('Placed 1 present under the tree.')
  await toggle.focus()
  await page.keyboard.press('Tab')
  await expect(close).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(toggle).toBeFocused()
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
  await scrollTo(page, 400)
  const y = await page.evaluate(() => window.scrollY)
  await close.click()
  await expect(status).toHaveText('')
  await expect(page.getByRole('heading', { level: 1, name: 'Your presents and ornaments' })).toBeFocused()
  expect(await page.evaluate(() => window.scrollY)).toBe(y)
})

test('does not animate the skeleton under reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await signIn(page, 'alice')
  await page.route('**/api/account/sponsorships', () => new Promise(() => {}))
  await page.goto('/me')
  const block = page.locator('.row-skeleton__block').first()
  await expect(block).toBeVisible()
  expect(await block.evaluate(el => getComputedStyle(el).animationName)).toBe('none')
})

test('restores the scroll position on /me after going back, without moving focus', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 })
  await signIn(page, 'alice')
  const presents = page.getByRole('region', { name: 'Your presents' })
  await expect(presents.locator('.items > li')).toHaveCount(3, { timeout: FIRST_LOAD_TIMEOUT })
  const view = presents.getByRole('link', { name: 'View it Present for maintainer-one' })
  await view.scrollIntoViewIfNeeded()
  const y = await page.evaluate(() => Math.round(window.scrollY))
  expect(y).toBeGreaterThan(100)
  await view.click()
  await expect(page).toHaveURL(/\/gift\/[0-9a-f]{20}$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/me$/)
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(y)
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('H1')
})

test('restores the scroll position on /gifts after going back', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 480 })
  await page.goto('/gifts')
  const link = page.getByRole('link', { name: 'View it: Ornament for helper', exact: true })
  await link.scrollIntoViewIfNeeded()
  const y = await page.evaluate(() => Math.round(window.scrollY))
  expect(y).toBeGreaterThan(100)
  await link.click()
  await expect(page).toHaveURL(/\/gift\/[0-9a-f]{20}$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/gifts$/)
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(y)
})

test('keeps the scan and restores the scroll position on /discover after going back', async ({ page, goto }) => {
  await page.setViewportSize({ width: 1280, height: 600 })
  await signIn(page, 'bob')
  await goto('/discover', { waitUntil: 'hydration' })
  const world = JSON.parse(readFileSync(server.nuxt.env.FAKE_GITHUB_WORLD, 'utf8'))
  await page.getByLabel('Paste the file').fill(world.repos.find((r: { name: string }) => r.name === 'app').files['pnpm-lock.yaml'])
  await page.getByRole('button', { name: 'Scan the file' }).click()
  await expect(page.getByRole('region', { name: 'The people behind it' }).getByRole('status').first()).toHaveText(/^Scan finished/, { timeout: FIRST_LOAD_TIMEOUT })
  const person = page.getByRole('list', { name: 'People and organisations' }).getByRole('listitem')
    .filter({ has: page.getByRole('link', { name: 'maintainer-two', exact: true }) }).first()
  await person.getByRole('button', { name: 'Hang an ornament for maintainer-two' }).click()
  await person.getByLabel('Merry Christmas, and thank you.').check()
  await person.getByRole('button', { name: 'Hang the ornament' }).click()
  await expect(person.getByRole('heading', { name: 'Your ornament for maintainer-two is on the tree.' })).toBeFocused()
  const view = person.getByRole('link', { name: 'View your ornament for maintainer-two' })
  await view.scrollIntoViewIfNeeded()
  await scrollTo(page, await page.evaluate(() => Math.round(window.scrollY)))
  const y = await page.evaluate(() => Math.round(window.scrollY))
  expect(y).toBeGreaterThan(100)
  await view.click()
  await expect(page).toHaveURL(/\/gift\/[0-9a-f]{20}$/)
  await page.goBack()
  expect(new URL(page.url()).searchParams.get('step')).toBe('people')
  await expect(page.getByRole('list', { name: 'People and organisations' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(y)
})

test('keeps every present row in its place while placing, switching and removing', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1400 })
  await page.route('**/api/account/**', async (route) => {
    if (route.request().method() !== 'GET') await new Promise(resolve => setTimeout(resolve, 800))
    await route.fallback()
  })
  await signIn(page, 'alice')
  const presents = page.getByRole('region', { name: 'Your presents' })
  const rows = presents.locator('.items > li')
  await expect(rows).toHaveCount(3, { timeout: FIRST_LOAD_TIMEOUT })
  await expect(presents.locator('.row-skeleton')).toHaveCount(0, { timeout: FIRST_LOAD_TIMEOUT })
  const titles = async () => (await rows.locator('.account-row__title').allTextContents()).map(t => t.trim().replace(/^Present for /, ''))
  const boxes = async () => {
    const out: { y: number, height: number }[] = []
    const scrollY = await page.evaluate(() => window.scrollY)
    for (const row of await rows.all()) {
      const box = (await row.boundingBox())!
      out.push({ y: Math.round(box.y + scrollY), height: Math.round(box.height) })
    }
    return out
  }
  const order = await titles()
  const before = await boxes()
  const shiftBefore = await layoutShift(page)

  const tiny = rows.nth(order.indexOf('tiny-org'))
  await tiny.getByRole('button', { name: /^Place under the tree/ }).click()
  await expect(tiny.getByRole('button', { name: /^Make anonymous/ })).toBeEnabled()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText('Placed 1 present under the tree.')
  expect(await titles()).toEqual(order)
  expect(await boxes()).toEqual(before)

  const one = rows.nth(order.indexOf('maintainer-one'))
  await one.getByRole('button', { name: /^Make anonymous/ }).click()
  await one.getByRole('button', { name: 'Make it anonymous' }).click()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText(/^It is anonymous now/)
  expect(await titles()).toEqual(order)

  await one.getByRole('button', { name: /^Remove/ }).click()
  await one.getByRole('button', { name: 'Yes, remove it' }).click()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText('Removed from the tree.')
  await expect(one.getByRole('button', { name: /^Place under the tree/ })).toBeVisible()
  expect(await titles()).toEqual(order)
  expect(await layoutShift(page) - shiftBefore).toBeLessThan(0.01)
})

for (const { width, code } of [{ width: 390, code: 'me-phone-390' }, { width: 320, code: 'me-phone-320' }]) {
  test(`places a present at ${width} pixels without moving a row or changing a row's height`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await signIn(page, code)
    const { rows, titles, boxes } = presentRows(page)
    await expect(rows).toHaveCount(3, { timeout: FIRST_LOAD_TIMEOUT })
    await expect(page.locator('.row-skeleton')).toHaveCount(0, { timeout: FIRST_LOAD_TIMEOUT })
    const order = await titles()
    const before = await boxes()
    const shiftBefore = await layoutShift(page)

    const first = rows.nth(order.indexOf('maintainer-one'))
    await first.getByRole('button', { name: /^Place under the tree/ }).click()
    await expect(first.getByRole('link', { name: /^View it/ })).toBeVisible()
    await expect(page.getByRole('main').getByRole('status').first()).toHaveText('Placed 1 present under the tree.')

    expect(await titles()).toEqual(order)
    expect(await boxes()).toEqual(before)
    expect(await layoutShift(page) - shiftBefore).toBeLessThan(0.01)

    const more = first.getByRole('button', { name: /^More actions/ })
    const remove = first.getByRole('button', { name: /^Remove/ })
    await expect(more).toHaveAttribute('aria-expanded', 'false')
    await expect(remove).toBeHidden()
    await more.click()
    await expect(more).toHaveAttribute('aria-expanded', 'true')
    await expect(remove).toBeVisible()
    await remove.focus()
    await page.keyboard.press('Escape')
    await expect(more).toHaveAttribute('aria-expanded', 'false')
    await expect(more).toBeFocused()
    await expect(remove).toBeHidden()

    await more.click()
    await remove.click()
    await first.getByRole('button', { name: 'Yes, remove it' }).click()
    await expect(page.getByRole('main').getByRole('status').first()).toHaveText('Removed from the tree.')
    await expect(first.getByRole('button', { name: /^Place under the tree/ })).toBeVisible()
    expect(await titles()).toEqual(order)
    expect(await boxes()).toEqual(before)
  })
}

function sponsorshipReads(page: Page) {
  const seen: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/account/sponsorships') seen.push(request.url())
  })
  return seen
}

function answeredSponsorships(response: Response) {
  return new URL(response.url()).pathname === '/api/account/sponsorships'
}

async function setVisibility(page: Page, state: 'visible' | 'hidden') {
  await page.evaluate((state) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
    document.dispatchEvent(new Event('visibilitychange'))
  }, state)
}

async function leaveAndReturn(page: Page) {
  await setVisibility(page, 'hidden')
  await setVisibility(page, 'visible')
}

function presentRows(page: Page) {
  const rows = page.getByRole('region', { name: 'Your presents' }).locator('.items > li')
  return {
    rows,
    titles: async () => (await rows.locator('.account-row__title').allTextContents()).map(t => t.trim().replace(/^Present for /, '')),
    boxes: async () => {
      const scrollY = await page.evaluate(() => window.scrollY)
      return await Promise.all((await rows.all()).map(async (row) => {
        const box = (await row.boundingBox())!
        return { y: Math.round(box.y + scrollY), height: Math.round(box.height) }
      }))
    },
  }
}

test('shows a sponsorship that reaches GitHub\'s list after /me loaded, on the next read after a return, without moving a row', async ({ page }) => {
  await page.clock.install()
  await page.setViewportSize({ width: 1280, height: 1400 })
  await signIn(page, 'alice')
  const { rows, titles, boxes } = presentRows(page)
  await expect(rows).toHaveCount(3, { timeout: FIRST_LOAD_TIMEOUT })
  await expect(page.locator('.row-skeleton')).toHaveCount(0)
  const reads = sponsorshipReads(page)
  const order = await titles()
  const before = await boxes()
  const shiftBefore = await layoutShift(page)

  await page.clock.fastForward('00:20')
  const firstRead = page.waitForResponse(answeredSponsorships)
  await leaveAndReturn(page)
  await firstRead
  await expect(rows).toHaveCount(3)

  server.updateWorld((world) => {
    world.sponsorships.alice!.push({ id: 'S_kwDOAliceOld01', createdAt: '2026-12-02T18:00:22Z', to: 'old-timer' })
  })
  await page.clock.fastForward('01:00')
  await expect(rows).toHaveCount(4)
  expect(reads).toHaveLength(2)
  expect(await titles()).toEqual([...order, 'old-timer'])
  expect((await boxes()).slice(0, 3)).toEqual(before)
  expect(await layoutShift(page) - shiftBefore).toBeLessThan(0.01)
})

test('reads the sponsorships again on a client navigation to /me once the last read is more than 30 seconds old, without moving a row', async ({ page }) => {
  await page.clock.install()
  await page.setViewportSize({ width: 1280, height: 1400 })
  await signIn(page, 'bob')
  const { rows, titles, boxes } = presentRows(page)
  await expect(rows).toHaveCount(1, { timeout: FIRST_LOAD_TIMEOUT })
  await expect(page.locator('.row-skeleton')).toHaveCount(0)
  const reads = sponsorshipReads(page)
  const yourGifts = async () => {
    await page.locator('.account-menu__toggle').click()
    await page.getByRole('link', { name: 'Your gifts' }).click()
    await expect(page).toHaveURL(/\/me$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Your presents and ornaments' })).toBeVisible()
  }
  const discover = async () => {
    await page.getByRole('link', { name: 'Discover' }).first().click()
    await expect(page.getByRole('heading', { name: 'Choose what to scan' })).toBeVisible()
  }

  await discover()
  await yourGifts()
  await expect(rows).toHaveCount(1)
  await page.waitForTimeout(500)
  expect(reads).toEqual([])

  await discover()
  server.updateWorld((world) => {
    world.sponsorships.bob!.push({ id: 'S_kwDOBobOrg0001', createdAt: '2026-12-02T18:00:22Z', to: 'tiny-org' })
  })
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/account/sponsorships', async (route) => {
    await held
    await route.fallback()
  })
  await page.clock.fastForward('00:31')
  await yourGifts()
  await expect(rows).toHaveCount(1)
  await expect.poll(() => reads.length).toBe(1)
  const before = await boxes()
  const shiftBefore = await layoutShift(page)
  release()
  await expect(rows).toHaveCount(2)
  expect(await titles()).toEqual(['maintainer-one', 'tiny-org'])
  expect((await boxes()).slice(0, 1)).toEqual(before)
  expect(await layoutShift(page) - shiftBefore).toBeLessThan(0.01)
})

test('reads the sponsorships every minute after a return to /me, and stops when hidden and 15 minutes after the return', async ({ page }) => {
  await page.clock.install()
  await signIn(page, 'carol')
  await expect(page.locator('.account-empty')).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT })
  const reads = sponsorshipReads(page)
  const readIn = async (ticks: string) => {
    const count = reads.length
    await page.clock.fastForward(ticks)
    await page.waitForTimeout(500)
    return reads.length - count
  }

  await page.clock.fastForward('00:20')
  const firstRead = page.waitForResponse(answeredSponsorships)
  await leaveAndReturn(page)
  await firstRead
  expect(await readIn('00:59')).toBe(0)
  expect(await readIn('00:01')).toBe(1)

  await setVisibility(page, 'hidden')
  expect(await readIn('03:00')).toBe(0)

  await setVisibility(page, 'visible')
  await expect.poll(() => reads.length).toBe(3)
  for (let minute = 1; minute < 15; minute++) {
    expect(await readIn('01:00'), `a minute ${minute} after the return`).toBe(1)
  }
  expect(await readIn('01:00')).toBe(0)
  expect(await readIn('05:00')).toBe(0)

  const resumed = page.waitForResponse(answeredSponsorships)
  await leaveAndReturn(page)
  await resumed
  await page.getByRole('link', { name: 'Discover' }).first().click()
  await expect(page.getByRole('heading', { name: 'Choose what to scan' })).toBeVisible()
  expect(await readIn('03:00')).toBe(0)
})

test('reads the sponsorships every minute after a full load of /me, without moving a row', async ({ page }) => {
  await page.clock.install()
  await page.setViewportSize({ width: 1280, height: 1400 })
  const reads = sponsorshipReads(page)
  await signIn(page, 'me-loaded')
  const { rows, titles, boxes } = presentRows(page)
  await expect(rows).toHaveCount(1, { timeout: FIRST_LOAD_TIMEOUT })
  await expect(page.locator('.row-skeleton')).toHaveCount(0)
  expect(reads).toHaveLength(1)
  const order = await titles()
  const before = await boxes()
  const shiftBefore = await layoutShift(page)

  server.updateWorld((world) => {
    world.sponsorships['me-loaded']!.push({ id: 'S_kwDOMeLoaded002', createdAt: '2026-12-02T18:00:22Z', to: 'tiny-org' })
  })
  await page.clock.fastForward('01:05')
  await expect(rows).toHaveCount(2)
  expect(reads).toHaveLength(2)
  expect(await titles()).toEqual([...order, 'tiny-org'])
  expect((await boxes()).slice(0, 1)).toEqual(before)
  expect(await layoutShift(page) - shiftBefore).toBeLessThan(0.01)
})

test('reads the sponsorships every minute after a client visit to /me, without moving a row', async ({ page }) => {
  await page.clock.install()
  await page.setViewportSize({ width: 1280, height: 1400 })
  await signIn(page, 'me-polled')
  const { rows, titles, boxes } = presentRows(page)
  await expect(rows).toHaveCount(2, { timeout: FIRST_LOAD_TIMEOUT })
  await page.getByRole('link', { name: 'Discover' }).first().click()
  await expect(page.getByRole('heading', { name: 'Choose what to scan' })).toBeVisible()
  await page.locator('.account-menu__toggle').click()
  await page.getByRole('link', { name: 'Your gifts' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Your presents and ornaments' })).toBeVisible()
  await expect(rows).toHaveCount(2)
  await expect(page.locator('.row-skeleton')).toHaveCount(0)
  const reads = sponsorshipReads(page)
  const order = await titles()
  const before = await boxes()
  const shiftBefore = await layoutShift(page)

  server.updateWorld((world) => {
    world.sponsorships['me-polled']!.push({ id: 'S_kwDOMePolled003', createdAt: '2026-12-02T18:00:22Z', to: 'tiny-org' })
  })
  await page.clock.fastForward('01:00')
  await expect(rows).toHaveCount(3)
  expect(reads).toHaveLength(1)
  expect(await titles()).toEqual([...order, 'tiny-org'])
  expect((await boxes()).slice(0, 2)).toEqual(before)
  expect(await layoutShift(page) - shiftBefore).toBeLessThan(0.01)
})

test('reads the sponsorships no more on /me once a read is answered with a 401, until a new sign-in', async ({ page }) => {
  await page.clock.install()
  await page.route('**/api/account/sponsorships', route => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ statusCode: 401, message: 'Sign in again.' }) }))
  const reads = sponsorshipReads(page)
  const refused = page.waitForResponse(answeredSponsorships)
  await signIn(page, 'me-refused')
  expect((await refused).status()).toBe(401)
  await expect.poll(() => reads.length).toBe(1)

  await page.clock.fastForward('00:31')
  await leaveAndReturn(page)
  await page.getByRole('link', { name: 'Discover' }).first().click()
  await expect(page.getByRole('heading', { name: 'Choose what to scan' })).toBeVisible()
  await page.locator('.account-menu__toggle').click()
  await page.getByRole('link', { name: 'Your gifts' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Your presents and ornaments' })).toBeVisible()
  await page.clock.fastForward('01:00')
  await expect(page.getByRole('region', { name: 'Your presents' }).getByRole('alert')).toHaveText('Sign in again.')
  await expect(page.locator('.row-skeleton')).toHaveCount(0)
  expect(reads).toHaveLength(1)

  await page.unroute('**/api/account/sponsorships')
  await page.clock.fastForward('00:31')
  const again = page.waitForResponse(answeredSponsorships)
  await signIn(page, 'me-refused')
  expect((await again).status()).toBe(200)
  await expect(presentRows(page).rows).toHaveCount(1, { timeout: FIRST_LOAD_TIMEOUT })
  expect(reads).toHaveLength(2)
})
