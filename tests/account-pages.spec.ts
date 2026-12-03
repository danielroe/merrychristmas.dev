import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@nuxt/test-utils/playwright'
import type { Locator, Page } from '@playwright/test'
import { api, fakeGitHubServer, holdScans, scanRepo, signIn } from './support/fake-github'

const server = fakeGitHubServer('pages')
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

/** The in-process database starts on the first request that needs it, which is slow while other workers build. */
const FIRST_LOAD_TIMEOUT = 30_000

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

test.beforeEach(async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error' && !/status of (409|429|503)/.test(message.text())) {
      errors.push(message.text())
    }
  })
  await page.route(/^https:\/\/(avatars\.githubusercontent\.com|github\.com)\//, route => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
  pageErrors.set(page, errors)
})

test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page)).toEqual([])
})

const pageErrors = new WeakMap<Page, string[]>()

function rows(region: Locator) {
  return region.locator('.items > li')
}

function tags(row: Locator) {
  return row.locator('.account-row__tags > li')
}

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .options({ rules: { 'label-content-name-mismatch': { enabled: true } } })
    .analyze()
  expect(results.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([])
}

test('the account page explains sign-in when signed out', async ({ page }) => {
  await page.goto('/me')
  await expect(page).toHaveTitle('Your presents and ornaments · merrychristmas.dev')
  await expect(page.getByRole('heading', { level: 1, name: 'Your presents and ornaments' })).toBeVisible()
  await expect(page.getByRole('main').getByRole('link', { name: 'Sign in with GitHub' })).toHaveAttribute('href', '/auth/github')
  await expectNoAxeViolations(page)
})

test('places a sponsorship under the tree, switches it and removes it', async ({ page }) => {
  await signIn(page, 'alice')
  const presents = page.getByRole('region', { name: 'Your presents' })
  await expect(rows(presents)).toHaveCount(3, { timeout: FIRST_LOAD_TIMEOUT })

  const privateRow = rows(presents).filter({ hasText: 'maintainer-two' })
  const privateBox = privateRow.getByRole('checkbox', { name: 'Place anonymously' })
  await expect(privateBox).toBeChecked()
  await expect(privateBox).toBeDisabled()
  await expect(privateBox).toHaveAccessibleDescription('Private on GitHub It will show maintainer-two’s name and not yours.')
  await expect(privateRow).toContainText('It will show maintainer-two’s name and not yours.')
  const publicRow = rows(presents).filter({ hasText: 'tiny-org' })
  const hint = publicRow.getByText('It will show tiny-org’s name and not yours.')
  await expect(hint).toBeHidden()
  await publicRow.getByRole('checkbox', { name: 'Place anonymously' }).check()
  await expect(hint).toBeVisible()
  await expect(publicRow.getByRole('checkbox', { name: 'Place anonymously' })).toHaveAccessibleDescription('It will show tiny-org’s name and not yours.')
  await publicRow.getByRole('checkbox', { name: 'Place anonymously' }).uncheck()
  await expect(hint).toBeHidden()
  await expectNoAxeViolations(page)

  await presents.getByRole('button', { name: 'Place under the tree Present for maintainer-one' }).click()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText('Placed 1 present under the tree.')
  const row = rows(presents).filter({ hasText: 'maintainer-one' })
  await expect(rows(presents)).toHaveCount(3)
  await expect(tags(row)).toHaveCount(0)
  const openLink = row.getByRole('link', { name: 'View it Present for maintainer-one' })
  const openHref = await openLink.getAttribute('href')
  await expect(row.getByRole('link', { name: 'Show it on the tree Present for maintainer-one' })).toHaveAttribute('href', `/?gift=${openHref!.split('/').pop()}`)

  await row.getByRole('button', { name: 'Make anonymous Present for maintainer-one' }).click()
  const confirmSwitch = row.getByRole('button', { name: 'Make it anonymous' })
  await expect(confirmSwitch).toBeFocused()
  await expect(confirmSwitch).toHaveAccessibleDescription('It gets a new link and a new look, with their name on it and not yours. The old link stops working, and images already shared elsewhere stay as they are.')
  await row.getByRole('button', { name: 'Keep it public' }).click()
  await expect(row.getByRole('button', { name: 'Make anonymous Present for maintainer-one' })).toBeFocused()
  await row.getByRole('button', { name: 'Make anonymous Present for maintainer-one' }).click()
  await row.getByRole('button', { name: 'Make it anonymous' }).click()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText('It is anonymous now, with a new link. It will appear on the tree within a few hours.')
  await expect(tags(row)).toHaveText(['Anonymous', 'On the tree within a few hours'])
  await expect(openLink).toHaveCount(0)
  await expect(row.getByRole('button', { name: 'Make public Present for maintainer-one' })).toBeFocused()
  expect((await page.request.get(`/api/gifts/${openHref!.split('/').pop()}`)).status()).toBe(404)

  await row.getByRole('button', { name: 'Make public Present for maintainer-one' }).click()
  await expect(row.getByRole('button', { name: 'Make it public' })).toHaveAccessibleDescription('It gets a new link and a new look, with your name and theirs on it.')
  await row.getByRole('button', { name: 'Make it public' }).click()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText('It is public now, with a new link.')
  await expect(openLink).toHaveAttribute('href', openHref!)

  await row.getByRole('button', { name: 'Remove Present for maintainer-one' }).click()
  const confirm = row.getByRole('button', { name: 'Yes, remove it' })
  await expect(confirm).toBeFocused()
  await expect(confirm).toHaveAccessibleDescription('Remove the present for maintainer-one from the tree?')
  await row.getByRole('button', { name: 'Keep it' }).click()
  await expect(row.getByRole('button', { name: 'Remove Present for maintainer-one' })).toBeFocused()
  await row.getByRole('button', { name: 'Remove Present for maintainer-one' }).click()
  await row.getByRole('button', { name: 'Yes, remove it' }).click()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText('Removed from the tree.')
  await expect(page.getByRole('heading', { name: 'Your presents', exact: true })).toBeFocused()
  await expect(rows(presents).filter({ hasText: 'maintainer-one' }).getByRole('button', { name: 'Place under the tree Present for maintainer-one' })).toBeVisible()
  await expect(rows(presents)).toHaveCount(3)
})

test('places every unplaced sponsorship at once, keeping each choice', async ({ page }) => {
  await signIn(page, 'alice')
  const presents = page.getByRole('region', { name: 'Your presents' })
  await rows(presents).filter({ hasText: 'tiny-org' }).getByRole('checkbox', { name: 'Place anonymously' }).check({ timeout: FIRST_LOAD_TIMEOUT })
  await presents.getByRole('button', { name: 'Place all 3 under the tree' }).click()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText('Placed 3 presents under the tree. Anonymous ones appear on the tree within a few hours.')
  await expect(rows(presents)).toHaveCount(3)
  await expect(tags(rows(presents).filter({ hasText: 'tiny-org' }))).toHaveText(['Anonymous', 'On the tree within a few hours', 'New this Christmas'])
  await expect(tags(rows(presents).filter({ hasText: 'maintainer-one' }))).toHaveCount(0)
  await expect(tags(rows(presents).filter({ hasText: 'maintainer-two' }))).toHaveText(['Anonymous', 'On the tree within a few hours', 'Private on GitHub'])
  await expect(presents.getByRole('button', { name: 'Make public Present for maintainer-two' })).toHaveCount(0)
  await expect(presents.getByRole('button', { name: /^Place all/ })).toHaveCount(0)
})

test('places more than 100 sponsorships in batches, keeping each choice and reporting a partial failure', async ({ page }) => {
  const bodies: { presents: { id: string, anonymous: boolean }[] }[] = []
  let failNext = 2
  await page.route('**/api/account/presents', async (route) => {
    bodies.push(route.request().postDataJSON())
    if (--failNext === 0) {
      await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ status: 503, message: 'The server is busy.' }) })
      return
    }
    await route.continue()
  })

  await signIn(page, 'dave')
  const presents = page.getByRole('region', { name: 'Your presents' })
  await expect(rows(presents)).toHaveCount(150, { timeout: FIRST_LOAD_TIMEOUT })
  await rows(presents).filter({ hasText: 'maint-150' }).getByRole('checkbox', { name: 'Place anonymously' }).check()
  await presents.getByRole('button', { name: 'Place all 150 under the tree' }).click()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText('50 presents could not be placed: The server is busy. Try again to place them.')
  expect(bodies.map(body => body.presents.length)).toEqual([100, 50])
  expect(bodies[1]!.presents.find(p => p.anonymous)).toBeDefined()
  await expect(presents.getByText('The server is busy.')).toHaveCount(50)
  await expect(presents.getByRole('button', { name: /^Place under the tree/ })).toHaveCount(50)

  await presents.getByRole('button', { name: 'Place all 50 under the tree' }).click()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText('Placed 50 presents under the tree. Anonymous ones appear on the tree within a few hours.')
  expect(bodies.map(body => body.presents.length)).toEqual([100, 50, 50])
  await expect(rows(presents)).toHaveCount(150)
  await expect(presents.getByRole('button', { name: /^Place under the tree/ })).toHaveCount(0)
  await expect(tags(rows(presents).filter({ hasText: 'maint-150' }))).toContainText(['Anonymous'])
  await expect(tags(rows(presents).filter({ hasText: 'maint-149' }))).toHaveCount(0)
})

test('shows a sponsorship made on GitHub when the tab regains focus', async ({ page }) => {
  await page.clock.install()
  await signIn(page, 'bob')
  const presents = page.getByRole('region', { name: 'Your presents' })
  await expect(rows(presents)).toHaveCount(1, { timeout: FIRST_LOAD_TIMEOUT })
  await expect(tags(rows(presents))).toHaveText(['One-time'])

  server.updateWorld((world) => {
    world.sponsorships.bob!.push({ id: 'S_kwDOBobNew0001', createdAt: '2026-12-01T11:00:00Z', to: 'helper' })
  })
  await page.clock.fastForward(20_000)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(rows(presents)).toHaveCount(2)
  await expect(tags(rows(presents).filter({ hasText: 'helper' }))).toHaveText(['New this Christmas'])
})

test('the discover page explains sign-in when signed out', async ({ page }) => {
  await page.goto('/discover')
  await expect(page).toHaveTitle('Discover who you depend on · merrychristmas.dev')
  await expect(page.getByRole('main').getByRole('link', { name: 'Sign in with GitHub' })).toBeVisible()
  await expectNoAxeViolations(page)
})

test('scans a pasted lockfile and hangs an ornament from the results', async ({ page, goto }) => {
  await signIn(page, 'bob')
  await goto('/discover', { waitUntil: 'hydration' })
  const world = JSON.parse(readFileSync(server.nuxt.env.FAKE_GITHUB_WORLD, 'utf8'))
  const lockfile = world.repos.find((r: { name: string }) => r.name === 'app').files['pnpm-lock.yaml'] as string
  await page.getByLabel('Paste the file').fill(lockfile)
  const scanFile = page.getByRole('button', { name: 'Scan the file' })
  const release = await holdScans(page)
  await scanFile.click()
  await expect(page.getByRole('region', { name: 'The people behind it' }).getByRole('status').first()).toHaveText('Scanning 3 packages from the pasted text. This can take a minute or two.')
  await expect(page.getByRole('heading', { name: 'The people behind it' })).toBeFocused()
  await expect(page.getByText('3 packages, 2 of them direct dependencies.')).toBeVisible()
  release()
  await expect(page.getByRole('region', { name: 'The people behind it' }).getByRole('status').first()).toHaveText('Scan finished: 3 people and 3 projects.', { timeout: FIRST_LOAD_TIMEOUT })
  await expectNoAxeViolations(page)
  const people = page.getByRole('list', { name: 'People and organisations' })
  const person = people.getByRole('listitem').filter({ has: page.getByRole('link', { name: 'maintainer-two', exact: true }) }).first()
  await person.getByRole('button', { name: 'Hang an ornament for maintainer-two' }).click()
  await person.getByLabel('Merry Christmas, and thank you.').check()
  await person.getByRole('button', { name: 'Hang the ornament' }).click()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText('Your ornament for maintainer-two is on the tree.')
  await expect(person.getByRole('heading', { name: 'Your ornament for maintainer-two is on the tree.' })).toBeFocused()

  const quiet = people.getByRole('listitem').filter({ has: page.getByRole('link', { name: 'patchy-dev', exact: true }) }).first()
  await quiet.getByRole('button', { name: 'Hang an ornament for patchy-dev' }).click()
  await quiet.getByLabel('Thank you for your work.').check()
  await quiet.getByLabel('Hang it anonymously').check()
  await quiet.getByRole('button', { name: 'Hang the ornament' }).click()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText('Your anonymous ornament for patchy-dev will appear on the tree within a few hours.')
  await expect(quiet.getByText('Your anonymous ornament for patchy-dev will appear on the tree within a few hours.')).toBeFocused()
  await expect(quiet.getByRole('link', { name: /View your ornament/ })).toHaveCount(0)
  await expect(quiet.getByRole('region', { name: 'Share this ornament' })).toHaveCount(0)
  await expect(quiet.getByRole('link', { name: 'Show it on the tree' })).toHaveCount(0)

  await page.getByRole('button', { name: 'Scan something else' }).click()
  await scanFile.click()
  await expect(page.getByRole('region', { name: 'The people behind it' }).getByRole('status').first()).toHaveText('Scan finished: 3 people and 3 projects.', { timeout: FIRST_LOAD_TIMEOUT })
  await expect(people.locator(':scope > li p:first-child > a')).toContainText(['maintainer-two'])
})

test('leaves the accounts the visitor sponsors out of their scan, without saying so', async ({ page }) => {
  await signIn(page, 'alice')
  await page.goto('/discover')
  await scanRepo(page, 'alice/app')
  await expect(page.getByRole('region', { name: 'The people behind it' }).getByRole('status').first()).toHaveText('Scan finished: 2 people and 3 projects.', { timeout: FIRST_LOAD_TIMEOUT })
  const people = page.getByRole('list', { name: 'People and organisations' })
  await expect(people.locator(':scope > li p:first-child > a')).toHaveText(['helper', 'patchy-dev'])
  const core = page.getByRole('list', { name: 'Projects' }).getByRole('listitem').filter({ hasText: 'one/core' }).first()
  await core.getByRole('button', { name: /more contributors? to one\/core/ }).click()
  await expect(page.getByRole('main')).not.toContainText(/maintainer-one|maintainer-two|tiny-org|sponsor already|already sponsor/i)
})

test('leaves the account that runs the scan out of it', async ({ page, goto }) => {
  await signIn(page, 'maintainer-one')
  await goto('/discover', { waitUntil: 'hydration' })
  const world = JSON.parse(readFileSync(server.nuxt.env.FAKE_GITHUB_WORLD, 'utf8'))
  await page.getByLabel('Paste the file').fill(world.repos.find((r: { name: string }) => r.name === 'app').files['pnpm-lock.yaml'])
  await page.getByRole('button', { name: 'Scan the file' }).click()
  await expect(page.getByRole('region', { name: 'The people behind it' }).getByRole('status').first()).toHaveText('Scan finished: 4 people and 3 projects.', { timeout: FIRST_LOAD_TIMEOUT })
  const people = page.getByRole('list', { name: 'People and organisations' })
  await expect(people.locator(':scope > li p:first-child > a')).toHaveText(['maintainer-two', 'tiny-org', 'helper', 'patchy-dev'])
  await expect(people).not.toContainText('maintainer-one')
  await expect(page.getByRole('list', { name: 'Projects' })).not.toContainText('maintainer-one')
})

test('scans a repository and ranks the people behind it', async ({ page }) => {
  await signIn(page, 'dave')
  await page.goto('/discover')
  const release = await holdScans(page)
  await scanRepo(page, 'dave/app')
  await expect(page.getByRole('region', { name: 'The people behind it' }).getByRole('status').first()).toHaveText('Scanning 3 packages from dave/app. This can take a minute or two.')
  release()
  await expect(page.getByRole('region', { name: 'The people behind it' }).getByRole('status').first()).toHaveText('Scan finished: 5 people and 3 projects.', { timeout: FIRST_LOAD_TIMEOUT })

  const people = page.getByRole('list', { name: 'People and organisations' })
  await expect(people.locator(':scope > li p:first-child > a')).toHaveText(['maintainer-one', 'maintainer-two', 'tiny-org', 'helper', 'patchy-dev'])
  const give = people.getByRole('button', { name: 'Give a present to maintainer-one', exact: true })
  await expect(give).toHaveAttribute('aria-haspopup', 'dialog')
  await expect(give).toHaveText('Give a present')
  await expect(people.getByRole('listitem').filter({ hasText: 'tiny-org' })).toContainText('Named by the project')
  await expect(people.getByText('busy-script')).toHaveCount(0)
  const labels = await people.locator(':scope > li .actions button').evaluateAll(buttons => buttons.map(button => (button as HTMLElement).innerText.replace(/\s+/g, ' ').trim()))
  expect(new Set(labels)).toEqual(new Set(['Give a present', 'Hang an ornament']))

  const projects = page.getByRole('list', { name: 'Projects' })
  const core = projects.getByRole('listitem').filter({ hasText: 'one/core' }).first()
  await expect(core.getByRole('link', { name: 'Fund one/core on Open Collective' })).toBeVisible()
  await expect(core.getByRole('link', { name: /javascript/ })).toHaveCount(0)
  const more = core.getByRole('button', { name: '2 more contributors to one/core' })
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await more.click()
  await expect(more).toHaveAttribute('aria-expanded', 'true')
  await expect(core.getByRole('link', { name: 'busy-script' })).toBeVisible()
  await expectNoAxeViolations(page)

  const helper = people.getByRole('listitem').filter({ has: page.getByRole('link', { name: 'helper', exact: true }) }).first()
  await helper.getByRole('button', { name: 'Hang an ornament for helper' }).click()
  await helper.getByRole('button', { name: 'Hang the ornament' }).click()
  await expect(helper.getByRole('alert')).toHaveText('Choose a message for the ornament.')
  await helper.getByLabel('Your work got me unstuck this year.').check()
  await helper.getByRole('button', { name: 'Hang the ornament' }).click()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText('Your ornament for helper is on the tree.')
  await expect(helper.getByRole('heading', { name: 'Your ornament for helper is on the tree.' })).toBeFocused()
  await expect(helper.getByRole('button', { name: 'Hang an ornament for helper' })).toHaveCount(0)
})

test('reflows at 320 CSS pixels without horizontal scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await signIn(page, 'alice')
  for (const path of ['/me', '/discover']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, path).toBeLessThanOrEqual(0)
  }
  await signIn(page, 'dave')
  await page.goto('/discover')
  await scanRepo(page, 'dave/app')
  await expect(page.getByRole('region', { name: 'The people behind it' }).getByRole('status').first()).toHaveText(/^Scan finished/, { timeout: FIRST_LOAD_TIMEOUT })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  const links = await page.getByRole('list', { name: 'People and organisations' }).getByRole('button', { name: /^Give a present to / }).all()
  expect(links.length).toBeGreaterThan(0)
  for (const link of links) {
    await expect(link).toHaveText('Give a present')
    expect(await link.evaluate(element => element.scrollWidth <= element.clientWidth && element.getBoundingClientRect().right <= 320)).toBe(true)
  }
})

test('offers no ornament for someone who has turned gifts off, in the list a scan ends with', async ({ page, goto }) => {
  await signIn(page, 'maintainer-one')
  expect((await api(page, 'PUT', '/api/account/opt-out', { optedOut: true })).status).toBe(200)
  await signIn(page, 'dave')
  server.updateWorld((world) => {
    world.packages['opt-out-slow'] = 'slow/opt-out'
    world.repos.push({ owner: 'slow', name: 'opt-out', delayMs: 2000, contributors: [{ login: 'helper', weeklyCommits: [1, 1] }] })
  })
  await goto('/discover', { waitUntil: 'hydration' })
  await page.getByLabel('Paste the file').fill(JSON.stringify({ name: 'streamed', dependencies: { 'one-core': '1.0.0', 'opt-out-slow': '1.0.0' } }))
  const watched = page.evaluate(() => new Promise<{ checks: number, streaming: number, shown: number, offeredToOthers: boolean }>((resolve) => {
    const seen = { checks: 0, streaming: 0, shown: 0, offeredToOthers: false }
    const offers = (row: Element) => [...row.querySelectorAll('button')].some(button => /Hang an ornament/.test(button.textContent ?? '') && button.checkVisibility({ visibilityProperty: true }))
    const check = () => {
      const rows = [...document.querySelectorAll<HTMLElement>('[aria-labelledby="people-heading"] > li')]
      const one = rows.find(row => row.querySelector('p a')?.textContent === 'maintainer-one')
      const finished = /^Scan finished/.test(document.querySelector('main [role="status"]')?.textContent?.trim() ?? '')
      if (one) {
        seen.checks++
        if (!finished) seen.streaming++
        if (offers(one)) seen.shown++
      }
      seen.offeredToOthers ||= rows.some(row => row !== one && offers(row))
      if (finished) {
        observer.disconnect()
        resolve(seen)
      }
    }
    const observer = new MutationObserver(check)
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true })
  }))
  await page.getByRole('button', { name: 'Scan the file' }).click()
  await expect(page.getByRole('region', { name: 'The people behind it' }).getByRole('status').first()).toHaveText(/^Scan finished/, { timeout: FIRST_LOAD_TIMEOUT })
  const seen = await watched
  expect(seen.streaming).toBe(0)
  expect(seen.checks).toBeGreaterThan(0)
  expect(seen.shown).toBe(0)
  expect(seen.offeredToOthers).toBe(true)
  const people = page.getByRole('list', { name: 'People and organisations' })
  const one = people.getByRole('listitem').filter({ has: page.getByRole('link', { name: 'maintainer-one', exact: true }) }).first()
  await expect(one.getByRole('link', { name: 'Sponsor maintainer-one on GitHub' })).toBeVisible()
  await expect(one.getByRole('button', { name: /Give a present/ })).toHaveCount(0)
  await expect(one.getByRole('button', { name: /Hang an ornament/ })).toHaveCount(0)
  // An earlier test in this file hangs dave's ornament for helper, which the row then links to.
  await expect(people.getByRole('button', { name: 'Hang an ornament for helper' }).or(people.getByRole('link', { name: 'View your ornament for helper' }))).toBeVisible()
  await signIn(page, 'maintainer-one')
  expect((await api(page, 'PUT', '/api/account/opt-out', { optedOut: false })).status).toBe(200)
})
