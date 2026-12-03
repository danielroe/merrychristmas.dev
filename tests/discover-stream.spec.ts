import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page } from '@playwright/test'
import { fakeGitHubServer, signIn, waitForHydration } from './support/fake-github'

const server = fakeGitHubServer('discover-stream')
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

const FIRST_LOAD_TIMEOUT = 30_000
const SCAN_TIMEOUT = 60_000
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const REPOS = 12
const PEOPLE_PER_REPO = 10

let scans = 0
/** Resolves once the last scan's response has been read to the end. */
let streamEnded = Promise.resolve()

/**
 * Twelve repositories that GitHub counts one after another, each with ten people who committed in
 * more weeks than the last repository's, so the ranking differs from the order people are found in.
 * One person from the first also works on every third, so their details grow as the scan runs.
 */
function streamingPackages() {
  const scan = ++scans
  const packages: string[] = []

  server.updateWorld((world) => {
    for (let r = 1; r <= REPOS; r++) {
      const repo = `s${scan}r${String(r).padStart(2, '0')}`
      const contributors = Array.from({ length: PEOPLE_PER_REPO }, (_, j) => {
        const login = `${repo}-p${j + 1}`
        world.accounts.push({ id: 900_000 + scan * 10_000 + r * 100 + j, login, type: 'User', hasSponsorsListing: j % 2 === 0, sponsorsCount: 20 })
        return { login, weeklyCommits: Array.from({ length: r + 1 }, () => 2 + (j % 3)) }
      })
      if (r % 3 === 0) {
        contributors.push({ login: `s${scan}r01-p1`, weeklyCommits: [5, 5] })
      }
      world.packages[repo] = `stream/${repo}`
      world.repos.push({ owner: 'stream', name: repo, delayMs: r * 400, contributors })
      packages.push(repo)
    }
  })
  return JSON.stringify({ name: 'streaming', dependencies: Object.fromEntries(packages.map(name => [name, '1.0.0'])) })
}

/** Signs in as `login` and starts a scan. Accounts take turns, because each may start ten scans in ten minutes. */
async function startScan(page: Page, login: string) {
  await page.setViewportSize({ width: 1280, height: 900 })
  await signIn(page, login)
  await page.route(/^https:\/\/(avatars\.githubusercontent\.com|github\.com)\//, route => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }).catch(() => {}))
  await page.goto('/discover')
  await waitForHydration(page)
  await page.getByLabel('Paste the file').fill(streamingPackages())
  const response = page.waitForResponse('**/api/discover')
  await page.getByRole('button', { name: 'Scan the file' }).click()
  streamEnded = response.then(r => r.finished()).then(() => {}, () => {})
  await expect(page.getByRole('progressbar', { name: /^Scanned \d+ of 12 repositories$/ })).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT })
}

function people(page: Page) {
  return page.getByRole('list', { name: 'People and organisations' }).locator(':scope > li')
}

function projectsHeading(page: Page) {
  return page.getByRole('heading', { name: 'Projects' })
}

/** Records, every frame until the scan is reported finished, how many rows there are and which login leads. */
async function recordUntilFinished(page: Page) {
  return await page.evaluate(async () => {
    const samples: { rows: number, first: string | null, found: string | null }[] = []
    await new Promise<void>((resolve) => {
      const tick = () => {
        const rows = [...document.querySelectorAll<HTMLElement>('[aria-labelledby="people-heading"] > li')]
        samples.push({ rows: rows.length, first: rows[0]?.querySelector('p a')?.textContent ?? null, found: document.querySelector('.progress__found')?.textContent?.trim() ?? null })
        if (/^(Scan finished|The scan stopped)/.test(document.querySelector('main [role="status"]')?.textContent?.trim() ?? '')) {
          resolve()
          return
        }
        requestAnimationFrame(tick)
      }
      tick()
    })
    return samples
  })
}

test('lists nobody while the scan runs, then the whole ranking at once, in an order that never changes', async ({ page }) => {
  await startScan(page, 'dave')
  const focused = page.getByRole('button', { name: 'Scan something else' })
  await focused.focus()
  const samples = await recordUntilFinished(page)

  const during = samples.slice(0, -1)
  expect(during.length).toBeGreaterThan(10)
  expect(during.every(sample => sample.rows === 0)).toBe(true)
  expect(during.some(sample => /^[1-9]\d* (person|people) so far$/.test(sample.found ?? ''))).toBe(true)

  await expect(people(page).first()).toBeVisible()
  const first = await people(page).first().locator('p a').first().textContent()
  expect(first).toMatch(/^s\d+r\d+-p\d+$/)
  await expect(projectsHeading(page)).toBeVisible()
  await expect(focused).toBeFocused()
  await page.waitForTimeout(1000)
  await expect(people(page).first().locator('p a').first()).toHaveText(first!)
  await expect(page.getByRole('region', { name: 'The people behind it' }).getByRole('status').first()).toHaveText(/^Scan finished: \d+ people and 12 projects\.$/)
})

test('says how far the scan has got, and that the ranked list comes at the end', async ({ page }) => {
  await startScan(page, 'bob')
  await expect(page.getByRole('paragraph').filter({ hasText: 'Everyone found appears here, ranked, once the scan finishes.' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'People and organisations' })).toHaveCount(0)
  await expect(projectsHeading(page)).toBeVisible({ timeout: SCAN_TIMEOUT })
  await expect(page.getByRole('paragraph').filter({ hasText: 'Everyone found appears here' })).toHaveCount(0)
  await expect(page.getByRole('progressbar', { name: 'Scanned 12 of 12 repositories' })).toBeVisible()
})

test('shows every row with its present already known, the present before the ornament', async ({ page }) => {
  await startScan(page, 'erin')
  await expect(projectsHeading(page)).toBeVisible({ timeout: SCAN_TIMEOUT })
  const more = page.getByRole('button', { name: /^Show \d+ more people$/ })
  while (await more.isVisible()) await more.click()
  const sponsored = people(page).filter({ has: page.getByRole('button', { name: /^Give a present to / }) })
  const unlisted = people(page).filter({ hasNot: page.getByRole('button', { name: /^Give a present to / }) })
  expect(await sponsored.count()).toBeGreaterThan(0)
  expect(await unlisted.count()).toBeGreaterThan(0)
  for (const row of (await sponsored.all()).slice(0, 5)) {
    await expect(row.locator('.actions > *')).toHaveText(['Give a present', 'Hang an ornament'])
  }
  const hangOf = async (row: typeof sponsored) => (await row.first().getByRole('button', { name: /^Hang an ornament/ }).boundingBox())!
  expect(Math.abs((await hangOf(sponsored)).x - (await hangOf(unlisted)).x)).toBeLessThanOrEqual(1)

  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .options({ rules: { 'label-content-name-mismatch': { enabled: true } } })
    .analyze()
  expect(results.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([])
})

test('says a scan was replaced at once, in the progress area, and lists what it found', async ({ page, context }) => {
  await startScan(page, 'dave')
  const other = await context.newPage()
  await other.goto('/robots.txt')
  await other.evaluate(() => {
    void fetch('/api/discover', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ packages: [{ name: 'four-lib', direct: true }] }) }).then(r => r.text())
  })
  await expect(page.getByRole('alert')).toHaveText('A newer scan from your account took over, so this one stopped.', { timeout: SCAN_TIMEOUT })
  await streamEnded
  await expect(page.getByRole('region', { name: 'The people behind it' }).getByRole('status').first()).toHaveText(/^The scan stopped early\./)
  await other.close()
})
