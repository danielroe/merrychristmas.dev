import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { isCommandLineClient } from '../server/utils/terminal'
import { buildApp, configuredRouteRules } from './helpers'

const APP_SECRET = 'visible-app-secret-value-0123456789abcdef'
const GIFT_SECRET = 'a-gift-id-secret-that-is-long-enough-0123'
const OAUTH = {
  NUXT_OAUTH_GITHUB_CLIENT_ID: 'visible-client-id',
  NUXT_OAUTH_GITHUB_CLIENT_SECRET: 'visible-oauth-client-secret-value',
}

interface HeaderTest {
  type: string
  key: string
  value?: string
}

interface Route {
  src?: string
  handle?: string
  has?: HeaderTest[]
  missing?: HeaderTest[]
  dest?: string
}

test.describe.configure({ mode: 'serial' })

let dir: string

test.beforeAll(async () => {
  test.setTimeout(300_000)
  dir = mkdtempSync(join(tmpdir(), 'merrychristmas-prerender-'))
  await buildApp(dir, {
    NITRO_PRESET: 'vercel',
    NUXT_APP_SECRET: APP_SECRET,
    NUXT_GIFT_ID_SECRET: GIFT_SECRET,
    ...OAUTH,
  }, {
    // The build has no Postgres, so the home page is prerendered with the in-process database.
    routeRules: { '/': { prerender: true } },
  })
})

test.afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

function readFrom(root: string, path: string) {
  return readFileSync(join(root, 'output', path), 'utf8')
}

function routesIn(root: string): Route[] {
  return (JSON.parse(readFrom(root, 'config.json')) as { routes: Route[] }).routes
}

/** The home page's terminal rule. */
function terminalRule(all: Route[]): Route {
  const rule = all.find(route => route.src === '^/$' && route.has?.some(item => item.key === 'user-agent'))
  expect(rule, 'the home page has a terminal rule').toBeTruthy()
  return rule!
}

function rulePosition(root: string) {
  const all = routesIn(root)
  const rule = terminalRule(all)
  const filesystem = all.findIndex(route => route.handle === 'filesystem')
  expect(filesystem, 'the filesystem route is in the routes').toBeGreaterThanOrEqual(0)
  expect(all.indexOf(rule), 'the terminal rule is ahead of the filesystem').toBeLessThan(filesystem)
  return rule
}

function matches(rule: Route, headers: Headers, full: boolean) {
  const expression = (value: string) => {
    const source = value.replace(/^\(\?i\)/, '')
    return new RegExp(full ? `^(?:${source})$` : source, 'i')
  }
  for (const item of rule.has ?? []) {
    const value = headers.get(item.key)
    if (value === null) return false
    if (item.value && !expression(item.value).test(value)) return false
  }
  for (const item of rule.missing ?? []) {
    const value = headers.get(item.key)
    if (value === null) continue
    if (!item.value || expression(item.value).test(value)) return false
  }
  return true
}

const BROWSER_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'

/** The clients the rule and the request middleware have to agree on. */
const CLIENTS: [string, Record<string, string>][] = [
  ['curl', { 'user-agent': 'curl/8.5.0', 'accept': '*/*' }],
  ['curl with an upper-case agent', { 'user-agent': 'CURL/8.5.0', 'accept': '*/*' }],
  ['wget', { 'user-agent': 'Wget/1.21.4', 'accept': '*/*' }],
  ['wget2', { 'user-agent': 'wget2/2.1.0', 'accept': '*/*' }],
  ['HTTPie', { 'user-agent': 'HTTPie/3.2.2', 'accept': 'application/json, */*;q=0.5' }],
  ['xh', { 'user-agent': 'xh/0.22.0', 'accept': '*/*' }],
  ['curl without an accept header', { 'user-agent': 'curl/8.5.0' }],
  ['curl asking for HTML', { 'user-agent': 'curl/8.5.0', 'accept': 'text/html' }],
  ['curl asking for HTML among others', { 'user-agent': 'curl/8.5.0', 'accept': 'application/json, text/html' }],
  ['curl asking for text/htmlx', { 'user-agent': 'curl/8.5.0', 'accept': 'text/htmlx' }],
  ['curl asking for XHTML', { 'user-agent': 'curl/8.5.0', 'accept': 'application/xhtml+xml' }],
  ['curl from a browser context', { 'user-agent': 'curl/8.5.0', 'accept': '*/*', 'sec-fetch-mode': 'navigate' }],
  ['curl from a page fetch', { 'user-agent': 'curl/8.5.0', 'accept': '*/*', 'sec-fetch-dest': 'empty' }],
  ['curl with no version', { 'user-agent': 'curl/', 'accept': '*/*' }],
  ['a user agent that only mentions curl', { 'user-agent': 'Mozilla/5.0 curl/8.5.0', 'accept': '*/*' }],
  ['Chrome', { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'accept': BROWSER_ACCEPT, 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' }],
  ['Firefox', { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:145.0) Gecko/20100101 Firefox/145.0', 'accept': BROWSER_ACCEPT }],
  ['Googlebot', { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'accept': BROWSER_ACCEPT }],
  ['the Bluesky preview fetcher', { 'user-agent': 'Mozilla/5.0 (compatible; Bluesky Cardyb/1.1; +mailto:support@bsky.app)', 'accept': '*/*' }],
  ['the X preview fetcher', { 'user-agent': 'Twitterbot/1.0', 'accept': '*/*' }],
  ['the Slack preview fetcher', { 'user-agent': 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)', 'accept': '*/*' }],
  ['the Discord preview fetcher', { 'user-agent': 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)', 'accept': '*/*' }],
  ['the Facebook preview fetcher', { 'user-agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)', 'accept': '*/*' }],
  ['no user agent', { accept: '*/*' }],
]

test('prerenders the home page without an account, with the session secret in the build environment', () => {
  expectStaticHome(dir)
})

function expectStaticHome(root: string) {
  const html = readFrom(root, 'static/index.html')
  const payload = readFrom(root, 'static/_payload.json')
  for (const [file, content] of [['static/index.html', html], ['static/_payload.json', payload]] as const) {
    expect(content, file).not.toContain('alice')
    expect(content, file).not.toContain('avatars.githubusercontent.com')
  }
  expect(html, 'the account menu is hidden and empty').toMatch(/id="account-controls"[^>]*style="display:none;"/)
  expect(html).toMatch(/<span class="account-menu__login"[^>]*><\/span>/)
  expect(html).not.toMatch(/"login":"/)
  expect(html).toContain('prerenderedAt')
  expect(html).toContain('<h1')
}

test('sends exactly the command-line clients to the server function', () => {
  expectRuleAgrees(dir)
})

function expectRuleAgrees(root: string) {
  const rule = rulePosition(root)
  for (const [name, headers] of CLIENTS) {
    const expected = isCommandLineClient(new Headers(headers))
    expect(matches(rule, new Headers(headers), false), `${name}, searched`).toBe(expected)
    expect(matches(rule, new Headers(headers), true), `${name}, full match`).toBe(expected)
  }
}

test('names a function that the deployment has', () => {
  expectRuleFunction(dir)
})

function expectRuleFunction(root: string) {
  const dest = rulePosition(root).dest
  expect(dest, 'the rule has a destination').toBeTruthy()
  const name = dest!.replace(/^\//, '')
  expect(existsSync(join(root, 'output', 'functions', `${name}.func`)), `${dest} is a function`).toBe(true)
}

test('prerenders the home page only with VERCEL', async () => {
  const env = { ...process.env }
  delete env.VERCEL
  delete env.NITRO_PRESET
  expect((await configuredRouteRules(dir, env))?.['/']).toEqual({ prerender: false })
  expect((await configuredRouteRules(dir, { ...env, VERCEL: '1' }))?.['/']).toEqual({ prerender: true })
})

test('fails the Vercel build when the prerender cannot read the tree stats', async () => {
  test.setTimeout(300_000)
  const out = mkdtempSync(join(tmpdir(), 'merrychristmas-prerender-nodb-'))
  try {
    const failure = await buildApp(out, {
      VERCEL: '1',
      NITRO_PRESET: 'vercel',
      DATABASE_URL: '',
      NUXT_APP_SECRET: APP_SECRET,
      NUXT_GIFT_ID_SECRET: GIFT_SECRET,
      ...OAUTH,
    }).then(() => null, (error: { code?: number, stderr?: string }) => error)
    expect(failure, 'the build fails').not.toBeNull()
    expect(failure!.code, failure!.stderr).not.toBe(0)
    expect(failure!.stderr).toContain('NUXT_B1024')
    expect(failure!.stderr).toContain('/tree/stats')
  }
  finally {
    rmSync(out, { recursive: true, force: true })
  }
})

test('builds the same artefact when VERCEL enables the prerender', async () => {
  test.setTimeout(300_000)
  const out = mkdtempSync(join(tmpdir(), 'merrychristmas-prerender-vercel-'))
  try {
    await buildApp(out, {
      VERCEL: '1',
      NITRO_PRESET: 'vercel',
      NUXT_FIXTURES: '1',
      NUXT_PUBLIC_GIFTS_API_BASE: '/_fixtures/api/small',
      NUXT_APP_SECRET: APP_SECRET,
      NUXT_GIFT_ID_SECRET: GIFT_SECRET,
      ...OAUTH,
    })
    expectStaticHome(out)
    expectRuleAgrees(out)
    expectRuleFunction(out)
    const html = readFrom(out, 'static/index.html')
    expect(html, 'the share image keeps its signed URL').toContain('/_og/d/')
    expect(html).not.toContain('/_og/s/')
  }
  finally {
    rmSync(out, { recursive: true, force: true })
  }
})
