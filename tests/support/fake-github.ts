import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Page } from '@playwright/test'
import type { FakeRequest, FakeWorld } from '../../test/fixtures/github/fake-github'
import { createWorld } from '../../test/fixtures/github/world'
import { serverOptions } from './server'

export const GIFT_ID_SECRET = 'browser-test-gift-id-secret-long-enough'
const preload = fileURLToPath(new URL('../../test/fixtures/github/preload.ts', import.meta.url))

/**
 * Options for the `nuxt` fixture that run the server against the fake GitHub, with a world and
 * request log of its own for each test file and worker.
 */
export function fakeGitHubServer(name: string, env: Record<string, string> = {}) {
  const dir = join(tmpdir(), 'merrychristmas-tests', `${name}-${process.pid}`)
  mkdirSync(dir, { recursive: true })
  const worldPath = join(dir, 'world.json')
  const logPath = join(dir, 'requests.ndjson')
  const statePath = join(dir, 'oauth.json')
  writeFileSync(worldPath, JSON.stringify(createWorld()))
  writeFileSync(logPath, '')
  writeFileSync(statePath, '')

  return {
    nuxt: serverOptions({
      NUXT_GIFT_ID_SECRET: GIFT_ID_SECRET,
      NUXT_OAUTH_GITHUB_CLIENT_ID: 'test-client-id',
      NUXT_OAUTH_GITHUB_CLIENT_SECRET: 'test-client-secret',
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import ${preload}`,
      FAKE_GITHUB_WORLD: worldPath,
      FAKE_GITHUB_LOG: logPath,
      FAKE_GITHUB_STATE: statePath,
      ...env,
    }),
    updateWorld(change: (world: FakeWorld) => void) {
      const world = JSON.parse(readFileSync(worldPath, 'utf8')) as FakeWorld
      change(world)
      writeFileSync(worldPath, JSON.stringify(world))
    },
    requests(): FakeRequest[] {
      return readFileSync(logPath, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line) as FakeRequest)
    },
  }
}

/** The GitHub authorize URL a sign-in link redirects to, read without following it. */
export async function authorizeUrl(page: Page, start = '/auth/github'): Promise<URL> {
  const response = await page.request.get(start, { maxRedirects: 0 })
  return new URL(response.headers().location!)
}

/** The callback URL GitHub's authorize page sends the user back to once they agree. */
export function callbackUrl(authorize: URL, code: string): string {
  const callback = new URL(authorize.searchParams.get('redirect_uri')!)
  callback.searchParams.set('code', code)
  callback.searchParams.set('state', authorize.searchParams.get('state')!)
  return callback.href
}

/** Returns from GitHub's authorize page to the callback, as GitHub does once the user agrees. */
export async function returnFromGitHub(page: Page, code: string, start?: string) {
  await page.goto(callbackUrl(await authorizeUrl(page, start), code))
}

/** Signs in through `/auth/github` as the fake user with this OAuth code. */
export async function signIn(page: Page, code: string) {
  await returnFromGitHub(page, code)
  await page.waitForURL(/\/me$/)
}

/** Waits until Nuxt has hydrated the page, so that input reaches the app and not the server-rendered markup. */
export async function waitForHydration(page: Page) {
  await page.waitForFunction(() => (window as unknown as { useNuxtApp?: () => { isHydrating: boolean } }).useNuxtApp?.().isHydrating === false)
}

/** Fills the discover repository picker and starts the scan with Enter. */
export async function scanRepo(page: Page, repo: string) {
  // Enter before hydration submits the form natively, to `?repo=`, which only offers the scan.
  await waitForHydration(page)
  const input = page.getByRole('combobox', { name: 'Repository' })
  await input.fill(repo)
  await input.press('Enter')
}

/** Holds every scan request until `release` is called, so the page can be checked while it scans. */
export async function holdScans(page: Page) {
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/discover', async (route) => {
    await held
    await route.fallback()
  })
  return release
}

/** A same-origin JSON request from the page, as the app makes them. */
export async function api(page: Page, method: string, path: string, body?: unknown) {
  if (page.url() === 'about:blank') {
    await page.goto('/robots.txt')
  }
  return await page.evaluate(async ({ method, path, body }) => {
    const response = await fetch(path, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await response.text()
    const isJson = response.headers.get('content-type')?.includes('json') && !response.headers.get('content-type')?.includes('ndjson')
    return { status: response.status, json: isJson && text ? JSON.parse(text) : null, text, headers: Object.fromEntries(response.headers) }
  }, { method, path, body }) as { status: number, json: AnyJson, text: string, headers: Record<string, string> }
}

// Responses are read loosely in tests, which assert their shape.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyJson = any
