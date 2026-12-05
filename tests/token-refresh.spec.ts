import { expect, test } from '@nuxt/test-utils/playwright'
import type { BrowserContext, Page } from '@playwright/test'
import type { FakeWorld } from '../test/fixtures/github/fake-github'
import { createWorld } from '../test/fixtures/github/world'
import { api, authorizeUrl, callbackUrl, fakeGitHubServer, returnFromGitHub, signIn } from './support/fake-github'

const server = fakeGitHubServer('token-refresh')
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

test.beforeEach(async ({ page }) => {
  // Every account checked for gifts that arrived just now, so the toast for them reads nothing
  // and the only account reads are the ones each test makes.
  await page.addInitScript((accounts) => {
    // `about:blank` has no storage.
    if (location.protocol === 'about:') return
    for (const account of accounts) {
      localStorage.setItem(`merrychristmas:received-seen:${account}`, JSON.stringify({ checkedAt: Date.now(), seen: [] }))
    }
  }, createWorld().accounts.map(account => account.id))
})

/** A world whose OAuth app issues refresh tokens, with `changes` on top of the defaults. */
function refreshable(changes: Partial<FakeWorld> = {}) {
  server.updateWorld((world) => {
    world.refreshTokens = true
    world.tokenExpirySeconds = 28800
    delete world.expiredTokens
    delete world.deadRefresh
    delete world.refreshStatus
    delete world.refreshDelayMs
    delete world.refreshedTokenExpirySeconds
    Object.assign(world, changes)
  })
}

/** Signs in from a page that asks GitHub nothing, so a test sees every request its next call makes. */
async function signInQuietly(page: Page, login: string) {
  await returnFromGitHub(page, login, '/auth/github?return=%2Fprivacy')
  await page.waitForURL(/\/privacy$/)
}

/**
 * Signs in without loading a page afterwards, so the next request reaches an account route with the
 * token the sign-in itself issued.
 */
async function signInWithoutPage(page: Page, login: string) {
  const authorize = await authorizeUrl(page, '/auth/github?return=%2Fprivacy')
  await page.request.get(callbackUrl(authorize, login), { maxRedirects: 0 })
}

async function sessionCookie(context: BrowserContext) {
  return (await context.cookies()).find(cookie => cookie.name === 'nuxt-auth-session')!
}

function requestsSince(count: number) {
  return server.requests().slice(count)
}

function tradesSince(count: number) {
  return requestsSince(count).filter(request => request.url === 'https://github.com/login/oauth/access_token')
}

function gitHubCallsSince(count: number) {
  return requestsSince(count).filter(request => request.url.startsWith('https://api.github.com'))
}

/** The `nuxt-auth-session` cookies a response sets, if any. */
function sessionCookiesSet(response: { headersArray: () => { name: string, value: string }[] }): string[] {
  return response.headersArray()
    .filter(header => header.name.toLowerCase() === 'set-cookie')
    .map(header => header.value)
    .filter(value => value.startsWith('nuxt-auth-session='))
}

test('refreshes a token that is about to expire before asking GitHub anything', async ({ page }) => {
  refreshable({ tokenExpirySeconds: 30, refreshedTokenExpirySeconds: 28800 })
  await signInWithoutPage(page, 'alice')

  const before = server.requests().length
  expect((await api(page, 'GET', '/api/account/sponsorships')).status).toBe(200)

  const made = requestsSince(before)
  expect(made[0]).toMatchObject({ method: 'POST', url: 'https://github.com/login/oauth/access_token' })
  const calls = gitHubCallsSince(before)
  expect(calls.length).toBeGreaterThan(0)
  for (const call of calls) {
    expect(call.authorization).toBe('Bearer gho_alice_refresh')
  }
})

test('a page load refreshes an expiring token, and the browser keeps the new cookie', async ({ page, context }) => {
  refreshable({ tokenExpirySeconds: 30, refreshedTokenExpirySeconds: 28800 })
  await signInWithoutPage(page, 'alice')
  const before = await sessionCookie(context)

  const count = server.requests().length
  await page.goto('/me')

  expect(tradesSince(count)).toHaveLength(1)
  expect((await sessionCookie(context)).value).not.toBe(before.value)
  expect((await api(page, 'GET', '/api/_auth/session')).json.user.login).toBe('alice')
})

test('refreshes a token GitHub refuses, even before the session says it expires', async ({ page }) => {
  refreshable({ tokenExpirySeconds: 28800 })
  await signInWithoutPage(page, 'bob')
  server.updateWorld((world) => {
    world.expiredTokens = ['gho_bob']
  })

  const before = server.requests().length
  expect((await api(page, 'GET', '/api/account/sponsorships')).status).toBe(200)

  const made = requestsSince(before)
  expect(made[0]!.authorization).toBe('Bearer gho_bob')
  expect(made[1]).toMatchObject({ method: 'POST', url: 'https://github.com/login/oauth/access_token' })
  expect(made[2]!.authorization).toBe('Bearer gho_bob_refresh')
})

test('trades the refresh token once for calls GitHub refuses at the same time', async ({ page }) => {
  refreshable()
  await signInQuietly(page, 'maintainer-one')
  server.updateWorld((world) => {
    world.expiredTokens = ['gho_maintainer-one']
  })

  const before = server.requests().length
  const statuses = await page.evaluate(async () => await Promise.all([
    fetch('/api/account/sponsorships').then(response => response.status),
    fetch('/api/account/repos').then(response => response.status),
  ]))
  expect(statuses).toEqual([200, 200])
  expect(tradesSince(before)).toHaveLength(1)
})

test('refreshes a token that would run out during a scan', async ({ page, context }) => {
  refreshable({ tokenExpirySeconds: 200, refreshedTokenExpirySeconds: 28800 })
  await signInWithoutPage(page, 'alice')
  const before = await sessionCookie(context)

  const count = server.requests().length
  const scan = await api(page, 'POST', '/api/discover', { packages: [{ name: 'one-core', direct: true }] })
  expect(scan.status).toBe(200)
  expect(tradesSince(count)).toHaveLength(1)
  expect((await sessionCookie(context)).value).not.toBe(before.value)
})

test('trades the refresh token once when GitHub is slow to answer two calls at once', async ({ page }) => {
  refreshable({ tokenExpirySeconds: 30, refreshDelayMs: 500 })
  await signInWithoutPage(page, 'alice')
  await page.goto('/privacy')

  const before = server.requests().length
  const statuses = await page.evaluate(async () => await Promise.all([
    fetch('/api/account/sponsorships').then(response => response.status),
    fetch('/api/account/repos').then(response => response.status),
  ]))
  expect(statuses).toEqual([200, 200])
  expect(tradesSince(before)).toHaveLength(1)
  expect((await api(page, 'GET', '/api/_auth/session')).json.user.login).toBe('alice')
})

test('trades the refresh token that replaced the one a request still carries', async ({ page, context }) => {
  refreshable({ tokenExpirySeconds: 30 })
  await signInWithoutPage(page, 'alice')
  const stale = await sessionCookie(context)

  const before = server.requests().length
  expect((await api(page, 'GET', '/api/account/sponsorships')).status).toBe(200)
  expect(tradesSince(before)).toHaveLength(1)
  expect((await sessionCookie(context)).value).not.toBe(stale.value)

  await context.addCookies([stale])
  const again = await api(page, 'GET', '/api/account/sponsorships')
  expect(again.status).toBe(200)
  expect(tradesSince(before)).toHaveLength(2)
})

test('keeps both tokens out of everything the browser can read', async ({ page, context }) => {
  refreshable({ tokenExpirySeconds: 30 })
  await signInWithoutPage(page, 'alice')
  expect((await api(page, 'GET', '/api/account/sponsorships')).status).toBe(200)
  expect(tradesSince(0).length).toBeGreaterThan(0)

  const session = await api(page, 'GET', '/api/_auth/session')
  expect(session.json.user.login).toBe('alice')
  expect(session.json).not.toHaveProperty('secure')
  expect(session.text).not.toMatch(/gho_|ghr_|refresh_/)

  expect((await sessionCookie(context)).value).not.toMatch(/gho_|ghr_|refresh_/)

  const html = await (await page.request.get('/me')).text()
  expect(html).not.toContain('gho_alice')
  expect(html).not.toContain('refresh_alice')
})

test('refreshes once through the gate before the reads of a visit', async ({ page }) => {
  refreshable({ tokenExpirySeconds: 30 })
  await signInQuietly(page, 'alice')
  const before = await sessionCookie(page.context())
  server.updateWorld((world) => {
    world.refreshedTokenExpirySeconds = 28800
  })

  const count = server.requests().length
  await page.locator('.account-menu__toggle').click()
  await page.getByRole('link', { name: 'Your gifts', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Your presents and ornaments' })).toBeVisible()

  expect(tradesSince(count)).toHaveLength(1)
  expect((await sessionCookie(page.context())).value).not.toBe(before.value)
  const session = await api(page, 'GET', '/api/_auth/session')
  expect(session.json.user.login).toBe('alice')
  expect(session.json.githubTokenExpiresIn).toBeGreaterThan(0)
})

test('refreshes before the repository pages a visit asks for', async ({ page }) => {
  refreshable({ tokenExpirySeconds: 30 })
  await signInQuietly(page, 'alice')
  server.updateWorld((world) => {
    world.refreshedTokenExpirySeconds = 28800
  })

  const seen: string[] = []
  const statuses = new Map<string, number>()
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path === '/api/_auth/github-refresh' || path.startsWith('/api/account/')) seen.push(path)
  })
  page.on('response', (response) => {
    const path = new URL(response.url()).pathname
    if (path.startsWith('/api/account/')) statuses.set(path, response.status())
  })

  await page.getByRole('link', { name: 'Discover' }).first().click()
  await expect(page.getByRole('heading', { name: 'Choose what to scan' })).toBeVisible()
  await expect.poll(() => statuses.get('/api/account/repos')).toBe(200)
  expect(seen[0]).toBe('/api/_auth/github-refresh')
})

test('sends the refresh before any account read of a visit', async ({ page }) => {
  refreshable({ tokenExpirySeconds: 30 })
  await signInQuietly(page, 'alice')
  server.updateWorld((world) => {
    world.refreshedTokenExpirySeconds = 28800
  })

  const seen: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path === '/api/_auth/github-refresh' || path.startsWith('/api/account/')) seen.push(path)
  })

  await page.locator('.account-menu__toggle').click()
  await page.getByRole('link', { name: 'Your gifts', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Your presents and ornaments' })).toBeVisible()

  expect(seen[0]).toBe('/api/_auth/github-refresh')
  expect(seen.filter(path => path !== '/api/_auth/github-refresh').length).toBeGreaterThan(0)
})

test('refreshes at the right time on a browser whose clock is hours out', async ({ page }) => {
  // Three hours behind the server, as a badly set machine is, so a deadline counted from a moment
  // on the server's clock would look far away and the gate would never fire.
  await page.addInitScript(() => {
    const now = Date.now.bind(Date)
    Date.now = () => now() - 3 * 60 * 60 * 1000
  })
  refreshable({ tokenExpirySeconds: 30 })
  await signInQuietly(page, 'alice')
  server.updateWorld((world) => {
    world.refreshedTokenExpirySeconds = 28800
  })

  const seen: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path === '/api/_auth/github-refresh' || path.startsWith('/api/account/')) seen.push(path)
  })

  await page.locator('.account-menu__toggle').click()
  await page.getByRole('link', { name: 'Your gifts', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Your presents and ornaments' })).toBeVisible()

  expect(seen[0]).toBe('/api/_auth/github-refresh')
})

test('the refresh route answers with when the token stops working, and nothing else', async ({ page }) => {
  refreshable({ tokenExpirySeconds: 30, refreshedTokenExpirySeconds: 28800 })
  await signInWithoutPage(page, 'alice')

  const count = server.requests().length
  const refreshed = await api(page, 'POST', '/api/_auth/github-refresh')
  expect(refreshed.status).toBe(200)
  expect(refreshed.headers['cache-control']).toBe('private, no-store')
  expect(Object.keys(refreshed.json)).toEqual(['expiresIn'])
  expect(refreshed.json.expiresIn).toBeGreaterThan(0)
  expect(tradesSince(count)).toHaveLength(1)
})

test('the refresh route reports GitHub unavailable, and stops asking for a while', async ({ page }) => {
  refreshable({ tokenExpirySeconds: 30 })
  await signInWithoutPage(page, 'alice')
  server.updateWorld((world) => {
    world.refreshStatus = 429
  })

  const count = server.requests().length
  const refused = await api(page, 'POST', '/api/_auth/github-refresh')
  expect(refused.status).toBe(503)
  expect(refused.headers['cache-control']).toBe('private, no-store')
  expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0)
  expect(tradesSince(count)).toHaveLength(1)

  expect((await api(page, 'POST', '/api/_auth/github-refresh')).status).toBe(503)
  expect((await api(page, 'GET', '/api/account/sponsorships')).status).toBe(200)
  expect(tradesSince(count)).toHaveLength(1)
})

test('the refresh route needs a signed-in visitor', async ({ page }) => {
  refreshable()
  expect((await api(page, 'POST', '/api/_auth/github-refresh')).status).toBe(401)
})

test('uses a token GitHub still accepts when the token endpoint is down', async ({ page }) => {
  refreshable({ tokenExpirySeconds: 30 })
  await signInWithoutPage(page, 'alice')
  server.updateWorld((world) => {
    world.refreshStatus = 429
  })

  const before = server.requests().length
  expect((await api(page, 'GET', '/api/account/sponsorships')).status).toBe(200)
  expect(tradesSince(before)).toHaveLength(1)
  expect((await api(page, 'GET', '/api/_auth/session')).json.user.login).toBe('alice')
})

test('signs the visitor out once GitHub refuses the refresh token too', async ({ page }) => {
  refreshable({ tokenExpirySeconds: 30, deadRefresh: ['carol'] })
  await signIn(page, 'carol')

  await expect(page.getByText('Sign in to see your GitHub sponsorships and place them under the tree.')).toBeVisible()
  expect((await api(page, 'GET', '/api/_auth/session')).json).not.toHaveProperty('user')
})

test('signs the visitor out when GitHub refuses a token that cannot be refreshed', async ({ page }) => {
  refreshable({ refreshTokens: false })
  await signInQuietly(page, 'dave')
  server.updateWorld((world) => {
    world.expiredTokens = ['gho_dave']
  })

  const refused = await api(page, 'GET', '/api/account/sponsorships')
  expect(refused.status).toBe(401)
  expect(refused.json.message).toBe('GitHub no longer accepts your sign-in. Sign in again.')
  expect((await api(page, 'GET', '/api/_auth/session')).json).not.toHaveProperty('user')
})

test('signs the page out when a read on it finds the sign-in over', async ({ page }) => {
  refreshable({ refreshTokens: false })
  await signInQuietly(page, 'dave')
  server.updateWorld((world) => {
    world.expiredTokens = ['gho_dave']
  })

  await page.getByRole('link', { name: 'Discover' }).first().click()
  await expect(page.getByText('Sign in to scan your dependencies.')).toBeVisible()
  await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in with GitHub' })).toBeVisible()
})

test('stops keeping a signed-out visitor\'s tokens', async ({ page, context }) => {
  refreshable({ tokenExpirySeconds: 30 })
  await signInWithoutPage(page, 'alice')
  const stale = await sessionCookie(context)
  expect((await api(page, 'GET', '/api/account/sponsorships')).status).toBe(200)

  expect((await api(page, 'POST', '/auth/sign-out')).status).toBe(200)

  await context.addCookies([stale])
  expect((await api(page, 'GET', '/api/account/sponsorships')).status).toBe(401)
})

test('a second sign-in does not stop the first session\'s token working', async ({ page, context }) => {
  refreshable({ tokenExpirySeconds: 30, refreshedTokenExpirySeconds: 3600 })
  await signInWithoutPage(page, 'alice')
  expect((await api(page, 'GET', '/api/account/sponsorships')).status).toBe(200)
  const refreshed = await sessionCookie(context)

  await signInWithoutPage(page, 'alice')
  server.updateWorld((world) => {
    world.deadRefresh = ['alice']
  })

  await context.addCookies([refreshed])
  expect((await api(page, 'GET', '/api/account/sponsorships')).status).toBe(200)
})

test('a visitor with no session cookie is sent none', async ({ page }) => {
  await page.goto('/privacy')
  const response = await page.request.get('/privacy')
  expect(sessionCookiesSet(response)).toEqual([])
})

test('a cookie whose name only ends like the session cookie is ignored', async ({ page, context }) => {
  await page.goto('/privacy')
  await context.addCookies([{ name: 'merrychristmas-nuxt-auth-session', value: 'x', url: page.url() }])
  const response = await page.request.get('/privacy')
  expect(sessionCookiesSet(response)).toEqual([])
})

test('a cookie that does not unseal is never replaced with an empty session', async ({ page, context }) => {
  await page.goto('/privacy')
  await context.addCookies([{ name: 'nuxt-auth-session', value: 'not-a-session', url: page.url() }])
  const response = await page.request.get('/privacy')
  for (const value of sessionCookiesSet(response)) {
    expect(value).toMatch(/max-age=0/i)
  }
})

test('still records who placed a present after the token has been refreshed', async ({ page, context }) => {
  refreshable({ tokenExpirySeconds: 30, refreshedTokenExpirySeconds: 28800 })
  await signInWithoutPage(page, 'alice')
  const signedIn = await sessionCookie(context)

  const listed = (await api(page, 'GET', '/api/account/sponsorships')).json as { id: string, to: { login: string } }[]
  expect((await sessionCookie(context)).value).not.toBe(signedIn.value)
  const placed = await api(page, 'POST', '/api/account/presents', { presents: [{ id: listed[0]!.id, anonymous: false }] })
  expect(placed.status, placed.text).toBe(200)

  const sender = await api(page, 'GET', '/api/senders/alice')
  expect(sender.status, sender.text).toBe(200)
  expect((sender.json.presents as { to: { login: string } }[]).map(present => present.to.login)).toContain(listed[0]!.to.login)
})

test('refreshing the token does not move the session end', async ({ page, context }) => {
  refreshable({ tokenExpirySeconds: 30 })
  await signInQuietly(page, 'erin')
  const before = await sessionCookie(context)

  await page.waitForTimeout(3000)
  expect((await api(page, 'GET', '/api/account/sponsorships')).status).toBe(200)

  const after = await sessionCookie(context)
  expect(after.value).not.toBe(before.value)
  expect(after.expires).toBeGreaterThanOrEqual(before.expires - 2)
  expect(after.expires).toBeLessThan(before.expires + 2)
})
