import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { buildApp, configuredRouteRules } from './helpers'

const APP_SECRET = 'visible-app-secret-value-0123456789abcdef'
const GIFT_SECRET = 'a-gift-id-secret-that-is-long-enough-0123'

test.describe.configure({ mode: 'serial' })

let dir: string

test.beforeAll(async () => {
  test.setTimeout(300_000)
  dir = mkdtempSync(join(tmpdir(), 'merrychristmas-prerender-'))
  await buildApp(dir, {
    NITRO_PRESET: 'vercel',
    NUXT_APP_SECRET: APP_SECRET,
    NUXT_GIFT_ID_SECRET: GIFT_SECRET,
    NUXT_OAUTH_GITHUB_CLIENT_ID: 'visible-client-id',
    NUXT_OAUTH_GITHUB_CLIENT_SECRET: 'visible-oauth-client-secret-value',
  }, {
    // The build has no Postgres, so the home page is prerendered with the in-process database.
    routeRules: { '/': { prerender: true } },
  })
})

test.afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

function read(path: string) {
  return readFileSync(join(dir, 'output', 'static', path), 'utf8')
}

test('prerenders the home page without an account, with the session secret in the build environment', () => {
  for (const file of ['index.html', '_payload.json']) {
    const content = read(file)
    expect(content, file).not.toContain('alice')
    expect(content, file).not.toContain('avatarUrl')
    expect(content, file).toContain('prerenderedAt')
  }
  expect(read('index.html')).toContain('<h1')
})

test('puts the command-line route first, with the same tests as the request middleware', () => {
  const config = JSON.parse(read('../config.json')) as { routes: unknown[] }
  expect(config.routes[0]).toEqual({
    src: '^/$',
    has: [{ type: 'header', key: 'user-agent', value: '(?i)^(?:curl|wget2?|httpie|xh)/\\S' }],
    missing: [
      { type: 'header', key: 'accept', value: '(?i)text/html|application/xhtml\\+xml' },
      { type: 'header', key: 'sec-fetch-mode' },
      { type: 'header', key: 'sec-fetch-dest' },
    ],
    dest: '/index',
  })
})

test('prerenders the home page only with VERCEL', async () => {
  const env = { ...process.env }
  delete env.VERCEL
  delete env.NITRO_PRESET
  expect((await configuredRouteRules(dir, env))?.['/']).toEqual({ prerender: false })
  expect((await configuredRouteRules(dir, { ...env, VERCEL: '1' }))?.['/']).toEqual({ prerender: true })
})
