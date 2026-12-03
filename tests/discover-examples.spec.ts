import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page } from '@playwright/test'
import type { DiscoverExample } from '../shared/utils/discovery/examples'
import { api, fakeGitHubServer, returnFromGitHub, signIn } from './support/fake-github'

const server = fakeGitHubServer('discover-examples')
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const examples = (JSON.parse(readFileSync(new URL('../server/utils/discovery/example-scans.json', import.meta.url), 'utf8')) as { examples: DiscoverExample[] }).examples
const NUXT = examples.find(example => example.slug === 'nuxt')!
const GIVER = NUXT.ranking.people.find(person => person.listed && person.hasSponsorsListing)!
const LISTED = NUXT.ranking.people.filter(person => person.listed).length
const NUXT_NOTE = /^A sample scan of nuxt\/nuxt, run on /

test.beforeEach(async ({ page, context }) => {
  await context.route(/^https:\/\/(avatars\.githubusercontent\.com|github\.com)\//, route => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
  page.on('pageerror', error => expect(error.message).toBe(''))
})

function results(page: Page) {
  return page.getByRole('region', { name: 'The people behind it' })
}

function people(page: Page) {
  return page.getByRole('list', { name: 'People and organisations' })
}

function choices(page: Page) {
  return page.getByRole('list', { name: 'Sample scans' }).getByRole('button')
}

test('shows a signed-out visitor sample scans, without calling GitHub for them', async ({ page }) => {
  await page.goto('/discover')
  await expect(page.getByRole('list', { name: 'How it works' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'See what a scan looks like' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'See sample scans' })).toBeVisible()

  await page.getByRole('button', { name: 'See sample scans' }).click()
  await expect(page).toHaveURL(/\/discover\?samples=1$/)
  await expect(page.getByRole('heading', { name: 'Choose a sample scan' })).toBeFocused()
  await expect(choices(page)).toHaveCount(examples.length)
  for (const example of examples) {
    await expect(page.getByRole('button', { name: new RegExp(`^${example.source}`) })).toContainText(example.description)
  }

  await page.getByRole('button', { name: /^nuxt\/nuxt/ }).click()
  await expect(page).toHaveURL(/example=nuxt/)
  await expect(choices(page)).toHaveCount(0)
  await expect(results(page).getByRole('status')).toHaveText(`Scan finished: ${LISTED} people and ${NUXT.ranking.projects.length} projects.`)
  await expect(page.getByText(NUXT_NOTE)).toBeVisible()
  await expect(page.getByText(new RegExp(`covering ${NUXT.packages.total} of its packages`))).toBeVisible()
  await expect(page.getByText('60 packages, 60 of them direct dependencies.')).toBeVisible()
  await expect(results(page).getByText(`Scanned ${NUXT.repoTotal} of ${NUXT.repoTotal} repositories`)).toBeVisible()

  const row = people(page).getByRole('listitem').filter({ has: page.getByRole('link', { name: GIVER.login, exact: true }) })
  await expect(row.getByRole('link', { name: `Sign in to give a present to ${GIVER.login}` })).toHaveAttribute('href', '/auth/github?return=%2Fdiscover%3Fexample%3Dnuxt')
  await expect(row.getByRole('link', { name: `Sign in to hang an ornament for ${GIVER.login}` })).toHaveAttribute('href', '/auth/github?return=%2Fdiscover%3Fexample%3Dnuxt')

  expect(server.requests()).toEqual([])
  const violations = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .options({ rules: { 'label-content-name-mismatch': { enabled: true } } })
    .analyze()
  expect(violations.violations.map(violation => `${violation.id}: ${violation.nodes.map(node => node.target.join(' ')).join(', ')}`)).toEqual([])
})

test('paints the page without moving it, whether or not it opens a sample', async ({ page }) => {
  await page.addInitScript(() => {
    const seen = { shift: 0 }
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number, hadRecentInput: boolean })[]) {
        if (!entry.hadRecentInput) seen.shift += entry.value
      }
    }).observe({ type: 'layout-shift', buffered: true })
    Object.defineProperty(window, '__shifts', { value: seen })
  })

  for (const path of ['/discover', `/discover?example=${NUXT.slug}`]) {
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    expect(await page.evaluate(() => (window as unknown as { __shifts: { shift: number } }).__shifts.shift), path).toBe(0)
  }
})

test('sends a sample page small enough to parse, with the whole counts in the first paint', async ({ page }) => {
  const flask = examples.find(example => example.slug === 'flask')!
  const listed = flask.ranking.people.filter(person => person.listed).length
  const html = await (await page.request.get('/discover?example=flask')).text()

  expect(html.length).toBeLessThan(320_000)
  expect(html).toContain(`Scan finished: ${listed} people and ${flask.ranking.projects.length} projects.`)
  expect(html.split('<li class="person frame"').length - 1).toBeLessThanOrEqual(50)
})

test('returns a visitor who signs in from a sample to the sample', async ({ page }) => {
  server.updateWorld((world) => {
    world.accounts.push({ id: GIVER.id!, login: GIVER.login, type: 'User', hasSponsorsListing: true })
    world.sponsorships.alice = [{ id: 'S_kwDOAliceExample1', createdAt: '2025-01-01T00:00:00Z', to: GIVER.login }]
  })
  await page.goto('/discover?samples=1')
  await page.getByRole('button', { name: /^nuxt\/nuxt/ }).click()
  const link = people(page).getByRole('link', { name: `Sign in to give a present to ${GIVER.login}` })
  await returnFromGitHub(page, 'alice', (await link.getAttribute('href'))!)

  await page.waitForURL(/\/discover\?example=nuxt$/)
  await expect(results(page).getByRole('status')).toHaveText(/^Scan finished: /)
  await expect(page.getByText(NUXT_NOTE)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'See what a scan looks like' })).toHaveCount(0)

  await people(page).getByRole('button', { name: `Give a present to ${GIVER.login}` }).click()
  await expect(page.getByRole('dialog', { name: `Your present for ${GIVER.login}` })).toBeVisible()
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'Scan something else' }).click()
  await expect(page).toHaveURL(/\/discover$/)
  await expect(page.getByRole('heading', { name: 'Choose what to scan' })).toBeVisible()
  await expect(results(page)).toHaveCount(0)
})

test('tells a signed-in visitor that a sample does not exist', async ({ page }) => {
  await signIn(page, 'alice')
  await page.goto('/discover?example=missing')
  await expect(results(page).getByRole('alert')).toHaveText('That sample scan could not be loaded.')
  await expect(page.getByText('Nothing is being scanned right now.')).toHaveCount(0)
})

test('says when a sample does not exist', async ({ page }) => {
  await page.goto('/discover?example=missing')
  await expect(results(page).getByRole('alert')).toHaveText('That sample scan could not be loaded.')
  await expect(page.getByRole('button', { name: /^Choose a sample scan/ })).toBeVisible()
})

test('leaves out someone who has turned gifts off since the samples were made', async ({ page }) => {
  const person = NUXT.ranking.people.find(who => who.listed && who.id !== null)!
  server.updateWorld((world) => {
    world.accounts.push({ id: person.id!, login: 'opted-out-example', type: 'User' })
    world.codes['opted-out-example'] = 'opted-out-example'
  })
  await signIn(page, 'opted-out-example')
  expect((await api(page, 'PUT', '/api/account/opt-out', { optedOut: true })).status).toBe(200)
  const listed = async () => ((await api(page, 'GET', '/api/discover/examples')).json as { slug: string, people: number }[]).find(example => example.slug === 'nuxt')!.people
  const removed = NUXT.ranking.people.filter(who => who.listed && who.id === person.id).length
  expect(await listed()).toBe(LISTED - removed)

  await page.goto('/discover?example=nuxt')
  await expect(results(page).getByRole('status')).toHaveText(/^Scan finished: /)
  await expect(results(page).getByRole('link', { name: person.login, exact: true })).toHaveCount(0)

  expect((await api(page, 'PUT', '/api/account/opt-out', { optedOut: false })).status).toBe(200)
  expect(await listed()).toBe(LISTED)
  await page.goto('/discover?example=nuxt')
  await expect(results(page).getByRole('link', { name: person.login, exact: true })).toHaveCount(1)
})

test('clears the sample it leaves when another is chosen', async ({ page }) => {
  await page.goto('/discover?samples=1')
  await page.getByRole('button', { name: /^nuxt\/nuxt/ }).click()
  await expect(page.getByText(NUXT_NOTE)).toBeVisible()
  await expect(people(page).getByRole('listitem').first()).toBeVisible()

  await page.getByRole('button', { name: /^Choose a sample scan/ }).click()
  await expect(page).toHaveURL(/\/discover\?samples=1$/)
  await expect(results(page)).toHaveCount(0)

  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/discover/examples/vue', async (route) => {
    await held
    await route.fallback()
  })
  await page.getByRole('button', { name: /^vuejs\/core/ }).click()

  await expect(page).toHaveURL(/example=vue/)
  await expect(results(page).getByRole('status')).toHaveText('Loading the sample scan…')
  await expect(page.getByText(NUXT_NOTE)).toHaveCount(0)
  await expect(people(page)).toHaveCount(0)

  release()
  await expect(page.getByText(/^A sample scan of vuejs\/core, run on /)).toBeVisible()
  await expect(people(page).getByRole('listitem').first()).toBeVisible()
  await page.unroute('**/api/discover/examples/vue')
})

test('offers no card to share for a sample scan, signed out or in', async ({ page }) => {
  await page.goto('/discover?example=nuxt')
  await expect(results(page).getByRole('status').first()).toHaveText(/^Scan finished: /)
  await expect(page.getByRole('region', { name: 'Share your result' })).toHaveCount(0)

  await signIn(page, 'alice')
  await page.goto('/discover?example=nuxt')
  await expect(results(page).getByRole('status').first()).toHaveText(/^Scan finished: /)
  await expect(page.getByRole('region', { name: 'Share your result' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Copy link' })).toHaveCount(0)
})

test('reaches the sample scans in the first screen on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/discover')

  const link = page.getByRole('link', { name: 'See a sample scan' })
  await expect(link).toBeVisible()
  const box = (await link.boundingBox())!
  expect(box.y + box.height).toBeLessThanOrEqual(844)

  await link.click()
  await expect(page).toHaveURL(/\/discover\?samples=1$/)
  await expect(page.getByRole('heading', { name: 'Choose a sample scan' })).toBeFocused()

  await page.getByRole('button', { name: 'Back to sign in' }).click()
  await expect(page).toHaveURL(/\/discover$/)
  await expect(link).toBeFocused()
})

test('brings the first person row into the first screen on a phone sample page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    const seen = { shift: 0 }
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number, hadRecentInput: boolean })[]) {
        if (!entry.hadRecentInput) seen.shift += entry.value
      }
    }).observe({ type: 'layout-shift', buffered: true })
    Object.defineProperty(window, '__shifts', { value: seen })
  })

  await page.goto(`/discover?example=${NUXT.slug}`)
  await page.waitForLoadState('networkidle')
  const firstPerson = people(page).getByRole('listitem').first()
  await expect(firstPerson).toBeVisible()
  const box = (await firstPerson.boundingBox())!
  expect(box.y).toBeLessThanOrEqual(740)
  expect(await page.evaluate(() => (window as unknown as { __shifts: { shift: number } }).__shifts.shift)).toBe(0)
})
