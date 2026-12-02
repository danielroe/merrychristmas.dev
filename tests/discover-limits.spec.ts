import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page } from '@playwright/test'
import { api, fakeGitHubServer, signIn } from './support/fake-github'

const server = fakeGitHubServer('discover-limits', { DISCOVER_MAX_SCANS: '1' })
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

let repos = 0

/** A package whose repository GitHub takes `delayMs` to count, and that no earlier scan has cached. */
function slowPackage(delayMs: number) {
  const name = `slow-${++repos}`
  server.updateWorld((world) => {
    world.packages[name] = `slow/${name}`
    world.repos.push({ owner: 'slow', name, delayMs, contributors: [{ login: 'helper', weeklyCommits: [1, 1] }] })
  })
  return { name, direct: true }
}

/** Starts a scan from the page and collects its events on `window.__scans[key]` as they stream. */
async function startScan(page: Page, key: string, packages: { name: string, direct: boolean }[]) {
  await page.evaluate(({ key, packages }) => {
    const w = window as unknown as { __scans: Record<string, { status?: number, events: { type: string, reason?: string }[], done: boolean, controller: AbortController }> }
    w.__scans ??= {}
    const scan = { events: [] as { type: string }[], done: false, controller: new AbortController(), status: undefined as number | undefined }
    w.__scans[key] = scan
    void (async () => {
      try {
        const response = await fetch('/api/discover', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ packages }), signal: scan.controller.signal })
        scan.status = response.status
        const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
        let buffer = ''
        while (true) {
          const { done, value } = await reader.read()
          if (done) {
            break
          }
          buffer += value
          const lines = buffer.split('\n')
          buffer = lines.pop()!
          scan.events.push(...lines.filter(Boolean).map(line => JSON.parse(line)))
        }
      }
      catch {
        scan.status ??= 0
      }
      scan.done = true
    })()
  }, { key, packages })
}

function scan(page: Page, key: string) {
  return page.evaluate(key => (window as unknown as { __scans: Record<string, { status?: number, events: { type: string, reason?: string }[], done: boolean }> }).__scans[key]!, key)
}

test('a new scan from the same account replaces the one running', async ({ page }) => {
  await signIn(page, 'bob')
  await page.goto('/robots.txt')
  await startScan(page, 'first', [slowPackage(5000)])
  await expect.poll(async () => (await scan(page, 'first')).events.map(e => e.type)).toContain('resolved')
  await startScan(page, 'second', [slowPackage(0)])
  await expect.poll(async () => (await scan(page, 'second')).done, { timeout: 20_000 }).toBe(true)
  const second = await scan(page, 'second')
  expect(second.status).toBe(200)
  expect(second.events.at(-1)).toEqual({ type: 'done' })
  await expect.poll(async () => (await scan(page, 'first')).done, { timeout: 20_000 }).toBe(true)
  expect((await scan(page, 'first')).events).toContainEqual({ type: 'stopped', reason: 'replaced', resetAt: null })
})

test('refuses a scan as busy while the site runs as many as it allows, and frees the slot when one ends', async ({ page, browser }) => {
  await signIn(page, 'bob')
  await page.goto('/robots.txt')
  await startScan(page, 'running', [slowPackage(3000)])
  await expect.poll(async () => (await scan(page, 'running')).events.map(e => e.type)).toContain('resolved')

  const other = await browser.newPage({ baseURL: page.url() })
  await signIn(other, 'alice')
  const refused = await api(other, 'POST', '/api/discover', { packages: [slowPackage(0)] })
  expect(refused.status).toBe(503)
  expect(refused.headers['retry-after']).toBe('30')
  expect(refused.json.message).toBe('Too many scans are running right now. Try again in a minute.')

  await expect.poll(async () => (await scan(page, 'running')).done, { timeout: 20_000 }).toBe(true)
  expect((await api(other, 'POST', '/api/discover', { packages: [slowPackage(0)] })).status).toBe(200)
  await other.close()
})

test('frees the slot when the visitor leaves mid-scan', async ({ page, browser }) => {
  await signIn(page, 'bob')
  await page.goto('/robots.txt')
  await startScan(page, 'left', [slowPackage(20_000)])
  await expect.poll(async () => (await scan(page, 'left')).events.map(e => e.type)).toContain('resolved')
  await page.evaluate(() => (window as unknown as { __scans: Record<string, { controller: AbortController }> }).__scans.left!.controller.abort())

  const other = await browser.newPage({ baseURL: page.url() })
  await signIn(other, 'alice')
  await expect.poll(async () => (await api(other, 'POST', '/api/discover', { packages: [slowPackage(0)] })).status, { timeout: 10_000 }).toBe(200)
  await other.close()
})
