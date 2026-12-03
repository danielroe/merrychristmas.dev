import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@nuxt/test-utils/playwright'
import type { Locator, Page } from '@playwright/test'
import { fakeGitHubServer, signIn } from './support/fake-github'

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
 * more weeks than the last repository's, so a list ranked as it streams would put each arrival first.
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
async function startScan(page: Page, login: string, { avatarDelay = 0 } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 })
  await signIn(page, login)
  await page.route(/^https:\/\/(avatars\.githubusercontent\.com|github\.com)\//, async (route) => {
    await new Promise(resolve => setTimeout(resolve, avatarDelay))
    await route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }).catch(() => {})
  })
  await page.goto('/discover')
  await page.getByLabel('Paste the file').fill(streamingPackages())
  const response = page.waitForResponse('**/api/discover')
  await page.getByRole('button', { name: 'Scan the file' }).click()
  streamEnded = response.then(r => r.finished()).then(() => {}, () => {})
  const first = people(page).first()
  await expect(first).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT })
  return first
}

function people(page: Page) {
  return page.getByRole('list', { name: 'People and organisations' }).locator(':scope > li')
}

/** Where an element sits on the page, whatever the scroll position. */
function pageBox(locator: Locator) {
  return locator.evaluate((element) => {
    const box = element.getBoundingClientRect()
    return { top: box.top + window.scrollY, left: box.left, width: box.width, height: box.height }
  })
}

function projectsHeading(page: Page) {
  return page.getByRole('heading', { name: 'Projects' })
}

/** Records, every frame until the list settles, where the row for `login` is, how many rows there are and what each says. */
async function recordUntilSettled(page: Page, login: string) {
  return await page.evaluate(async (login) => {
    const samples: { top: number, index: number, rows: number, scrollY: number, height: number, texts: Record<string, string> }[] = []
    await new Promise<void>((resolve) => {
      const tick = () => {
        if (/^(Scan finished|The scan stopped)/.test(document.querySelector('main [role="status"]')?.textContent?.trim() ?? '')) {
          resolve()
          return
        }
        const rows = [...document.querySelectorAll<HTMLElement>('[aria-labelledby="people-heading"] > li')]
        const index = rows.findIndex(row => row.querySelector('p a')?.textContent === login)
        const row = rows[index]
        if (row) {
          const box = row.getBoundingClientRect()
          const texts = Object.fromEntries(rows.map(row => [row.querySelector('p a')!.textContent!, row.textContent!.replace(/\s+/g, ' ')]))
          samples.push({ top: Math.round(box.top + window.scrollY), index, rows: rows.length, scrollY: window.scrollY, height: Math.round(box.height), texts })
        }
        requestAnimationFrame(tick)
      }
      tick()
    })
    return samples
  }, login)
}

test('keeps every person in place while the scan streams, then settles into the ranking once', async ({ page }) => {
  const first = await startScan(page, 'dave', { avatarDelay: 1500 })
  const login = (await first.locator('p a').first().textContent())!
  const focused = page.getByRole('button', { name: 'Scan something else' })
  await focused.focus()
  const heading = page.getByRole('heading', { name: 'People and organisations' })
  await heading.evaluate(element => window.scrollTo({ top: element.getBoundingClientRect().top + window.scrollY - 10, behavior: 'instant' }))
  const headingTop = await heading.evaluate(element => element.getBoundingClientRect().top)
  await page.mouse.move(1270, 5)
  const samples = await recordUntilSettled(page, login)

  expect(samples.length).toBeGreaterThan(10)
  for (const [index, sample] of samples.entries()) {
    if (index) expect(sample.rows, `sample ${index}`).toBeGreaterThanOrEqual(samples[index - 1]!.rows)
  }
  expect(new Set(samples.map(s => s.index))).toEqual(new Set([0]))
  expect(new Set(samples.map(s => s.top)).size).toBe(1)
  expect(new Set(samples.map(s => s.height)).size).toBe(1)
  expect(new Set(samples.map(s => s.scrollY)).size).toBe(1)
  const seen = new Map<string, Set<string>>()
  for (const sample of samples) {
    for (const [person, text] of Object.entries(sample.texts)) {
      seen.set(person, (seen.get(person) ?? new Set()).add(text))
    }
  }
  const returning = [...seen.keys()].find(person => /r01-p1$/.test(person))!
  expect(seen.get(returning)).toEqual(new Set([expect.stringContaining('Contributed to stream/')]))
  expect([...seen.values()].filter(texts => texts.size > 1)).toEqual([])

  await expect(projectsHeading(page)).toBeVisible()
  await expect(focused).toBeFocused()
  expect(await heading.evaluate(element => element.getBoundingClientRect().top)).toBeCloseTo(headingTop, 0)
  await expect(people(page).first().locator('p a').first()).not.toHaveText(login)
  await expect(people(page).filter({ has: page.getByRole('link', { name: returning, exact: true }) })).toContainText(/Contributed to stream\/s\d+r01, stream\/s\d+r03/)
  await expect(page.getByRole('main').getByRole('status')).toHaveText(/^Scan finished: \d+ people and 12 projects\.$/)
})

test('says how far the scan has got, and that the order is not the ranking yet', async ({ page }) => {
  await startScan(page, 'bob')
  const progress = page.getByRole('progressbar', { name: /^Scanned \d+ of 12 repositories$/ })
  await expect(progress).toBeVisible()
  await expect(page.getByRole('paragraph').filter({ hasText: 'Listed in the order they were found. They are ranked when the scan finishes.' })).toBeVisible()
  await page.mouse.move(5, 5)
  await expect(projectsHeading(page)).toBeVisible({ timeout: SCAN_TIMEOUT })
  await expect(page.getByText('Listed in the order they were found.')).toHaveCount(0)
  await expect(page.getByRole('progressbar', { name: 'Scanned 12 of 12 repositories' })).toBeVisible()
})

test('a present action that appears mid-scan fills space the row already kept, beside the ornament action', async ({ page }) => {
  const first = await startScan(page, 'dave')
  const before = await pageBox(first)
  const link = first.getByRole('button', { name: /^Give a present to / })
  if (!await link.isVisible()) {
    await expect(first.locator('.sponsor--pending')).toHaveCount(1)
  }
  await expect(link).toBeVisible({ timeout: SCAN_TIMEOUT })
  await expect(first.locator('.sponsor--pending')).toHaveCount(0)
  await expect(projectsHeading(page)).toHaveCount(0)
  expect(await pageBox(first)).toEqual(before)
  const hang = (await first.getByRole('button', { name: /^Hang an ornament/ }).boundingBox())!
  const sponsor = (await link.boundingBox())!
  expect(Math.abs((hang.y + hang.height / 2) - (sponsor.y + sponsor.height / 2))).toBeLessThanOrEqual(1)
  await link.hover()
  await expect(link).toHaveAttribute('aria-haspopup', 'dialog')
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .options({ rules: { 'label-content-name-mismatch': { enabled: true } } })
    .analyze()
  expect(results.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([])
})

test('a person with no Sponsors listing has the ornament action first, with the kept space after it, until the scan settles', async ({ page }) => {
  await startScan(page, 'erin')
  const unlisted = people(page).filter({ has: page.locator('.sponsor--reserved') }).first()
  await expect(unlisted).toBeVisible({ timeout: SCAN_TIMEOUT })
  await expect(projectsHeading(page)).toHaveCount(0)
  const actions = (await unlisted.locator('.actions').boundingBox())!
  const hang = (await unlisted.getByRole('button', { name: /^Hang an ornament/ }).boundingBox())!
  const kept = (await unlisted.locator('.sponsor').boundingBox())!
  expect(hang.x).toBe(actions.x)
  expect(kept.x).toBeGreaterThan(hang.x + hang.width)

  await page.mouse.move(5, 5)
  await expect(projectsHeading(page)).toBeVisible({ timeout: SCAN_TIMEOUT })
  await expect(page.locator('.sponsor--reserved')).toHaveCount(0)
  const sponsored = people(page).filter({ has: page.getByRole('button', { name: /^Give a present to / }) })
  expect(await sponsored.count()).toBeGreaterThan(0)
  for (const row of await sponsored.all()) await expect(row.locator('.actions > *').first()).toHaveClass(/sponsor/)
})

test('an open ornament form is not moved or closed by arrivals or by the end of the scan', async ({ page }) => {
  const first = await startScan(page, 'bob')
  const login = (await first.locator('p a').first().textContent())!
  await first.getByRole('button', { name: `Hang an ornament for ${login}` }).click()
  const form = first.locator('form')
  await expect(form).toBeVisible()
  const box = await pageBox(form)
  const rowsBefore = await people(page).count()
  await page.getByRole('heading', { level: 1 }).click()
  await page.mouse.move(5, 5)

  await streamEnded
  await expect.poll(() => people(page).count()).toBeGreaterThan(rowsBefore)
  await page.waitForTimeout(2000)
  await expect(form).toBeVisible()
  expect(await pageBox(form)).toEqual(box)
  await expect(projectsHeading(page)).toHaveCount(0)

  await first.getByRole('button', { name: `Hang an ornament for ${login}` }).click()
  await page.mouse.move(5, 5)
  await page.waitForTimeout(1000)
  await expect(projectsHeading(page)).toHaveCount(0)
  await page.getByRole('heading', { level: 1 }).click()
  await page.mouse.move(5, 5)
  await expect(projectsHeading(page)).toBeVisible()
})

test('confirms an ornament hung mid-scan in its row without changing the row\'s size', async ({ page }) => {
  const first = await startScan(page, 'dave')
  const login = (await first.locator('p a').first().textContent())!
  const before = await pageBox(first)
  await first.getByRole('button', { name: `Hang an ornament for ${login}` }).click()
  await first.getByLabel('Merry Christmas, and thank you.').check()
  await first.getByLabel('Hang it anonymously').check()
  await first.getByRole('button', { name: 'Hang the ornament' }).click()
  await expect(first.getByText(`Anonymous ornament hung for ${login}.`)).toBeFocused()
  await expect(projectsHeading(page)).toHaveCount(0)
  expect(await pageBox(first)).toEqual(before)
  await expect(page.getByRole('main').locator('p.visually-hidden[aria-live="polite"]')).toHaveText(`Your anonymous ornament for ${login} will appear on the tree within a few hours.`)
})

test('waits to settle while the pointer is over the list or the page was scrolled in the last second', async ({ page }) => {
  const first = await startScan(page, 'bob')
  await first.hover()
  await streamEnded
  await page.waitForTimeout(3000)
  await expect(projectsHeading(page)).toHaveCount(0)

  await page.mouse.wheel(0, 40)
  await page.waitForTimeout(100)
  await page.mouse.move(5, 5)
  await page.waitForTimeout(400)
  await expect(projectsHeading(page)).toHaveCount(0)
  await expect(projectsHeading(page)).toBeVisible({ timeout: 3000 })
})

test('waits to settle while a touch is in progress', async ({ page }) => {
  await startScan(page, 'bob')
  await page.mouse.move(5, 5)
  const point = (await page.getByRole('heading', { level: 1 }).boundingBox())!
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: point.x + 5, y: point.y + 5 }] })
  await streamEnded
  await page.waitForTimeout(2000)
  await expect(projectsHeading(page)).toHaveCount(0)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(projectsHeading(page)).toBeVisible({ timeout: 3000 })
})

test('says a scan was replaced at once, in the progress area, without moving an open form', async ({ page, context }) => {
  const first = await startScan(page, 'dave')
  const login = (await first.locator('p a').first().textContent())!
  await first.getByRole('button', { name: `Hang an ornament for ${login}` }).click()
  const form = first.locator('form')
  const box = await pageBox(form)

  const other = await context.newPage()
  await other.goto('/robots.txt')
  await other.evaluate(() => {
    void fetch('/api/discover', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ packages: [{ name: 'four-lib', direct: true }] }) }).then(r => r.text())
  })
  await expect(page.getByRole('alert')).toHaveText('A newer scan from your account took over, so this one stopped.', { timeout: SCAN_TIMEOUT })
  expect(await pageBox(form)).toEqual(box)
  await expect(projectsHeading(page)).toHaveCount(0)
  await other.close()
})

/** The most rows moving into the ranking at once, in the frames after the list settles. */
async function rowsMovingAtSettle(page: Page) {
  return await page.evaluate(async () => {
    const moving = () => document.getAnimations().filter(a => (a as CSSTransition).transitionProperty === 'transform').length
    let most = 0
    let settledAt = 0
    await new Promise<void>((resolve) => {
      const tick = (time: number) => {
        if (!settledAt && /^Scan finished/.test(document.querySelector('main [role="status"]')?.textContent?.trim() ?? '')) settledAt = time
        if (settledAt) most = Math.max(most, moving())
        if (settledAt && time - settledAt > 400) resolve()
        else requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    return most
  })
}

test('animates a short list into the ranking when it settles', async ({ page }) => {
  await startScan(page, 'bob')
  await page.getByRole('button', { name: 'Scan something else' }).focus()
  await page.mouse.move(1270, 5)
  expect(await rowsMovingAtSettle(page)).toBeGreaterThan(0)
})

test('moves a long list into the ranking at once when it settles', async ({ page }) => {
  const first = await startScan(page, 'erin')
  await first.hover()
  const more = page.getByRole('button', { name: /^Show \d+ more people$/ })
  while (await people(page).count() <= 100) {
    const before = await people(page).count()
    await more.waitFor({ timeout: SCAN_TIMEOUT })
    await more.evaluate(button => (button as HTMLButtonElement).click())
    await expect.poll(() => people(page).count(), { timeout: SCAN_TIMEOUT }).toBeGreaterThan(before)
  }
  await expect(projectsHeading(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Scan something else' }).focus()
  await page.mouse.move(1270, 5)
  expect(await rowsMovingAtSettle(page)).toBe(0)
  await expect(projectsHeading(page)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Scan something else' })).toBeFocused()
})

test('moves nothing with animation under reduced motion when it settles', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await startScan(page, 'bob')
  await page.mouse.move(5, 5)
  await expect(projectsHeading(page)).toBeVisible({ timeout: SCAN_TIMEOUT })
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
})

test('shows a quiet skeleton where a sponsor link may still appear, still under reduced motion', async ({ page }) => {
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    await page.emulateMedia({ reducedMotion })
    const first = await startScan(page, reducedMotion === 'reduce' ? 'alice' : 'erin', { avatarDelay: 0 })
    const pending = page.locator('.sponsor--pending').first()
    await expect(pending).toBeVisible()
    const skeleton = await pending.evaluate(el => ({ animation: getComputedStyle(el, '::before').animationName, content: getComputedStyle(el, '::before').content }))
    expect(skeleton).toEqual({ animation: reducedMotion === 'reduce' ? 'none' : expect.stringMatching(/sponsor-pending/), content: '""' })
    await expect(first).toBeVisible()
    await streamEnded
  }
})
