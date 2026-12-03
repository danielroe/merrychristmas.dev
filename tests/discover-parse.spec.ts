import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page } from '@playwright/test'
import { fakeGitHubServer, holdScans, signIn, waitForHydration } from './support/fake-github'

const server = fakeGitHubServer('discover-parse')
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

const FIRST_LOAD_TIMEOUT = 30_000
/** A 5 MB lockfile is read in well under a second, so this leaves room for a busy machine. */
const PARSE_TIMEOUT = 10_000
/** Text in the file that is not a package name, so it must never leave the browser. */
const MARKER = 'only-in-the-lockfile-7f3a9c'

/** A `pnpm-lock.yaml` of about 5 MB: 200 direct dependencies and enough packages to fill it. */
function largeLockfile() {
  const lines = ['lockfileVersion: \'9.0\'', '', 'importers:', '', '  .:', '    dependencies:']
  for (let i = 0; i < 200; i++) {
    lines.push(`      direct-${i}:`, `        specifier: ^1.0.0`, `        version: 1.0.0`)
  }
  lines.push('', 'packages:', '')
  let length = lines.join('\n').length
  let i = 0
  while (length < 5 * 1024 * 1024) {
    const name = i < 200 ? `direct-${i}` : `transitive-${i}`
    const entry = [`  ${name}@1.0.0:`, `    resolution: {integrity: sha512-${MARKER}${String(i).padStart(60, '0')}}`, `    engines: {node: '>=18'}`, '']
    lines.push(...entry)
    length += entry.join('\n').length + 1
    i++
  }
  const text = lines.join('\n')
  const dir = join(tmpdir(), 'merrychristmas-tests')
  mkdirSync(dir, { recursive: true })
  const path = join(dir, `pnpm-lock-${process.pid}.yaml`)
  writeFileSync(path, text)
  return { path, packages: i, bytes: Buffer.byteLength(text) }
}

const lockfile = largeLockfile()

async function recordLongTasks(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __longTasks: number[] }
    w.__longTasks = []
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        w.__longTasks.push(Math.round(entry.duration))
      }
    }).observe({ type: 'longtask' })
  })
}

async function longTasks(page: Page) {
  return await page.evaluate(() => (window as unknown as { __longTasks: number[] }).__longTasks)
}

async function readLargeLockfile(page: Page) {
  await page.goto('/discover')
  await waitForHydration(page)
  await page.getByLabel('Or choose files').setInputFiles({ name: 'pnpm-lock.yaml', mimeType: 'text/yaml', buffer: readFileSync(lockfile.path) })
  await page.waitForTimeout(500)
  const release = await holdScans(page)
  await recordLongTasks(page)
  const started = Date.now()
  const scan = page.waitForRequest('**/api/discover', { timeout: PARSE_TIMEOUT })
  await page.getByRole('button', { name: 'Scan the file' }).click()
  await expect(page.getByRole('region', { name: 'The people behind it' }).getByRole('status').first()).toHaveText(`Scanning 500 of the ${lockfile.packages} packages in pnpm-lock.yaml, direct dependencies first. This can take a minute or two.`, { timeout: PARSE_TIMEOUT })
  release()
  return { elapsed: Date.now() - started, scan }
}

test('parses a 5 MB pnpm-lock.yaml without a long task on the main thread, and sends none of it', async ({ page }) => {
  expect(lockfile.bytes).toBeGreaterThan(5 * 1000 * 1000)
  const bodies: string[] = []
  page.on('request', (request) => {
    bodies.push(request.postData() ?? '')
  })
  await signIn(page, 'dave')
  const { elapsed, scan } = await readLargeLockfile(page)
  await page.waitForTimeout(200)
  const tasks = await longTasks(page)
  test.info().annotations.push({ type: 'parse', description: JSON.stringify({ bytes: lockfile.bytes, packages: lockfile.packages, elapsed, longTasks: tasks }) })
  expect(Math.max(0, ...tasks), `long tasks: ${tasks.join(', ')}`).toBeLessThan(250)

  await expect(page.getByText('A scan covers up to 500 packages, so only the first 500 are scanned, direct dependencies first.')).toBeVisible()
  const body = (await scan).postDataJSON() as { packages: { ecosystem: string, name: string, direct: boolean }[] }
  expect(body.packages).toHaveLength(500)
  expect(body.packages.every(p => Object.keys(p).sort().join() === 'direct,ecosystem,name' && p.ecosystem === 'npm')).toBe(true)
  expect(bodies.some(text => text.includes(MARKER) || text.includes('resolution') || text.includes('lockfileVersion'))).toBe(false)
})

test('parses on the main thread when a worker cannot start', async ({ page, goto }) => {
  await page.addInitScript(() => {
    window.Worker = function () {
      throw new Error('Workers are not allowed here.')
    } as unknown as typeof Worker
  })
  await signIn(page, 'dave')
  await goto('/discover', { waitUntil: 'hydration' })
  const world = JSON.parse(readFileSync(server.nuxt.env.FAKE_GITHUB_WORLD, 'utf8'))
  await page.getByLabel('Paste the file').fill(world.repos.find((r: { name: string }) => r.name === 'app').files['pnpm-lock.yaml'])
  const release = await holdScans(page)
  await page.getByRole('button', { name: 'Scan the file' }).click()
  await expect(page.getByRole('region', { name: 'The people behind it' }).getByRole('status').first()).toHaveText('Scanning 3 packages from the pasted text. This can take a minute or two.', { timeout: FIRST_LOAD_TIMEOUT })
  release()
  await expect(page.getByRole('region', { name: 'The people behind it' }).getByRole('status').first()).toHaveText('Scan finished: 5 people and 3 projects.', { timeout: FIRST_LOAD_TIMEOUT })
})

const CARGO_LOCK = [
  'version = 4',
  '',
  '[[package]]',
  'name = "app"',
  'version = "0.1.0"',
  'dependencies = [',
  ' "one-core",',
  ']',
  '',
  '[[package]]',
  'name = "four-lib"',
  'version = "1.0.0"',
  'source = "registry+https://github.com/rust-lang/crates.io-index"',
  '',
  '[[package]]',
  'name = "one-core"',
  'version = "1.0.0"',
  'source = "registry+https://github.com/rust-lang/crates.io-index"',
  'dependencies = [',
  ' "four-lib",',
  ']',
  '',
].join('\n')

for (const where of ['in a worker', 'on the main thread'] as const) {
  test(`scans a pasted Cargo.lock, reading it ${where}`, async ({ page, goto }) => {
    if (where === 'on the main thread') {
      await page.addInitScript(() => {
        window.Worker = function () {
          throw new Error('Workers are not allowed here.')
        } as unknown as typeof Worker
      })
    }
    await signIn(page, 'dave')
    await goto('/discover', { waitUntil: 'hydration' })
    await page.getByLabel('Or choose files').setInputFiles({ name: 'Cargo.lock', mimeType: 'text/plain', buffer: Buffer.from(CARGO_LOCK) })
    const scan = page.waitForRequest('**/api/discover', { timeout: FIRST_LOAD_TIMEOUT })
    await page.getByRole('button', { name: 'Scan the file' }).click()
    expect((await scan).postDataJSON()).toEqual({
      packages: [
        { ecosystem: 'cargo', name: 'one-core', direct: true },
        { ecosystem: 'cargo', name: 'four-lib', direct: false },
      ],
    })
    await expect(page.getByRole('region', { name: 'The people behind it' }).getByRole('status').first()).toHaveText(/^Scan finished: \d+ people and 2 projects\.$/, { timeout: FIRST_LOAD_TIMEOUT })
  })
}

test('names the file that is not a lockfile', async ({ page, goto }) => {
  await signIn(page, 'dave')
  await goto('/discover', { waitUntil: 'hydration' })
  await page.getByLabel('Or choose files').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') })
  await page.getByRole('button', { name: 'Scan the file' }).click()
  await expect(page.getByRole('alert')).toHaveText('notes.txt: This is not a supported file. These work: pnpm-lock.yaml, package-lock.json, yarn.lock, bun.lock, package.json, Cargo.lock, uv.lock, poetry.lock, pyproject.toml, requirements.txt, Gemfile.lock, go.mod, composer.lock, composer.json.')
})
