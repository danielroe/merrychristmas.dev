import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@nuxt/test-utils/playwright'
import type { Locator, Page, Request } from '@playwright/test'
import { WATCH_DELAYS_MS } from '../app/utils/sponsorship-watch'
import { api, fakeGitHubServer, scanRepo, signIn, waitForHydration } from './support/fake-github'

const server = fakeGitHubServer('give')
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

const FIRST_LOAD_TIMEOUT = 30_000
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

test.beforeEach(async ({ page, context }) => {
  await context.route(/^https:\/\/(avatars\.githubusercontent\.com|github\.com)\//, route => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
  page.on('pageerror', error => expect(error.message).toBe(''))
})

/** Signs in as dave, scans dave/app and waits for the ranked list. */
async function scanned(page: Page) {
  await signIn(page, 'dave')
  await page.goto('/discover')
  await scanRepo(page, 'dave/app')
  await expect(page.getByRole('region', { name: 'The people behind it' }).getByRole('status').first()).toHaveText(/^Scan finished/, { timeout: FIRST_LOAD_TIMEOUT })
  await page.mouse.move(5, 5)
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible()
  // The results panel slides in as the scan can already be done, so rows are measured once it stands still.
  await expect.poll(() => page.evaluate(() => document.getAnimations().filter(animation => animation.effect?.getComputedTiming().endTime !== Infinity && animation.playState === 'running').length)).toBe(0)
}

/** Signs in and scans the pasted lockfile of dave/app, for an account that sponsors none of its people. */
async function pasted(page: Page, login: string) {
  await signIn(page, login)
  await page.goto('/discover')
  await waitForHydration(page)
  const world = JSON.parse(readFileSync(server.nuxt.env.FAKE_GITHUB_WORLD, 'utf8'))
  await page.getByLabel('Paste the file').fill(world.repos.find((r: { name: string }) => r.name === 'app').files['pnpm-lock.yaml'])
  await page.getByRole('button', { name: 'Scan the file' }).click()
  await expect(page.getByRole('region', { name: 'The people behind it' }).getByRole('status').first()).toHaveText(/^Scan finished/, { timeout: FIRST_LOAD_TIMEOUT })
  await page.mouse.move(5, 5)
}

function row(page: Page, login: string) {
  return page.getByRole('list', { name: 'People and organisations' }).locator(':scope > li').filter({ has: page.getByRole('link', { name: login, exact: true }) }).first()
}

/** Where a person's row sits on the page, whatever the scroll position. */
function pageBox(page: Page, login: string) {
  return row(page, login).evaluate((element) => {
    const box = element.getBoundingClientRect()
    return { top: box.top + window.scrollY, left: box.left, width: box.width, height: box.height }
  })
}

/** Whether a URL is a lookup of one of the signed-in user's sponsorships. */
function isLookup(url: string | URL) {
  return new URL(url).pathname.startsWith('/api/account/sponsorships/')
}

function sponsorshipChecks(page: Page) {
  const seen: Request[] = []
  page.on('request', (request) => {
    if (isLookup(request.url())) seen.push(request)
  })
  return seen
}

async function setVisibility(page: Page, state: 'visible' | 'hidden') {
  await page.evaluate((state) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
    document.dispatchEvent(new Event('visibilitychange'))
  }, state)
}

test('explains the present, opens GitHub Sponsors in a new tab and closes back to its button', async ({ page }) => {
  await scanned(page)
  const opener = row(page, 'maintainer-two').getByRole('button', { name: 'Give a present to maintainer-two' })
  await expect(row(page, 'helper').getByRole('button', { name: /^Give a present/ })).toHaveCount(0)
  await expect(row(page, 'helper').getByRole('button', { name: 'Hang an ornament for helper' })).toBeVisible()

  const checks = sponsorshipChecks(page)
  await opener.click()
  const dialog = page.getByRole('dialog', { name: 'Give a present to maintainer-two' })
  await expect(dialog).toBeVisible()
  await expect.poll(() => new URL(page.url()).searchParams.get('give')).toBe('maintainer-two')
  await expect.poll(() => new URL(page.url()).searchParams.get('step')).toBe('people')
  const link = dialog.getByRole('link', { name: 'Sponsor maintainer-two on GitHub' })
  await expect(link).toHaveAttribute('href', 'https://github.com/sponsors/maintainer-two')
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toHaveAttribute('rel', 'noopener')
  await expect(link).toHaveAccessibleDescription('Opens in a new tab.')
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).options({ rules: { 'label-content-name-mismatch': { enabled: true } } }).analyze()
  expect(results.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([])

  await page.waitForTimeout(4000)
  expect(checks).toEqual([])

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(opener).toBeFocused()
  await expect.poll(() => new URL(page.url()).searchParams.get('give')).toBeNull()
  await expect.poll(() => new URL(page.url()).searchParams.get('step')).toBe('people')

  await opener.click()
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toBeHidden()
  await expect(opener).toBeFocused()

  await opener.click()
  await expect.poll(() => new URL(page.url()).searchParams.get('give')).toBe('maintainer-two')
  await expect(dialog).toBeVisible()
  await page.goBack()
  await expect(dialog).toBeHidden()
  await expect.poll(() => new URL(page.url()).searchParams.get('give')).toBeNull()
  await expect.poll(() => new URL(page.url()).searchParams.get('step')).toBe('people')
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible()
})

test('waits for the sponsorship only while open and visible, then places it with one press', async ({ page, context }) => {
  await scanned(page)
  const checks = sponsorshipChecks(page)
  const opener = row(page, 'maintainer-two').getByRole('button', { name: 'Give a present to maintainer-two' })
  const before = await pageBox(page, 'maintainer-two')
  await opener.click()
  const dialog = page.getByRole('dialog')
  const popup = context.waitForEvent('page')
  await dialog.getByRole('link', { name: 'Sponsor maintainer-two on GitHub' }).click()
  await (await popup).close()
  await expect(dialog.getByRole('status')).toHaveText('Waiting for your sponsorship of maintainer-two. Finish on GitHub, then come back to this tab.')
  await expect.poll(() => checks.length, { timeout: 8000 }).toBeGreaterThan(0)

  await setVisibility(page, 'hidden')
  const hidden = checks.length
  await page.waitForTimeout(7000)
  expect(checks).toHaveLength(hidden)

  server.updateWorld((world) => {
    world.sponsorships.dave!.push({ id: 'S_kwDODaveHelp01', createdAt: '2026-12-01T10:00:00Z', to: 'helper' })
  })
  await setVisibility(page, 'visible')
  await expect.poll(() => checks.length, { timeout: 1000 }).toBe(hidden + 1)
  await page.waitForTimeout(500)
  await expect(dialog.getByRole('heading', { name: 'Give a present to maintainer-two' })).toBeVisible()

  server.updateWorld((world) => {
    world.sponsorships.dave!.push({ id: 'S_kwDODaveTwo001', createdAt: '2026-12-01T11:00:00Z', isOneTimePayment: true, to: 'maintainer-two' })
  })
  await expect(dialog.getByRole('heading', { name: 'Your present for maintainer-two' })).toBeVisible({ timeout: 15_000 })
  await expect(dialog.getByRole('status')).toHaveText('Your sponsorship of maintainer-two is here.')
  await expect(dialog.locator('.tree-tag:visible')).toContainText('dave')
  await expect(dialog.locator('.tree-tag:visible')).toContainText('Sponsoring since 2026, new this Christmas')
  const anonymous = dialog.getByRole('checkbox', { name: 'Place anonymously' })
  await expect(anonymous).not.toBeChecked()
  await expect(dialog.getByRole('img', { name: /plain parcel/ })).toHaveCount(0)
  const stage = await dialog.locator('.give__stage').boundingBox()
  await anonymous.check()
  await expect(dialog.locator('.tree-tag:visible')).toContainText('Santa')
  await expect(dialog.locator('.tree-tag:visible')).toContainText('A sponsorship')
  await expect(dialog.locator('.tree-tag:visible')).not.toContainText(/dave|2026|new this Christmas/)
  await expect(dialog.getByRole('img', { name: /plain parcel/ })).toBeVisible()
  expect(await dialog.locator('.give__stage').boundingBox()).toEqual(stage)
  await anonymous.uncheck()
  await expect(dialog.locator('.tree-tag:visible')).toContainText('dave')
  await expect(dialog.getByRole('img', { name: /plain parcel/ })).toHaveCount(0)
  const found = checks.length
  await page.waitForTimeout(4000)
  expect(checks).toHaveLength(found)
  expect((await api(page, 'GET', '/api/account/gifts')).json).toEqual([])

  await dialog.getByRole('button', { name: 'Place under the tree' }).click()
  await expect(dialog.getByRole('status').first()).toHaveText('Placed. It is under the tree.')
  await expect.poll(async () => ((await api(page, 'GET', '/api/account/gifts')).json as { to: { login: string }, anonymous: boolean }[]).map(g => [g.to.login, g.anonymous])).toEqual([['maintainer-two', false]])
  const gifts = (await api(page, 'GET', '/api/account/gifts')).json as { id: string }[]
  await expect(dialog.getByRole('link', { name: 'Show it on the tree' })).toHaveAttribute('href', `/?gift=${gifts[0]!.id}`)
  await expect(dialog.getByRole('region', { name: 'Share this present' })).toBeVisible()

  await dialog.getByRole('button', { name: 'Back to the list' }).click()
  await expect(dialog).toBeHidden()
  const given = row(page, 'maintainer-two').getByRole('button', { name: 'Your present for maintainer-two' })
  await expect(given).toBeFocused()
  expect(await pageBox(page, 'maintainer-two')).toEqual(before)
  await given.click()
  await expect(page.getByRole('dialog', { name: 'Your present for maintainer-two' })).toBeVisible()
  await page.keyboard.press('Escape')

  await page.evaluate(() => (window as unknown as { __stayed: boolean }).__stayed = true)
  await page.locator('.account-menu__toggle').click()
  await page.getByRole('link', { name: 'Your gifts' }).click()
  await expect(page).toHaveURL(/\/me$/)
  const presents = page.getByRole('region', { name: 'Your presents' })
  await expect(presents.locator('.items > li').filter({ hasText: 'maintainer-two' }).getByRole('link', { name: /^Show it on the tree/ })).toBeVisible()
  await page.getByRole('link', { name: 'merrychristmas.dev, home' }).click()
  await expect(page.getByRole('button', { name: /Find mine/ })).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT })
  expect(await page.evaluate(() => (window as unknown as { __stayed?: boolean }).__stayed)).toBe(true)
  await page.goBack()
  await page.goBack()
  await expect.poll(() => new URL(page.url()).searchParams.get('step')).toBe('people')
  await expect(row(page, 'maintainer-two').getByRole('button', { name: 'Your present for maintainer-two' })).toBeVisible()
})

test('says while waiting that GitHub can take up to 10 minutes, without moving anything in the dialog', async ({ page, context }) => {
  await page.addInitScript(() => {
    const shifts: number[] = []
    Object.assign(window, { __shifts__: shifts })
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number, hadRecentInput: boolean })[]) {
        if (!entry.hadRecentInput) shifts.push(entry.value)
      }
    }).observe({ type: 'layout-shift', buffered: true })
  })
  await pasted(page, 'erin')
  const checks = sponsorshipChecks(page)
  const shifted = await page.evaluate(() => (window as unknown as { __shifts__: number[] }).__shifts__.length)
  await row(page, 'maintainer-one').getByRole('button', { name: 'Give a present to maintainer-one' }).click()
  const dialog = page.getByRole('dialog')
  const note = dialog.getByText('GitHub can take up to 10 minutes to show it. You can close this dialog and come back to \'Your gifts\' later to see it.', { exact: true })
  await expect(note).toHaveCount(0)
  const popup = context.waitForEvent('page')
  await dialog.getByRole('link', { name: 'Sponsor maintainer-one on GitHub' }).click()
  await (await popup).close()
  await expect(dialog.getByRole('status')).toHaveText('Waiting for your sponsorship of maintainer-one. Finish on GitHub, then come back to this tab.')
  const boxes = () => Promise.all([dialog, dialog.getByRole('heading'), dialog.getByRole('link', { name: 'Sponsor maintainer-one on GitHub' }), dialog.getByRole('status')].map(locator => locator.boundingBox()))
  const waiting = await boxes()
  expect(await note.isVisible()).toBe(true)
  const noted = await note.boundingBox()

  await expect.poll(() => checks.length, { timeout: 8000 }).toBeGreaterThan(1)
  await setVisibility(page, 'hidden')
  await setVisibility(page, 'visible')
  await expect.poll(() => checks.length, { timeout: 8000 }).toBeGreaterThan(2)
  await page.waitForTimeout(500)
  expect(await boxes()).toEqual(waiting)
  expect(await note.boundingBox()).toEqual(noted)
  const shifts = await page.evaluate(() => (window as unknown as { __shifts__: number[] }).__shifts__)
  expect(shifts.slice(shifted).reduce((sum, value) => sum + value, 0)).toBeLessThan(0.01)
  await expect(dialog.getByRole('status')).toHaveText(/^Waiting for your sponsorship of maintainer-one/)
})

test('finds a sponsorship GitHub does not list yet at the first check, and places it', async ({ page, context }) => {
  server.updateWorld((world) => {
    world.accounts.push({ id: 9602, login: 'give-lookup', type: 'User' })
    world.codes['give-lookup'] = 'give-lookup'
  })
  await pasted(page, 'give-lookup')
  const checks = sponsorshipChecks(page)
  await row(page, 'maintainer-one').getByRole('button', { name: 'Give a present to maintainer-one' }).click()
  const dialog = page.getByRole('dialog')
  server.updateWorld((world) => {
    world.sponsorships['give-lookup'] = [{ id: 'S_kwDOLookupNew1', createdAt: '2026-12-02T18:00:22Z', to: 'maintainer-one', unlisted: true }]
  })
  const logged = server.requests().length
  const popup = context.waitForEvent('page')
  await dialog.getByRole('link', { name: 'Sponsor maintainer-one on GitHub' }).click()
  await (await popup).close()
  await expect(dialog.getByRole('heading', { name: 'Your present for maintainer-one' })).toBeVisible({ timeout: WATCH_DELAYS_MS[0]! + 2000 })
  expect(checks).toHaveLength(1)
  const queries = server.requests().slice(logged).flatMap(request => request.query ?? [])
  expect(queries.filter(query => query.includes('sponsorshipForViewerAsSponsor'))).toHaveLength(1)
  expect(queries.filter(query => query.includes('sponsorshipsAsSponsor'))).toEqual([])
  expect((await api(page, 'GET', '/api/account/sponsorships')).json).toEqual([])

  await dialog.getByRole('button', { name: 'Place under the tree' }).click()
  await expect(dialog.getByRole('status').first()).toHaveText('Placed. It is under the tree.')
  await expect.poll(() => checks.length).toBe(2)
  await page.waitForTimeout(500)
  await expect(dialog.getByRole('status').first()).toHaveText('Placed. It is under the tree.')
  await expect(dialog.getByRole('link', { name: 'Show it on the tree' })).toBeVisible()
  expect(((await api(page, 'GET', '/api/account/gifts')).json as { to: { login: string } }[]).map(g => g.to.login)).toEqual(['maintainer-one'])
})

test('shows the found present\'s tag under its gift with no string on a phone', async ({ page, context }) => {
  server.updateWorld((world) => {
    world.accounts.push({ id: 9609, login: 'give-phone', type: 'User' })
    world.codes['give-phone'] = 'give-phone'
  })
  await page.setViewportSize({ width: 375, height: 812 })
  await pasted(page, 'give-phone')
  await row(page, 'maintainer-one').getByRole('button', { name: 'Give a present to maintainer-one' }).click()
  const dialog = page.getByRole('dialog')
  server.updateWorld((world) => {
    world.sponsorships['give-phone'] = [{ id: 'S_kwDOPhoneOne1', createdAt: '2026-12-02T18:00:22Z', to: 'maintainer-one' }]
  })
  const popup = context.waitForEvent('page')
  await dialog.getByRole('link', { name: 'Sponsor maintainer-one on GitHub' }).click()
  await (await popup).close()
  await expect(dialog.getByRole('heading', { name: 'Your present for maintainer-one' })).toBeVisible({ timeout: 15_000 })
  await expect(dialog.locator('.tree-tag:visible')).toHaveCount(1)
  await expect(dialog.locator('.tree-tag__string:visible')).toHaveCount(0)
})

test('adds a sponsorship it finds to the list /me shows, keeping the rest', async ({ page, context }) => {
  server.updateWorld((world) => {
    world.accounts.push({ id: 9601, login: 'give-merge', type: 'User' })
    world.codes['give-merge'] = 'give-merge'
    world.sponsorships['give-merge'] = [{ id: 'S_kwDOMergeOne01', createdAt: '2025-01-01T00:00:00Z', to: 'maintainer-one' }]
  })
  await signIn(page, 'give-merge')
  await expect(page.getByRole('region', { name: 'Your presents' }).getByText('maintainer-one').first()).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT })
  const cachedLogins = () => cachedSponsorshipLogins(page)
  expect(await cachedLogins()).toEqual(['maintainer-one'])
  await page.getByRole('link', { name: 'Discover' }).first().click()
  const world = JSON.parse(readFileSync(server.nuxt.env.FAKE_GITHUB_WORLD, 'utf8'))
  await page.getByLabel('Paste the file').fill(world.repos.find((r: { name: string }) => r.name === 'app').files['pnpm-lock.yaml'])
  await page.getByRole('button', { name: 'Scan the file' }).click()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText(/^Scan finished/, { timeout: FIRST_LOAD_TIMEOUT })
  await page.mouse.move(5, 5)

  await row(page, 'maintainer-two').getByRole('button', { name: 'Give a present to maintainer-two' }).click()
  const dialog = page.getByRole('dialog')
  server.updateWorld((world) => {
    world.sponsorships['give-merge']!.push({ id: 'S_kwDOMergeTwo01', createdAt: '2026-12-02T18:00:22Z', to: 'maintainer-two', unlisted: true })
  })
  const popup = context.waitForEvent('page')
  await dialog.getByRole('link', { name: 'Sponsor maintainer-two on GitHub' }).click()
  await (await popup).close()
  await expect(dialog.getByRole('heading', { name: 'Your present for maintainer-two' })).toBeVisible({ timeout: 15_000 })
  expect(await cachedLogins()).toEqual(['maintainer-one', 'maintainer-two'])
})

test('ignores a present address for someone who is not in the list', async ({ page }) => {
  await page.goto('/discover?give=maintainer-two')
  await expect(page.getByRole('heading', { level: 1, name: 'Discover who you depend on' })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await signIn(page, 'dave')
  await page.goto('/discover?give=maintainer-two')
  await expect(page).toHaveURL(/\/discover$/)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Scan this repository' })).toBeVisible()
})

test('locks a private sponsorship anonymous and says whose name it shows', async ({ page, context }) => {
  await scanned(page)
  await row(page, 'tiny-org').getByRole('button', { name: 'Give a present to tiny-org' }).click()
  const dialog = page.getByRole('dialog')
  const popup = context.waitForEvent('page')
  await dialog.getByRole('link', { name: 'Sponsor tiny-org on GitHub' }).click()
  await (await popup).close()
  server.updateWorld((world) => {
    world.sponsorships.dave!.push({ id: 'S_kwDODaveOrg001', createdAt: '2026-12-01T12:00:00Z', privacyLevel: 'PRIVATE', to: 'tiny-org' })
  })
  await expect(dialog.getByRole('heading', { name: 'Your present for tiny-org' })).toBeVisible({ timeout: 15_000 })
  const anonymous = dialog.getByRole('checkbox', { name: 'Place anonymously' })
  await expect(anonymous).toBeChecked()
  await expect(anonymous).toBeDisabled()
  await expect(anonymous).toHaveAccessibleDescription(/private on GitHub.*It will show tiny-org’s name and not yours/)
  await expect(dialog.locator('.tree-tag:visible')).toContainText('Santa')
  await expect(dialog.locator('.tree-tag:visible')).not.toContainText('dave')
  await expect(dialog.getByRole('img', { name: /plain parcel/ })).toBeVisible()
  await dialog.getByRole('button', { name: 'Place under the tree' }).click()
  await expect(dialog.getByRole('status')).toHaveText('Placed. It will appear on the tree within a few hours.')
  await expect(dialog.getByRole('link', { name: 'See it on your page' })).toBeVisible()
  await expect(dialog.getByRole('img', { name: /plain parcel/ })).toBeVisible()
  await expect(dialog.locator('.tree-sprite')).toHaveCount(0)
  await expect(dialog.getByRole('region', { name: /Share/ })).toHaveCount(0)
  await expect.poll(async () => ((await api(page, 'GET', '/api/account/gifts')).json as { to: { login: string }, anonymous: boolean, pending: boolean }[]).find(g => g.to.login === 'tiny-org')).toMatchObject({ anonymous: true, pending: true })
})

test('slows down on a rate limit without showing an error', async ({ page, context }) => {
  await scanned(page)
  let limited = 0
  await page.route(isLookup, async (route) => {
    limited++
    await route.fulfill({ status: 429, contentType: 'application/json', headers: { 'retry-after': '40' }, body: JSON.stringify({ statusCode: 429, message: 'Too many requests. Wait a moment and try again.' }) })
  })
  await row(page, 'maintainer-one').getByRole('button', { name: 'Give a present to maintainer-one' }).click()
  const dialog = page.getByRole('dialog')
  const popup = context.waitForEvent('page')
  await dialog.getByRole('link', { name: 'Sponsor maintainer-one on GitHub' }).click()
  await (await popup).close()
  await expect.poll(() => limited, { timeout: 8000 }).toBe(1)
  await page.waitForTimeout(10_000)
  expect(limited).toBe(1)
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await expect(dialog.getByRole('status')).toHaveText(/^Waiting for your sponsorship of maintainer-one/)
})

/** The dialog for a placed anonymous present: a parcel from Santa, with nothing that gives away its ID or its sender. */
async function expectWrappedForSanta(dialog: Locator, anonymousId: string) {
  await expect(dialog.getByRole('status').first()).toHaveText('Placed. It will appear on the tree within a few hours.')
  await expect(dialog.getByRole('img', { name: /plain parcel/ })).toBeVisible()
  await expect(dialog.locator('.tree-sprite')).toHaveCount(0)
  await expect(dialog.getByRole('region', { name: /Share/ })).toHaveCount(0)
  await expect(dialog.getByRole('link', { name: 'Show it on the tree' })).toHaveCount(0)
  await expect(dialog.getByRole('link', { name: 'See it on your page' })).toBeVisible()
  await expect(dialog.locator('.tree-tag')).toHaveCount(1)
  await expect(dialog.locator('.tree-tag')).toContainText('Santa')
  await expect(dialog.locator('.tree-tag')).not.toContainText(/dave|Sponsoring since/)
  expect(await dialog.evaluate(element => element.outerHTML)).not.toContain(anonymousId)
}

test('shows a present placed anonymously elsewhere as a parcel from Santa', async ({ page, context }) => {
  await scanned(page)
  await row(page, 'maintainer-one').getByRole('button', { name: 'Give a present to maintainer-one' }).click()
  const dialog = page.getByRole('dialog')
  server.updateWorld((world) => {
    world.sponsorships.dave!.push({ id: 'S_kwDODaveOne001', createdAt: '2026-12-02T10:00:00Z', to: 'maintainer-one' })
  })
  const sponsorship = ((await api(page, 'GET', '/api/account/sponsorships')).json as { id: string, to: { login: string } }[]).find(s => s.to.login === 'maintainer-one')!
  expect((await api(page, 'POST', '/api/account/presents', { presents: [{ id: sponsorship.id, anonymous: true }] })).json.placed).toEqual([sponsorship.id])
  const gift = ((await api(page, 'GET', '/api/account/gifts')).json as { id: string, to: { login: string }, anonymous: boolean, pending: boolean }[]).find(g => g.to.login === 'maintainer-one')!
  expect(gift).toMatchObject({ anonymous: true, pending: true })

  const popup = context.waitForEvent('page')
  await dialog.getByRole('link', { name: 'Sponsor maintainer-one on GitHub' }).click()
  await (await popup).close()
  await expect(dialog.getByRole('heading', { name: 'Your present for maintainer-one' })).toBeVisible({ timeout: 15_000 })
  await expectWrappedForSanta(dialog, gift.id)
})

test('shows a present placed from the dialog as a parcel from Santa once it is made anonymous on /me', async ({ page, context }) => {
  await pasted(page, 'erin')
  await row(page, 'maintainer-two').getByRole('button', { name: 'Give a present to maintainer-two' }).click()
  const dialog = page.getByRole('dialog')
  const popup = context.waitForEvent('page')
  await dialog.getByRole('link', { name: 'Sponsor maintainer-two on GitHub' }).click()
  await (await popup).close()
  server.updateWorld((world) => {
    world.sponsorships.erin!.push({ id: 'S_kwDOErinTwo001', createdAt: '2026-12-02T11:00:00Z', to: 'maintainer-two' })
  })
  await expect(dialog.getByRole('heading', { name: 'Your present for maintainer-two' })).toBeVisible({ timeout: 15_000 })
  await dialog.getByRole('button', { name: 'Place under the tree' }).click()
  await expect(dialog.getByRole('status').first()).toHaveText('Placed. It is under the tree.')
  await expect(dialog.getByRole('link', { name: 'Show it on the tree' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()

  await page.locator('.account-menu__toggle').click()
  await page.getByRole('link', { name: 'Your gifts' }).click()
  await expect(page).toHaveURL(/\/me$/)
  const present = page.getByRole('region', { name: 'Your presents' }).locator('.items > li').filter({ hasText: 'maintainer-two' })
  await present.getByRole('button', { name: 'Make anonymous Present for maintainer-two' }).click()
  await present.getByRole('button', { name: 'Make it anonymous' }).click()
  await expect(present.getByText('Anonymous', { exact: true })).toBeVisible()
  const gift = ((await api(page, 'GET', '/api/account/gifts')).json as { id: string, to: { login: string }, anonymous: boolean, pending: boolean }[]).find(g => g.to.login === 'maintainer-two')!
  expect(gift).toMatchObject({ anonymous: true, pending: true })

  await page.goBack()
  await expect.poll(() => new URL(page.url()).searchParams.get('step')).toBe('people')
  await row(page, 'maintainer-two').getByRole('button', { name: 'Your present for maintainer-two' }).click()
  await expect(dialog.getByRole('heading', { name: 'Your present for maintainer-two' })).toBeVisible()
  await expectWrappedForSanta(dialog, gift.id)
})

test('finds a new sponsorship by its recipient\'s account ID, not by its login', async ({ page, context }) => {
  await pasted(page, 'erin')
  const impostor = {
    id: '0123456789abcdef0123',
    to: { login: 'maintainer-one', type: 'User', avatarUrl: 'https://avatars.githubusercontent.com/u/9999?v=4' },
    recipientId: 9999,
    since: 2026,
    isNew: true,
    isOneTimePayment: false,
    isPrivate: false,
    placed: false,
    giftId: null,
    anonymous: false,
    pending: false,
    declined: false,
  }
  let served: unknown = impostor
  const checks = sponsorshipChecks(page)
  await page.route(isLookup, route => route.fulfill({ json: served }))
  await row(page, 'maintainer-one').getByRole('button', { name: 'Give a present to maintainer-one' }).click()
  const dialog = page.getByRole('dialog')
  const popup = context.waitForEvent('page')
  await dialog.getByRole('link', { name: 'Sponsor maintainer-one on GitHub' }).click()
  await (await popup).close()
  await expect.poll(() => checks.length, { timeout: 8000 }).toBeGreaterThan(1)
  await expect(dialog.getByRole('heading', { name: 'Give a present to maintainer-one' })).toBeVisible()
  await expect(dialog.getByRole('status')).toHaveText(/^Waiting for your sponsorship of maintainer-one/)

  served = { ...impostor, to: { ...impostor.to, login: 'Maintainer-One' }, recipientId: 2001 }
  await expect(dialog.getByRole('heading', { name: 'Your present for maintainer-one' })).toBeVisible({ timeout: 15_000 })
  await expect(dialog.getByRole('status')).toHaveText('Your sponsorship of maintainer-one is here.')
})

/** The recipients of the rows the dialog and `/me` share, as the page's cached list holds them. */
function cachedSponsorshipLogins(page: Page) {
  return page.evaluate(() => {
    type Rows = { to: { login: string } }[] | undefined
    const app = (window as unknown as { useNuxtApp: () => { _asyncData: Record<string, { data: { value: Rows } } | undefined>, payload: { data: Record<string, Rows> } } }).useNuxtApp()
    return (app._asyncData['account-sponsorships']?.data.value ?? app.payload.data['account-sponsorships'] ?? []).map(s => s.to.login)
  })
}

/** A sponsorship row as the account API gives it, for a route that serves one. */
function rowFor(id: string, login: string, recipientId: number, since: number) {
  return {
    id,
    to: { login, type: 'User', avatarUrl: `https://avatars.githubusercontent.com/u/${recipientId}?v=4` },
    recipientId,
    since,
    isNew: since >= 2026,
    isOneTimePayment: false,
    isPrivate: false,
    placed: false,
    giftId: null,
    anonymous: false,
    pending: false,
    declined: false,
  }
}

test('leaves a row its lookup no longer finds, and follows the sponsorship that replaced it', async ({ page, context }) => {
  server.updateWorld((world) => {
    world.accounts.push({ id: 9604, login: 'give-gone', type: 'User' })
    world.codes['give-gone'] = 'give-gone'
  })
  await pasted(page, 'give-gone')
  let served: unknown = rowFor('0123456789abcdef0123', 'maintainer-one', 2001, 2024)
  await page.route(isLookup, route => route.fulfill({ json: served }))
  await row(page, 'maintainer-one').getByRole('button', { name: 'Give a present to maintainer-one' }).click()
  const dialog = page.getByRole('dialog')
  const popup = context.waitForEvent('page')
  await dialog.getByRole('link', { name: 'Sponsor maintainer-one on GitHub' }).click()
  await (await popup).close()
  await expect(dialog.getByRole('heading', { name: 'Your present for maintainer-one' })).toBeVisible({ timeout: 15_000 })
  await expect(dialog.locator('.tree-tag:visible')).toContainText('Sponsoring since 2024')

  served = null
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await row(page, 'maintainer-one').getByRole('button', { name: 'Give a present to maintainer-one' }).click()
  await expect(dialog.getByRole('heading', { name: 'Give a present to maintainer-one' })).toBeVisible({ timeout: 8000 })
  await expect(dialog.getByRole('status')).toHaveText(/^Waiting for your sponsorship of maintainer-one/)

  served = rowFor('0123456789abcdef4567', 'maintainer-one', 2001, 2025)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(row(page, 'maintainer-one').getByRole('button', { name: 'Give a present to maintainer-one' })).toBeVisible()
  await row(page, 'maintainer-one').getByRole('button', { name: 'Give a present to maintainer-one' }).click()
  await expect(dialog.getByRole('heading', { name: 'Your present for maintainer-one' })).toBeVisible({ timeout: 15_000 })
  await expect(dialog.locator('.tree-tag:visible')).toContainText('Sponsoring since 2025')
})

test('reads the list once when GitHub has no account by the login the row showed', async ({ page, context }) => {
  server.updateWorld((world) => {
    world.accounts.push({ id: 9605, login: 'give-renamed', type: 'User' })
    world.codes['give-renamed'] = 'give-renamed'
  })
  await pasted(page, 'give-renamed')
  let listReads = 0
  await page.route('**/api/account/sponsorships', async (route) => {
    listReads++
    await route.fulfill({ json: [rowFor('0123456789abcdef0123', 'Maintainer-One', 2001, 2026)] })
  })
  await page.route(isLookup, route => route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ statusCode: 404, message: 'GitHub has no account by that login.' }) }))
  await row(page, 'maintainer-one').getByRole('button', { name: 'Give a present to maintainer-one' }).click()
  const dialog = page.getByRole('dialog')
  const popup = context.waitForEvent('page')
  await dialog.getByRole('link', { name: 'Sponsor maintainer-one on GitHub' }).click()
  await (await popup).close()
  await expect(dialog.getByRole('heading', { name: 'Your present for maintainer-one' })).toBeVisible({ timeout: 15_000 })
  await expect(dialog.locator('.tree-tag:visible')).toContainText('Sponsoring since 2026')
  expect(listReads).toBe(1)
})

test('does not take a sponsorship of the account that now has the recipient\'s login', async ({ page, context }) => {
  server.updateWorld((world) => {
    world.accounts.push({ id: 9607, login: 'give-reused', type: 'User' })
    world.codes['give-reused'] = 'give-reused'
    world.sponsorships['give-reused'] = [{ id: 'S_kwDOReusedOrg1', createdAt: '2025-01-01T00:00:00Z', to: 'tiny-org' }]
  })
  await signIn(page, 'give-reused')
  await expect(page.getByRole('region', { name: 'Your presents' }).getByText('tiny-org').first()).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT })
  await page.getByRole('link', { name: 'Discover' }).first().click()
  const world = JSON.parse(readFileSync(server.nuxt.env.FAKE_GITHUB_WORLD, 'utf8'))
  await page.getByLabel('Paste the file').fill(world.repos.find((r: { name: string }) => r.name === 'app').files['pnpm-lock.yaml'])
  await page.getByRole('button', { name: 'Scan the file' }).click()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText(/^Scan finished/, { timeout: FIRST_LOAD_TIMEOUT })
  await page.mouse.move(5, 5)
  await page.route(isLookup, route => route.fulfill({ json: rowFor('0123456789abcdef0123', 'maintainer-one', 3001, 2026) }))
  const listed = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account/sponsorships' && response.request().method() === 'GET', { timeout: 15_000 })

  await row(page, 'maintainer-one').getByRole('button', { name: 'Give a present to maintainer-one' }).click()
  const dialog = page.getByRole('dialog')
  const popup = context.waitForEvent('page')
  await dialog.getByRole('link', { name: 'Sponsor maintainer-one on GitHub' }).click()
  await (await popup).close()
  await listed
  await expect(dialog.getByRole('status')).toHaveText(/^Waiting for your sponsorship of maintainer-one/)
  await expect.poll(() => cachedSponsorshipLogins(page)).toEqual(['tiny-org'])
})

test('keeps a newer read of the list over an older one that answers later', async ({ page, context }) => {
  server.updateWorld((world) => {
    world.accounts.push({ id: 9608, login: 'give-order', type: 'User' })
    world.codes['give-order'] = 'give-order'
    world.sponsorships['give-order'] = [{ id: 'S_kwDOOrderOrg01', createdAt: '2025-01-01T00:00:00Z', to: 'tiny-org' }]
  })
  await pasted(page, 'give-order')
  await page.route(isLookup, route => route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ statusCode: 404, message: 'GitHub has no account by that login.' }) }))
  let releaseOlder = () => {}
  const older = new Promise<void>((resolve) => {
    releaseOlder = resolve
  })
  let listReads = 0
  await page.route('**/api/account/sponsorships', async (route) => {
    if (++listReads > 1) return await route.fallback()
    await older
    await route.fulfill({ json: [] })
  })
  const isList = (url: string) => new URL(url).pathname === '/api/account/sponsorships'
  const dialog = page.getByRole('dialog')

  const olderSent = page.waitForRequest(request => isList(request.url()), { timeout: 15_000 })
  await row(page, 'maintainer-two').getByRole('button', { name: 'Give a present to maintainer-two' }).click()
  const popup = context.waitForEvent('page')
  await dialog.getByRole('link', { name: 'Sponsor maintainer-two on GitHub' }).click()
  await (await popup).close()
  await olderSent
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()

  await row(page, 'maintainer-one').getByRole('button', { name: 'Give a present to maintainer-one' }).click()
  const otherPopup = context.waitForEvent('page')
  await dialog.getByRole('link', { name: 'Sponsor maintainer-one on GitHub' }).click()
  await (await otherPopup).close()
  await expect.poll(() => cachedSponsorshipLogins(page), { timeout: 15_000 }).toEqual(['tiny-org'])
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()

  const olderAnswered = page.waitForResponse(response => isList(response.url()))
  releaseOlder()
  await (await olderAnswered).finished()
  await page.waitForTimeout(500)
  expect(await cachedSponsorshipLogins(page)).toEqual(['tiny-org'])
})

test('takes the list\'s own row for a recipient a lookup cannot answer', async ({ page, context }) => {
  server.updateWorld((world) => {
    world.accounts.push({ id: 9609, login: 'give-own-row', type: 'User' })
    world.codes['give-own-row'] = 'give-own-row'
  })
  await pasted(page, 'give-own-row')
  await page.route(isLookup, route => new URL(route.request().url()).pathname.endsWith('/maintainer-two')
    ? route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ statusCode: 404, message: 'GitHub has no account by that login.' }) })
    : route.fallback())
  const listed = rowFor('0123456789abcdef0044', 'maintainer-two', 2002, 2025)
  let listReads = 0
  await page.route('**/api/account/sponsorships', async (route) => {
    listReads++
    await route.fulfill({ json: [listReads === 1 ? { ...listed, placed: false, giftId: null } : { ...listed, placed: true, giftId: listed.id }] })
  })

  await row(page, 'maintainer-two').getByRole('button', { name: 'Give a present to maintainer-two' }).click()
  const dialog = page.getByRole('dialog')
  const popup = context.waitForEvent('page')
  await dialog.getByRole('link', { name: 'Sponsor maintainer-two on GitHub' }).click()
  await (await popup).close()
  await expect(dialog.getByRole('button', { name: 'Place under the tree' })).toBeVisible({ timeout: 15_000 })

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await row(page, 'maintainer-two').getByRole('button', { name: 'Give a present to maintainer-two' }).click()
  await expect.poll(() => listReads, { timeout: 8000 }).toBe(2)
  await expect(dialog.getByRole('link', { name: 'Show it on the tree' })).toBeVisible({ timeout: 15_000 })
  await expect(dialog.getByRole('button', { name: 'Place under the tree' })).toHaveCount(0)
})

test('keeps a sponsorship found by its lookup when a later list read lags behind it', async ({ page, context }) => {
  server.updateWorld((world) => {
    world.accounts.push({ id: 9606, login: 'give-lag', type: 'User' })
    world.codes['give-lag'] = 'give-lag'
  })
  await pasted(page, 'give-lag')
  await page.route(isLookup, route => new URL(route.request().url()).pathname.endsWith('/tiny-org')
    ? route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ statusCode: 404, message: 'GitHub has no account by that login.' }) })
    : route.fallback())
  server.updateWorld((world) => {
    world.sponsorships['give-lag'] = [{ id: 'S_kwDOLagOne001', createdAt: '2026-12-02T18:00:22Z', to: 'maintainer-one', unlisted: true }]
  })
  await row(page, 'maintainer-one').getByRole('button', { name: 'Give a present to maintainer-one' }).click()
  const dialog = page.getByRole('dialog')
  const popup = context.waitForEvent('page')
  await dialog.getByRole('link', { name: 'Sponsor maintainer-one on GitHub' }).click()
  await (await popup).close()
  await expect(dialog.getByRole('heading', { name: 'Your present for maintainer-one' })).toBeVisible({ timeout: 15_000 })
  await dialog.getByRole('button', { name: 'Place under the tree' }).click()
  await expect(dialog.getByRole('status').first()).toHaveText('Placed. It is under the tree.')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(row(page, 'maintainer-one').getByRole('button', { name: 'Your present for maintainer-one' })).toBeVisible()

  const listed = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account/sponsorships' && response.request().method() === 'GET')
  await row(page, 'tiny-org').getByRole('button', { name: 'Give a present to tiny-org' }).click()
  const other = page.getByRole('dialog', { name: 'Give a present to tiny-org' })
  const otherPopup = context.waitForEvent('page')
  await other.getByRole('link', { name: 'Sponsor tiny-org on GitHub' }).click()
  await (await otherPopup).close()
  await listed
  await page.keyboard.press('Escape')
  await expect(other).toBeHidden()
  await expect(row(page, 'maintainer-one').getByRole('button', { name: 'Your present for maintainer-one' })).toBeVisible()
  expect(await cachedSponsorshipLogins(page)).toEqual(['maintainer-one'])
})

test('stops waiting for the sponsorship once /discover is left, even if the dialog never reports closing', async ({ page, context }) => {
  await pasted(page, 'erin')
  await row(page, 'tiny-org').getByRole('button', { name: 'Give a present to tiny-org' }).click()
  const dialog = page.getByRole('dialog')
  const popup = context.waitForEvent('page')
  await dialog.getByRole('link', { name: 'Sponsor tiny-org on GitHub' }).click()
  await (await popup).close()
  await expect(dialog.getByRole('status')).toHaveText(/^Waiting for your sponsorship of tiny-org/)
  await dialog.evaluate(element => element.addEventListener('close', event => event.stopImmediatePropagation(), { capture: true }))

  await page.evaluate(() => (window as unknown as { useNuxtApp: () => { $router: { push: (to: string) => Promise<void> } } }).useNuxtApp().$router.push('/gifts'))
  await expect(page.getByRole('heading', { level: 1, name: 'Every gift on the tree' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Choose what to scan' })).toBeHidden()
  const checks = sponsorshipChecks(page)
  await setVisibility(page, 'hidden')
  await setVisibility(page, 'visible')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.waitForTimeout(WATCH_DELAYS_MS[0]! + WATCH_DELAYS_MS[1]! + 1000)
  expect(checks).toEqual([])
})

test('keeps a present the server accepted as placed when reading the sponsorships again fails', async ({ page, context }) => {
  await pasted(page, 'erin')
  let failReads = false
  await page.route(isLookup, route => failReads
    ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ statusCode: 503, message: 'The server is busy.' }) })
    : route.fallback())
  await row(page, 'tiny-org').getByRole('button', { name: 'Give a present to tiny-org' }).click()
  const dialog = page.getByRole('dialog')
  const popup = context.waitForEvent('page')
  await dialog.getByRole('link', { name: 'Sponsor tiny-org on GitHub' }).click()
  await (await popup).close()
  server.updateWorld((world) => {
    world.sponsorships.erin!.push({ id: 'S_kwDOErinOrg001', createdAt: '2026-12-02T12:00:00Z', to: 'tiny-org' })
  })
  await expect(dialog.getByRole('heading', { name: 'Your present for tiny-org' })).toBeVisible({ timeout: 15_000 })

  failReads = true
  const refused = page.waitForResponse(response => isLookup(response.url()) && response.status() === 503)
  const gifts = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account/gifts' && response.request().method() === 'GET')
  await dialog.getByRole('button', { name: 'Place under the tree' }).click()
  await Promise.all([refused, gifts])
  await page.waitForTimeout(500)
  await expect(dialog.getByRole('status').first()).toHaveText('Placed. It is under the tree.')
  await expect(dialog.getByRole('button', { name: 'Place under the tree' })).toHaveCount(0)
  await expect(dialog.getByRole('link', { name: 'Show it on the tree' })).toBeVisible()
  expect(((await api(page, 'GET', '/api/account/gifts')).json as { to: { login: string } }[]).filter(g => g.to.login === 'tiny-org')).toHaveLength(1)
})

for (const [sponsor, login, reread] of [['erin', 'maintainer-one', 503], ['bob', 'tiny-org', 200]] as const) {
  test(`keeps a present placed when a sponsorships read from before it answers late, after a read that answered ${reread}`, async ({ page, context }) => {
    await pasted(page, sponsor)
    await row(page, login).getByRole('button', { name: `Give a present to ${login}` }).click()
    const dialog = page.getByRole('dialog')
    const popup = context.waitForEvent('page')
    await dialog.getByRole('link', { name: `Sponsor ${login} on GitHub` }).click()
    await (await popup).close()
    server.updateWorld((world) => {
      world.sponsorships[sponsor]!.push({ id: `S_kwDOLate${reread}0001`, createdAt: '2026-12-02T12:00:00Z', to: login })
    })
    await expect(dialog.getByRole('heading', { name: `Your present for ${login}` })).toBeVisible({ timeout: 15_000 })

    let releaseStale!: () => void
    const staleHeld = new Promise<void>((resolve) => {
      releaseStale = resolve
    })
    let reads = 0
    await page.route(isLookup, async (route) => {
      if (++reads > 1) {
        if (reread === 503) await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ statusCode: 503, message: 'The server is busy.' }) })
        else await route.fallback()
        return
      }
      const response = await route.fetch()
      await staleHeld
      await route.fulfill({ response })
    })
    const stale = page.waitForRequest(request => isLookup(request.url()))
    await page.keyboard.press('Escape')
    await row(page, login).getByRole('button', { name: `Give a present to ${login}` }).click()
    const staleRequest = await stale

    const reconciled = page.waitForResponse(response => isLookup(response.url()) && response.status() === reread)
    const gifts = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account/gifts' && response.request().method() === 'GET')
    await dialog.getByRole('button', { name: 'Place under the tree' }).click()
    await Promise.all([reconciled, gifts])
    await page.waitForTimeout(500)
    await expect(dialog.getByRole('status').first()).toHaveText('Placed. It is under the tree.')

    releaseStale()
    expect(((await (await staleRequest.response())!.json()) as { to: { login: string }, placed: boolean })).toMatchObject({ to: { login }, placed: false })
    await page.waitForTimeout(500)
    await expect(dialog.getByRole('status').first()).toHaveText('Placed. It is under the tree.')
    await expect(dialog.getByRole('button', { name: 'Place under the tree' })).toHaveCount(0)
    await expect(dialog.getByRole('link', { name: 'Show it on the tree' })).toBeVisible()
  })
}
