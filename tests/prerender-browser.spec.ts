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

const TAMPERED_STATS: [string, Record<string, unknown>][] = [
  ['a prototype icon', { ...CACHED_STATS, rows: CACHED_STATS.rows.map((row, index) => index === 3 ? { ...row, icon: 'constructor' } : row) }],
  ['a duplicate icon', { ...CACHED_STATS, rows: CACHED_STATS.rows.map((row, index) => index === 3 ? { ...row, icon: 'ornament' } : row) }],
  ['a qualifier on an unqualified row', { ...CACHED_STATS, rows: CACHED_STATS.rows.map((row, index) => index === 2 ? { ...row, qualifier: 'this Christmas', label: 'thank-yous this Christmas' } : row) }],
  ['an enormous count', { ...CACHED_STATS, stats: { ...CACHED_STATS.stats, presents: Number.MAX_SAFE_INTEGER } }],
  ['an enormous label', { ...CACHED_STATS, rows: CACHED_STATS.rows.map((row, index) => index === 0 ? { ...row, label: 'a'.repeat(400_000) } : row) }],
]

const CACHED_ACCOUNT = { id: 1001, login: 'alice', avatarUrl: 'https://avatars.githubusercontent.com/u/1001?v=4' }

const TAMPERED_ACCOUNTS = [
  { id: 1001, login: '<img src=x onerror=alert(1)>', avatarUrl: 'https://avatars.githubusercontent.com/u/1001?v=4' },
  { id: 1001, login: 'a'.repeat(40), avatarUrl: 'https://avatars.githubusercontent.com/u/1001?v=4' },
  { id: 1001, login: 'alice', avatarUrl: 'https://evil.example/u/1001.png' },
]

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

async function contextFor(browser: Browser, options: { signedIn?: boolean, cached?: boolean | Record<string, unknown>, account?: Record<string, unknown> | null }) {
  const storageState = options.signedIn
    ? { cookies: signedIn.cookies, origins: options.cached || options.account !== undefined ? signedIn.origins : [] }
    : { cookies: [], origins: [] }
  const context = await browser.newContext({ storageState, baseURL: base })
  await context.addInitScript(shiftRecorder())
  await context.addInitScript(({ cached, account, removeAccount }) => {
    if (cached) localStorage.setItem('mc:stats', JSON.stringify(cached))
    else localStorage.removeItem('mc:stats')
    if (removeAccount) localStorage.removeItem('mc:account')
    else if (account) localStorage.setItem('mc:account', JSON.stringify(account))
  }, {
    cached: options.cached === true ? CACHED_STATS : options.cached || null,
    account: options.account ?? null,
    removeAccount: options.account === null,
  })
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

function hydrationWarnings(page: Page) {
  const warnings: string[] = []
  page.on('console', (message) => {
    if (/hydration/i.test(message.text())) warnings.push(message.text())
  })
  return warnings
}

test('shows the last visit\'s counts and account before hydration, and the same after it', async ({ browser }) => {
  const context = await contextFor(browser, { signedIn: true, cached: true, account: CACHED_ACCOUNT })
  const page = await context.newPage()
  const warnings = hydrationWarnings(page)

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
  await expect(account(page).locator('summary')).toHaveText(/alice/)
  await expect(account(page).locator('.account-menu__who strong')).toHaveText('alice')
  await expect(account(page).locator('img')).toHaveAttribute('src', 'https://avatars.githubusercontent.com/u/1001?v=4&s=48')
  await expect(account(page).locator('img')).toHaveAttribute('srcset', 'https://avatars.githubusercontent.com/u/1001?v=4&s=48 2x, https://avatars.githubusercontent.com/u/1001?v=4&s=72 3x')
  await expect(account(page)).toBeVisible()
  expect(await page.evaluate(() => typeof window.useNuxtApp)).toBe('undefined')

  release()
  await page.waitForFunction(() => window.useNuxtApp?.()?.isHydrating === false, undefined, { timeout: 60_000 })
  await expect(before).toHaveText('4,321')
  await expect(page.locator('.tree-stats__row--light .tree-stats__value')).toHaveText('1,234')
  expect(warnings).toEqual([])

  await expect(account(page)).toBeVisible()
  await expect(account(page).locator('summary')).toHaveText(/alice/)
  await expect(account(page).locator('img')).toHaveAttribute('src', 'https://avatars.githubusercontent.com/u/1001?v=4&s=48')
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
  const context = await contextFor(browser, { signedIn: true, cached: true, account: CACHED_ACCOUNT })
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
  await expect(account(page)).toBeHidden()
  expect(await page.evaluate(() => localStorage.getItem('mc:account'))).toBeNull()
  await context.close()
})

test('removes the remembered account when the session loads signed out', async ({ browser }) => {
  const context = await contextFor(browser, { signedIn: true, cached: true, account: CACHED_ACCOUNT })
  await context.clearCookies()
  const page = await context.newPage()
  await loaded(page)
  expect(await page.evaluate(() => localStorage.getItem('mc:account'))).toBeNull()
  await expect(account(page)).toBeHidden()
  await context.close()
})

test('forgets the account when the visitor signs out', async ({ browser }) => {
  const context = await contextFor(browser, { signedIn: true, cached: true })
  const page = await context.newPage()
  await loaded(page)
  let releaseSession!: () => void
  const sessionHeld = new Promise<void>((resolve) => {
    releaseSession = resolve
  })
  await page.route('**/api/_auth/session*', async (route) => {
    await sessionHeld
    await route.continue()
  })
  await account(page).locator('summary').click()
  await account(page).getByRole('button', { name: 'Sign out' }).click()
  await page.waitForURL(/\/$/)
  expect(await page.evaluate(() => localStorage.getItem('mc:account')), 'cleared on submit, before the session loads').toBeNull()
  releaseSession()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('mc:account'))).toBeNull()
  await expect(account(page)).toBeHidden()
  await context.close()
})

test('hydrates without a warning on a first visit, a returning visit or a stale account', async ({ browser }) => {
  const scenarios: { name: string, options: { signedIn?: boolean, cached?: boolean, account?: Record<string, unknown> | null }, clearCookies?: boolean }[] = [
    { name: 'first visit, signed out', options: { signedIn: false, cached: false, account: null } },
    { name: 'first visit, signed in', options: { signedIn: true, cached: false, account: null } },
    { name: 'returning, signed in', options: { signedIn: true, cached: true, account: CACHED_ACCOUNT } },
    { name: 'returning, signed out', options: { signedIn: false, cached: false, account: CACHED_ACCOUNT } },
    { name: 'a stale account with an expired session', options: { signedIn: true, cached: true, account: CACHED_ACCOUNT }, clearCookies: true },
  ]
  for (const scenario of scenarios) {
    const context = await contextFor(browser, scenario.options)
    if (scenario.clearCookies) await context.clearCookies()
    const page = await context.newPage()
    const warnings = hydrationWarnings(page)
    await loaded(page)
    expect(warnings, scenario.name).toEqual([])
    if (scenario.options.signedIn && !scenario.clearCookies) await expect(account(page).locator('summary'), scenario.name).toHaveText(/alice/)
    else await expect(account(page), scenario.name).toBeHidden()
    await context.close()
  }
})

test('ignores and removes a tampered account before hydration', async ({ browser }) => {
  for (const tampered of TAMPERED_ACCOUNTS) {
    const context = await contextFor(browser, { signedIn: false, account: tampered })
    const page = await context.newPage()
    const errors: string[] = []
    const requests: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', request => requests.push(request.url()))
    let release!: () => void
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route('**/_nuxt/*.js', async (route) => {
      await held
      await route.continue()
    })
    await page.route(/\/api\/tree$/, async (route) => {
      await held
      await route.continue()
    })
    await page.goto(base + '/', { waitUntil: 'commit' })
    const label = JSON.stringify(tampered)
    await expect.poll(() => page.evaluate(() => localStorage.getItem('mc:account')), { timeout: 30_000, message: `${label} is removed` }).toBeNull()
    await expect(account(page), `${label} shows no menu`).toBeHidden()
    expect(await page.locator('.account-menu__login').textContent(), label).toBe('')
    release()
    await page.waitForFunction(() => window.useNuxtApp?.()?.isHydrating === false, undefined, { timeout: 60_000 })
    expect(errors, label).toEqual([])
    expect(requests.some(url => url.includes('evil.example')), label).toBe(false)
    await expect(account(page), label).toBeHidden()
    await context.close()
  }
})

test('ignores and removes stored stats that are not the four rows', async ({ browser }) => {
  for (const [name, tampered] of TAMPERED_STATS) {
    const context = await contextFor(browser, { signedIn: false, cached: tampered })
    const page = await context.newPage()
    const errors: string[] = []
    const warnings = hydrationWarnings(page)
    page.on('pageerror', error => errors.push(error.message))
    let release!: () => void
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route('**/_nuxt/*.js', async (route) => {
      await held
      await route.continue()
    })
    await page.goto(base + '/', { waitUntil: 'commit' })
    const value = page.locator('.tree-stats__row--present .tree-stats__value')
    await expect.poll(() => value.textContent().catch(() => null), { timeout: 15_000, message: name }).toBe('0')
    await expect.poll(() => page.evaluate(() => localStorage.getItem('mc:stats')), { timeout: 15_000, message: name }).toBeNull()
    release()
    await page.waitForFunction(() => window.useNuxtApp?.()?.isHydrating === false, undefined, { timeout: 60_000 })
    expect(errors, name).toEqual([])
    expect(warnings, name).toEqual([])
    await context.close()
  }
})

test('shows no account in the page with JavaScript off', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL: base })
  const page = await context.newPage()
  await page.goto(base + '/')
  const html = await page.content()
  expect(html).not.toContain('alice')
  expect(html).not.toContain('avatars.githubusercontent.com')
  await expect(account(page)).toBeHidden()
  await context.close()
})

for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
  test(`does not move the page for a returning visitor, a first visit or a signed-out visitor at ${viewport.width} by ${viewport.height}`, async ({ browser }) => {
    for (const scenario of ['returning signed in', 'first visit signed in', 'signed out'] as const) {
      const signedInVisit = scenario !== 'signed out'
      const context = await contextFor(browser, { signedIn: signedInVisit, cached: scenario === 'returning signed in', account: scenario === 'returning signed in' ? CACHED_ACCOUNT : null })
      await context.setDefaultTimeout(60_000)
      const page = await context.newPage()
      await page.setViewportSize(viewport)
      await loaded(page)
      const label = `${scenario} at ${viewport.width}`
      expect(await layoutShift(page), label).toBeLessThan(0.001)
      if (signedInVisit) await expect(account(page).locator('summary'), label).toHaveText(/alice/)
      else await expect(account(page), label).toBeHidden()
      expect((await page.locator('.tree-stats-plate').boundingBox())!.y, `${label}: the stats panel in place`).toBeGreaterThan(0)
      await context.close()
    }
  })
}
