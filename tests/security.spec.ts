import { connect } from 'node:net'
import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page } from '@playwright/test'
import { api, authorizeUrl, callbackUrl, fakeGitHubServer, signIn } from './support/fake-github'
import { MAX_REPO_PAGES } from '../shared/utils/account/validation'

const server = fakeGitHubServer('security')
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

const SOME_ID = '0123456789abcdef0123'
const MUTATIONS: [method: string, path: string, body?: unknown][] = [
  ['POST', '/api/account/presents', { presents: [{ id: SOME_ID, anonymous: false }] }],
  ['POST', '/api/account/ornaments', { to: 'helper', message: 'thanks', anonymous: false }],
  ['PATCH', `/api/account/gifts/${SOME_ID}`, { anonymous: true }],
  ['DELETE', `/api/account/gifts/${SOME_ID}`],
  ['DELETE', `/api/account/received/${SOME_ID}`],
  ['PUT', '/api/account/opt-out', { optedOut: true }],
  ['POST', '/api/discover', { packages: [{ name: 'one-core', direct: true }] }],
  ['POST', '/api/cards', { people: 1, packages: 1, thanked: 0, name: false }],
  ['DELETE', '/api/_auth/session'],
]

async function raw(page: Page, method: string, path: string, headers: Record<string, string>, body?: unknown) {
  return await page.request.fetch(path, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    data: body === undefined ? undefined : JSON.stringify(body),
    maxRedirects: 0,
  })
}

test('every mutating route requires a session', async ({ page }) => {
  for (const [method, path, body] of MUTATIONS) {
    const response = await api(page, method, path, body)
    expect(response.status, `${method} ${path}`).toBe(401)
  }
})

test('every mutating route rejects cross-origin requests, even with a session', async ({ page }) => {
  await signIn(page, 'alice')
  const site = new URL(page.url())
  for (const [method, path, body] of MUTATIONS) {
    for (const headers of [
      { origin: 'https://evil.example' },
      { origin: `https://${site.host}` },
      { origin: `http://${site.hostname}:1` },
      { 'origin': 'https://evil.example', 'sec-fetch-site': 'cross-site' },
      { 'sec-fetch-site': 'same-site' },
      { origin: 'null' },
      {},
    ]) {
      const response = await raw(page, method, path, headers, body)
      expect(response.status(), `${method} ${path} ${JSON.stringify(headers)}`).toBe(403)
    }
  }
  expect((await api(page, 'GET', '/api/account/gifts')).status).toBe(200)
})

test('a sign-in returns only to the site\'s own pages, whatever it is asked to return to', async ({ page, context }) => {
  const starts = [
    '/auth/github',
    '/auth/github?return=',
    '/auth/github?return=https%3A%2F%2Fevil.example%2F',
    '/auth/github?return=%2F%2Fevil.example',
    '/auth/github?return=%2F%2Fevil.example%2Fdiscover',
    '/auth/github?return=%2F%5Cevil.example',
    '/auth/github?return=%5C%5Cevil.example',
    '/auth/github?return=%2F%252Fevil.example',
    '/auth/github?return=%252Fdiscover',
    '/auth/github?return=%2Fdiscover%2F',
    '/auth/github?return=%2FDiscover',
    '/auth/github?return=%2Fdiscover%3Fgive%3Dalice',
    '/auth/github?return=%2Fdiscover%23x',
    '/auth/github?return=%2Fsettings',
    '/auth/github?return=%2Fgift%2F..%2Fme',
    '/auth/github?return=%2Fgift%2F0123456789abcdef012',
    '/auth/github?return=%2Fgift%2F0123456789abcdef0123%2F',
    '/auth/github?return=%2Fgift%2F0123456789ABCDEF0123',
    '/auth/github?return=%2Fgift%2F0123456789abcdef0123%0A',
    '/auth/github?return=%2Fdiscover&return=%2F%2Fevil.example',
  ]
  for (const start of starts) {
    const authorize = await authorizeUrl(page, start)
    const response = await page.request.get(callbackUrl(authorize, 'alice'), { maxRedirects: 0 })
    expect(response.status(), start).toBe(302)
    expect(response.headers().location, start).toBe('/me')
  }

  for (const forged of ['//evil.example', 'https://evil.example/', '/\\evil.example', '%2F%2Fevil.example', '/settings']) {
    const authorize = await authorizeUrl(page, '/auth/github?return=%2Fdiscover')
    const cookie = (await context.cookies()).find(cookie => cookie.name === 'merrychristmas-sign-in-return')!
    await context.addCookies([{ ...cookie, value: encodeURIComponent(forged) }])
    const response = await page.request.get(callbackUrl(authorize, 'alice'), { maxRedirects: 0 })
    expect(response.headers().location, forged).toBe('/me')
  }
})

test('validates request bodies without echoing them', async ({ page }) => {
  await signIn(page, 'alice')
  const cases: [string, string, unknown][] = [
    ['POST', '/api/account/presents', { presents: [{ id: 'S_kwDOAliceOne01', anonymous: false }] }],
    ['POST', '/api/account/presents', { presents: [{ id: SOME_ID, anonymous: 'yes' }] }],
    ['POST', '/api/account/presents', { presents: [] }],
    ['POST', '/api/account/presents', { presents: Array.from({ length: 101 }, (_, i) => ({ id: i.toString(16).padStart(20, '0'), anonymous: false })) }],
    ['POST', '/api/account/presents', { presents: [{ id: SOME_ID, anonymous: false }, { id: SOME_ID, anonymous: true }] }],
    ['POST', '/api/account/ornaments', { to: '<script>', message: 'thanks', anonymous: false }],
    ['PATCH', `/api/account/gifts/${SOME_ID}`, { anonymous: 'true' }],
    ['POST', '/api/discover', { packages: [{ name: '../../etc/passwd', direct: true }] }],
    ['POST', '/api/discover', { packages: [{ name: 'ok', direct: 'yes' }] }],
    ['POST', '/api/discover', { packages: [] }],
    ['POST', '/api/discover', { packages: Array.from({ length: 501 }, (_, i) => ({ name: `pkg-${i}`, direct: false })) }],
  ]
  for (const [method, path, body] of cases) {
    const response = await api(page, method, path, body)
    expect(response.status, `${method} ${path} ${JSON.stringify(body).slice(0, 80)}`).toBe(400)
    expect(response.text).not.toContain('<script>')
    expect(response.text).not.toContain('etc/passwd')
    expect(response.text).not.toContain('S_kwDOAliceOne01')
  }
  const invalidJson = await page.evaluate(async () => (await fetch('/api/account/presents', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{nope' })).status)
  expect(invalidJson).toBe(400)
  const tooLarge = await api(page, 'POST', '/api/account/presents', { presents: [{ id: SOME_ID, anonymous: false }], padding: 'x'.repeat(20_000) })
  expect(tooLarge.status).toBe(413)
})

test('validates repository names before calling GitHub', async ({ page }) => {
  await signIn(page, 'alice')
  const before = server.requests().length
  for (const path of ['/api/account/repos/-bad/app/manifests', '/api/account/repos/alice/..%2F..%2Fuser/manifests', '/api/account/repos/alice/a%20b/manifests']) {
    const response = await api(page, 'GET', path)
    expect([400, 404], path).toContain(response.status)
  }
  expect(server.requests().slice(before).filter(r => r.url.includes('/repos/'))).toEqual([])
})

test('validates and rate-limits a repository search', async ({ page }) => {
  await signIn(page, 'alice')
  const before = server.requests().length
  for (const q of ['a', 'one in:name', 'x'.repeat(101)]) {
    const response = await api(page, 'GET', `/api/account/repos/search?q=${encodeURIComponent(q)}`)
    expect(response.status, q).toBe(400)
  }
  expect(await api(page, 'GET', '/api/account/repos/search?q=%20')).toMatchObject({ status: 200, json: [] })
  expect(server.requests().slice(before).filter(request => request.url.includes('/search/'))).toEqual([])
  for (let i = 0; i < 20; i++) {
    expect(await api(page, 'GET', '/api/account/repos/search?q=core')).toMatchObject({
      status: 200,
      json: [{ owner: 'one', name: 'core', pushedAt: null }],
    })
  }
  const limited = await api(page, 'GET', '/api/account/repos/search?q=core')
  expect(limited.status).toBe(429)
  expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0)
  expect((await api(page, 'GET', '/api/account/repos')).status).toBe(200)
})

test('requires a session to search repositories', async ({ page }) => {
  expect((await api(page, 'GET', '/api/account/repos/search?q=core')).status).toBe(401)
})

test('refuses a page of repositories it does not load', async ({ page }) => {
  await signIn(page, 'alice')
  for (const value of ['0', '-1', '1.5', 'x', String(MAX_REPO_PAGES + 1), '1,2']) {
    const response = await api(page, 'GET', `/api/account/repos?page=${encodeURIComponent(value)}`)
    expect(response.status, value).toBe(400)
  }
  expect(await api(page, 'GET', '/api/account/repos?page=')).toMatchObject({ status: 200, json: { hasMore: false } })
})

test('reads a public repository\'s lockfile and package.json for the browser to parse', async ({ page }) => {
  await signIn(page, 'alice')
  const repos = await api(page, 'GET', '/api/account/repos')
  expect(repos.json).toEqual({ repos: [{ owner: 'alice', name: 'app', pushedAt: '2026-11-20T10:00:00Z' }], hasMore: false })
  expect(await api(page, 'GET', '/api/account/repos?page=2')).toMatchObject({ status: 200, json: { repos: [], hasMore: false } })
  const manifests = await api(page, 'GET', '/api/account/repos/alice/app/manifests')
  expect(manifests.json.map((m: { name: string }) => m.name)).toEqual(['pnpm-lock.yaml', 'package.json'])
  expect((await api(page, 'GET', '/api/account/repos/secret/repo/manifests')).status).toBe(404)
})

test('streams a scan as NDJSON and ends with the ranking', async ({ page }) => {
  await signIn(page, 'alice')
  const response = await api(page, 'POST', '/api/discover', {
    packages: [{ name: 'one-core', direct: true }, { name: 'two-utils', direct: false }, { name: 'not-on-npm', direct: false }],
  })
  expect(response.status).toBe(200)
  expect(response.headers['content-type']).toContain('application/x-ndjson')
  const events = response.text.trim().split('\n').map(line => JSON.parse(line))
  expect(events[0]).toEqual({ type: 'resolved', repos: 2, unresolved: ['not-on-npm'], lookupFailed: [] })
  expect(events.filter(e => e.type === 'repo').map(e => e.repo.repo).sort()).toEqual(['one/core', 'two-org/utils'])
  expect(events.at(-2).type).toBe('ranked')
  expect(events.at(-1)).toEqual({ type: 'done' })
  expect(response.text).not.toContain('gho_')
})

test('stops a scan and says so when the user\'s rate limit is low', async ({ page }) => {
  await signIn(page, 'carol')
  const response = await api(page, 'POST', '/api/discover', { packages: [{ name: 'four-lib', direct: true }, { name: 'three-empty', direct: true }] })
  const events = response.text.trim().split('\n').map(line => JSON.parse(line))
  expect(events).toContainEqual({ type: 'stopped', reason: 'rate-limit', resetAt: expect.any(String) })
})

test('rate limits mutations per user', async ({ page }) => {
  await signIn(page, 'bob')
  const statuses: number[] = []
  for (let i = 0; i < 32; i++) {
    statuses.push((await api(page, 'PATCH', `/api/account/gifts/${SOME_ID}`, { anonymous: true })).status)
  }
  expect(statuses.slice(0, 30).every(status => status === 404)).toBe(true)
  expect(statuses.slice(30)).toEqual([429, 429])
  const limited = await api(page, 'PATCH', `/api/account/gifts/${SOME_ID}`, { anonymous: true })
  expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0)

  await signIn(page, 'alice')
  expect((await api(page, 'PATCH', `/api/account/gifts/${SOME_ID}`, { anonymous: true })).status).toBe(404)
})

test('rate limits listing your gifts in the read bucket', async ({ page }) => {
  await signIn(page, 'erin')
  const statuses: number[] = []
  let limited: { headers: Record<string, string> } | undefined
  for (let i = 0; i < 70; i++) {
    const response = await api(page, 'GET', '/api/account/gifts')
    statuses.push(response.status)
    if (response.status === 429) {
      limited = response
      break
    }
  }
  const listed = statuses.length - 1
  expect(statuses.slice(0, -1).every(status => status === 200)).toBe(true)
  expect(listed).toBeGreaterThan(50)
  expect(listed).toBeLessThanOrEqual(60)
  expect(Number(limited!.headers['retry-after'])).toBeGreaterThan(0)

  expect((await api(page, 'GET', '/api/account/received')).status).toBe(429)
  expect((await api(page, 'GET', '/api/account/declined')).status).toBe(429)
  expect((await api(page, 'GET', '/api/account/repos')).status).toBe(200)
})

test('server logs name no token, node ID or anonymous party', async ({ page, _nuxtHooks }) => {
  await signIn(page, 'alice')
  const sponsorships = await api(page, 'GET', '/api/account/sponsorships')
  const secret = sponsorships.json.find((s: { to: { login: string } }) => s.to.login === 'maintainer-two')
  const placed = await api(page, 'POST', '/api/account/presents', { presents: [{ id: secret.id, anonymous: true }] })
  expect(placed.json.placed).toEqual([secret.id])
  expect((await api(page, 'POST', '/api/account/ornaments', { to: 'tiny-org', message: 'thanks', anonymous: true })).status).toBe(201)
  const [present, ornament] = (await api(page, 'GET', '/api/account/gifts')).json
  expect((await api(page, 'PATCH', `/api/account/gifts/${ornament.id}`, { anonymous: false })).status).toBe(200)
  expect((await api(page, 'GET', `/api/gifts/${present.id}`)).status).toBe(404)

  const logs = (_nuxtHooks as { ctx: { serverLogs: string[] } }).ctx.serverLogs.join('\n')
  expect(logs).toContain('Listening')
  expect(logs).not.toContain('gho_')
  expect(logs).not.toMatch(/S_kwDO|MDExOl/)
  expect(logs).not.toContain('maintainer-two')
  expect(logs).not.toContain('tiny-org')
  expect(logs).not.toContain(present.id)
})

test('rate limits mutations sent concurrently', async ({ page }) => {
  await signIn(page, 'carol')
  const statuses = await page.evaluate(async (id) => {
    return await Promise.all(Array.from({ length: 40 }, () => fetch(`/api/account/gifts/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ anonymous: true }),
    }).then(response => response.status)))
  }, SOME_ID)
  expect(statuses.filter(status => status === 429)).toHaveLength(10)
  expect(statuses.filter(status => status === 404)).toHaveLength(30)
})

async function rawRequest(port: number, head: string, body: Buffer[]): Promise<string> {
  return await new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1', () => {
      socket.write(head)
      for (const chunk of body) {
        socket.write(chunk)
      }
    })
    let response = ''
    socket.on('data', (data) => {
      response += data.toString()
    })
    socket.on('end', () => resolve(response))
    socket.on('error', reject)
    setTimeout(() => {
      socket.destroy()
      resolve(response)
    }, 5000)
  })
}

test('refuses a body larger than the limit whatever Content-Length says', async ({ page, context }) => {
  await signIn(page, 'alice')
  const site = new URL(page.url())
  const cookie = (await context.cookies()).map(c => `${c.name}=${c.value}`).join('; ')
  const json = Buffer.from(JSON.stringify({ presents: [{ id: SOME_ID, anonymous: false }], padding: 'x'.repeat(40_000) }))
  const headers = (extra: string) => `POST /api/account/presents HTTP/1.1\r\nHost: ${site.host}\r\nOrigin: ${site.origin}\r\nCookie: ${cookie}\r\nContent-Type: application/json\r\nConnection: close\r\n${extra}\r\n`

  const chunked = await rawRequest(Number(site.port), headers('Transfer-Encoding: chunked\r\n'), [
    Buffer.from(`${json.length.toString(16)}\r\n`),
    json,
    Buffer.from('\r\n0\r\n\r\n'),
  ])
  expect(chunked.split('\r\n')[0]).toMatch(/^HTTP\/1\.1 413\b/)

  const understated = await rawRequest(Number(site.port), headers('Content-Length: 12\r\n'), [json])
  expect(understated.split('\r\n')[0]).toMatch(/^HTTP\/1\.1 4\d\d /)
  expect(understated.split('\r\n')[0]).not.toContain('200')
  expect((await api(page, 'GET', '/api/account/gifts')).json.filter((g: { id: string }) => g.id === SOME_ID)).toEqual([])
})
