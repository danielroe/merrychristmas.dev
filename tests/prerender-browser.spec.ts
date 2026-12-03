import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Browser, BrowserContext, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { createWorld } from '../test/fixtures/github/world'
import { buildApp, rootDir } from './helpers'
import { api, signIn } from './support/fake-github'

const APP_SECRET = 'playwright-test-secret-that-is-long-enough'
const GIFT_SECRET = 'browser-test-gift-id-secret-long-enough'
const preload = join(rootDir, 'test/fixtures/github/preload.ts')

const CACHED_STATS = {
  stats: { presents: 4321, ornaments: 8765, newThisChristmas: 1234 },
  rows: [
    { icon: 'light', value: '1,234', label: 'new sponsorships this Christmas', shortLabel: 'new sponsorships', qualifier: 'this Christmas' },
    { icon: 'present', value: '4,321', label: 'sponsorships in all', shortLabel: 'sponsorships', qualifier: 'in all' },
    { icon: 'ornament', value: '8,765', label: 'thank-yous', shortLabel: 'thank-yous', qualifier: '' },
    { icon: 'tree', value: '99 m', label: 'tall', shortLabel: 'tall', qualifier: '' },
  ],
}

let dir: string
let base: string
let server: ReturnType<typeof spawn>
let signedIn: Awaited<ReturnType<BrowserContext['storageState']>>

test.describe.configure({ mode: 'serial' })
test.setTimeout(300_000)

test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000)
  dir = mkdtempSync(join(tmpdir(), 'merrychristmas-home-'))
  const world = join(dir, 'world.json')
  const log = join(dir, 'requests.ndjson')
  writeFileSync(world, JSON.stringify(createWorld()))
  writeFileSync(log, '')

  await buildApp(dir, {
    NITRO_PRESET: 'node-server',
    NUXT_APP_SECRET: APP_SECRET,
    NUXT_GIFT_ID_SECRET: GIFT_SECRET,
  }, {
    // The build has no Postgres, so the home page is prerendered with the in-process database.
    routeRules: { '/': { prerender: true } },
  })

  server = spawn(process.execPath, [join(dir, 'output/server/index.mjs')], {
    env: {
      PATH: process.env.PATH,
      HOST: '127.0.0.1',
      PORT: '0',
      NUXT_APP_SECRET: APP_SECRET,
      NUXT_GIFT_ID_SECRET: GIFT_SECRET,
      NUXT_OAUTH_GITHUB_CLIENT_ID: 'test-client-id',
      NUXT_OAUTH_GITHUB_CLIENT_SECRET: 'test-client-secret',
      NODE_OPTIONS: `--import ${preload}`,
      FAKE_GITHUB_WORLD: world,
      FAKE_GITHUB_LOG: log,
    },
  })
  let output = ''
  base = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`The server did not start: ${output}`)), 60_000)
    const read = (chunk: Buffer) => {
      output += chunk.toString()
      const found = /Listening on:?\s+(http:\/\/127\.0\.0\.1:\d+)/.exec(output)
      if (found) {
        clearTimeout(timer)
        resolve(found[1]!)
      }
    }
    server.stdout!.on('data', read)
    server.stderr!.on('data', read)
    server.on('exit', code => reject(new Error(`The server exited with ${code}: ${output}`)))
  })

  const context = await browser.newContext({ baseURL: base })
  const page = await context.newPage()
  await signIn(page, 'alice')
  const sponsorships = (await api(page, 'GET', '/api/account/sponsorships')).json as { id: string }[]
  expect((await api(page, 'POST', '/api/account/presents', { presents: sponsorships.slice(0, 1).map(present => ({ id: present.id, anonymous: false })) })).status).toBe(200)
  signedIn = await context.storageState()
  await context.close()
})

test.afterAll(() => {
  server?.kill()
  rmSync(dir, { recursive: true, force: true })
})

function account(page: Page) {
  return page.locator('#account-controls')
}

function shiftRecorder() {
  return () => {
    window.__TREE_PERF__ = { frames: [] }
    const shifts: number[] = []
    Object.assign(window, { __shifts__: shifts })
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number, hadRecentInput: boolean })[]) {
        if (!entry.hadRecentInput) shifts.push(entry.value)
      }
    }).observe({ type: 'layout-shift', buffered: true })
  }
}

async function contextFor(browser: Browser, options: { signedIn?: boolean, cached?: boolean }) {
  const storageState = options.signedIn
    ? { cookies: signedIn.cookies, origins: options.cached ? signedIn.origins : [] }
    : { cookies: [], origins: [] }
  const context = await browser.newContext({ storageState, baseURL: base })
  await context.addInitScript(shiftRecorder())
  await context.addInitScript(({ cached }) => {
    if (cached) localStorage.setItem('mc:stats', JSON.stringify(cached))
    else localStorage.removeItem('mc:stats')
  }, { cached: options.cached ? CACHED_STATS : null })
  return context
}

async function loaded(page: Page) {
  await page.goto(base + '/')
  await page.waitForFunction(() => !!window.__TREE_PERF__?.ready, undefined, { timeout: 60_000 })
  await page.waitForFunction(() => document.fonts.status === 'loaded')
  await page.waitForTimeout(700)
}

async function layoutShift(page: Page) {
  return await page.evaluate(() => (window as unknown as { __shifts__: number[] }).__shifts__.reduce((sum, value) => sum + value, 0))
}

test('shows the last visit\'s counts before hydration, and the same counts after it', async ({ browser }) => {
  const context = await contextFor(browser, { signedIn: true, cached: true })
  const page = await context.newPage()
  const warnings: string[] = []
  page.on('console', (message) => {
    if (/hydration/i.test(message.text())) warnings.push(message.text())
  })

  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/_nuxt/*.js', async (route) => {
    await held
    await route.continue()
  })
  let releaseTree!: () => void
  const treeHeld = new Promise<void>((resolve) => {
    releaseTree = resolve
  })
  await page.route(/\/api\/tree$/, async (route) => {
    await treeHeld
    await route.continue()
  })
  let releaseSession!: () => void
  const sessionHeld = new Promise<void>((resolve) => {
    releaseSession = resolve
  })
  await page.route('**/api/_auth/session*', async (route) => {
    await sessionHeld
    await route.continue()
  })

  await page.goto(base + '/', { waitUntil: 'commit' })
  const before = page.locator('.tree-stats__row--present .tree-stats__value')
  await expect.poll(() => before.textContent().catch(() => null), { timeout: 30_000 }).toBe('4,321')
  expect(await page.evaluate(() => typeof window.useNuxtApp)).toBe('undefined')

  release()
  await page.waitForFunction(() => window.useNuxtApp?.()?.isHydrating === false, undefined, { timeout: 60_000 })
  await expect(before).toHaveText('4,321')
  await expect(page.locator('.tree-stats__row--light .tree-stats__value')).toHaveText('1,234')
  expect(warnings).toEqual([])

  await expect(account(page).locator('summary')).toHaveText(/alice/)
  releaseSession()
  releaseTree()
  await context.close()
})

test('takes a change to the page after the pre-hydration pass as a mismatch', async ({ browser }) => {
  const context = await contextFor(browser, { signedIn: true, cached: true })
  const page = await context.newPage()
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/_nuxt/*.js', async (route) => {
    await held
    await route.continue()
  })
  let releaseTree!: () => void
  const treeHeld = new Promise<void>((resolve) => {
    releaseTree = resolve
  })
  await page.route(/\/api\/tree$/, async (route) => {
    await treeHeld
    await route.continue()
  })
  await page.goto(base + '/', { waitUntil: 'commit' })
  const value = page.locator('.tree-stats__row--present .tree-stats__value')
  await expect.poll(() => value.textContent().catch(() => null), { timeout: 30_000 }).toBe('4,321')
  await page.evaluate(() => {
    const target = document.querySelector('.tree-stats__row--present .tree-stats__value')
    if (target) target.textContent = '9,999'
  })
  release()
  await page.waitForFunction(() => window.useNuxtApp?.()?.isHydrating === false, undefined, { timeout: 60_000 })
  await expect(value).toHaveText('4,321')
  releaseTree()
  await context.close()
})

test('keeps no account in the page, and keeps the account in storage between visits', async ({ browser }) => {
  const context = await contextFor(browser, { signedIn: true, cached: true })
  const page = await context.newPage()
  await loaded(page)
  const stored = await page.evaluate(() => localStorage.getItem('mc:account'))
  expect(stored).toBeTruthy()
  expect(JSON.parse(stored!)).toEqual({ id: 1001, login: 'alice', avatarUrl: expect.stringContaining('avatars.githubusercontent.com') })
  const everything = await page.evaluate(() => JSON.stringify({ ...localStorage }))
  expect(everything).not.toMatch(/[0-9a-f]{20}/)
  expect(everything).not.toMatch(/githubToken|secure/i)

  const stats = JSON.parse((await page.evaluate(() => localStorage.getItem('mc:stats')))!) as { stats: { presents: number }, rows: { icon: string, value: string, shortLabel: string }[] }
  expect(stats.stats.presents).toBe(1)
  expect(stats.rows.find(row => row.icon === 'present')).toMatchObject({ value: '1', shortLabel: 'sponsorship' })

  await page.evaluate(() => {
    const app = (document.querySelector('#__nuxt') as unknown as { __vue_app__: { config: { globalProperties: { $nuxt: { payload: { state: Record<string, unknown> } } } } } }).__vue_app__
    app.config.globalProperties.$nuxt.payload.state['$snuxt-session'] = { user: { id: 1002, login: 'bob', avatarUrl: 'https://avatars.githubusercontent.com/u/1002?v=4' } }
  })
  await expect(account(page).locator('summary')).toHaveText(/bob/)
  expect(JSON.parse((await page.evaluate(() => localStorage.getItem('mc:account')))!)).toMatchObject({ id: 1002, login: 'bob' })

  await page.evaluate(() => {
    const app = (document.querySelector('#__nuxt') as unknown as { __vue_app__: { config: { globalProperties: { $nuxt: { payload: { state: Record<string, unknown> } } } } } }).__vue_app__
    app.config.globalProperties.$nuxt.payload.state['$snuxt-session'] = {}
  })
  await expect(account(page)).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('mc:account'))).toBeNull()
  await context.close()
})

test('removes the remembered account when the session loads signed out', async ({ browser }) => {
  const context = await contextFor(browser, { signedIn: true, cached: true })
  await context.clearCookies()
  const page = await context.newPage()
  await loaded(page)
  expect(await page.evaluate(() => localStorage.getItem('mc:account'))).toBeNull()
  await expect(account(page)).toHaveCount(0)
  await context.close()
})

test('forgets the account when the visitor signs out', async ({ browser }) => {
  const context = await contextFor(browser, { signedIn: true, cached: true })
  const page = await context.newPage()
  await loaded(page)
  await account(page).locator('summary').click()
  await account(page).getByRole('button', { name: 'Sign out' }).click()
  await page.waitForURL(/\/$/)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('mc:account'))).toBeNull()
  await expect(account(page)).toHaveCount(0)
  await context.close()
})

for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
  test(`does not move the page for a returning visitor, a first visit or a signed-out visitor at ${viewport.width} by ${viewport.height}`, async ({ browser }) => {
    for (const scenario of ['returning signed in', 'first visit signed in', 'signed out'] as const) {
      const signedInVisit = scenario !== 'signed out'
      const context = await contextFor(browser, { signedIn: signedInVisit, cached: scenario === 'returning signed in' })
      await context.setDefaultTimeout(60_000)
      const page = await context.newPage()
      await page.setViewportSize(viewport)
      await loaded(page)
      const label = `${scenario} at ${viewport.width}`
      expect(await layoutShift(page), label).toBeLessThan(0.01)
      if (signedInVisit) await expect(account(page).locator('summary'), label).toHaveText(/alice/)
      else await expect(account(page), label).toHaveCount(0)
      expect((await page.locator('.tree-stats-plate').boundingBox())!.y, `${label}: the stats panel in place`).toBeGreaterThan(0)
      await context.close()
    }
  })
}
