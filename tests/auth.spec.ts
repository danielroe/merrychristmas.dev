import { expect, test } from '@nuxt/test-utils/playwright'
import { api, authorizeUrl, callbackUrl, fakeGitHubServer, returnFromGitHub, signIn } from './support/fake-github'

const server = fakeGitHubServer('auth')
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

test('sign-in asks GitHub for read:user and nothing else', async ({ page }) => {
  const authorize = await authorizeUrl(page)
  expect(authorize.origin + authorize.pathname).toBe('https://github.com/login/oauth/authorize')
  expect(authorize?.searchParams.get('scope')).toBe('read:user')
  expect(authorize?.searchParams.get('client_id')).toBe('test-client-id')
  expect(authorize?.searchParams.get('state')).toBeTruthy()
})

test('the session keeps the token on the server', async ({ page, context }) => {
  await signIn(page, 'alice')
  const session = await api(page, 'GET', '/api/_auth/session')
  expect(session.json.user).toEqual({ id: 1001, login: 'alice', avatarUrl: 'https://avatars.githubusercontent.com/u/1001?v=4' })
  expect(session.text).not.toContain('gho_')
  expect(session.json).not.toHaveProperty('secure')

  const cookies = await context.cookies()
  const sessionCookie = cookies.find(cookie => cookie.name === 'nuxt-auth-session')
  expect(sessionCookie?.httpOnly).toBe(true)
  expect(sessionCookie?.value).not.toContain('gho_')

  const html = await (await page.request.get('/me')).text()
  expect(html).not.toContain('gho_alice')
})

test('a session lasts 30 days from sign-in, in the cookie and in the sealed value', async ({ page, context }) => {
  const lifetime = 30 * 24 * 60 * 60 * 1000
  const before = Date.now()
  await signIn(page, 'alice')
  const after = Date.now()
  const cookie = (await context.cookies()).find(cookie => cookie.name === 'nuxt-auth-session')!
  expect(cookie.expires * 1000).toBeGreaterThanOrEqual(before + lifetime - 1000)
  expect(cookie.expires * 1000).toBeLessThanOrEqual(after + lifetime + 1000)
  const expiration = Number(decodeURIComponent(cookie.value).split('*')[5])
  expect(expiration).toBeGreaterThanOrEqual(before + lifetime)
  expect(expiration).toBeLessThanOrEqual(after + lifetime)
})

test('sign-in started from /discover returns to /discover', async ({ page }) => {
  await page.goto('/discover')
  const links = page.getByRole('link', { name: 'Sign in with GitHub' })
  await expect(links).toHaveCount(2)
  for (const href of await links.evaluateAll(elements => elements.map(element => element.getAttribute('href')))) {
    expect(href).toBe('/auth/github?return=%2Fdiscover')
  }
  await returnFromGitHub(page, 'alice', '/auth/github?return=%2Fdiscover')
  await page.waitForURL(/\/discover$/)
  await expect(page.getByRole('heading', { name: 'Choose what to scan' })).toBeVisible()
  expect((await api(page, 'GET', '/api/_auth/session')).json.user.login).toBe('alice')
})

for (const path of ['/', '/gifts', '/privacy', '/gift/0123456789abcdef0123']) {
  test(`sign-in started from ${path} returns there`, async ({ page }) => {
    const start = `/auth/github?return=${encodeURIComponent(path)}`
    const authorize = await authorizeUrl(page, start)
    const response = await page.request.get(callbackUrl(authorize, 'alice'), { maxRedirects: 0 })
    expect(response.status()).toBe(302)
    expect(response.headers().location).toBe(path)
    expect(response.headers()['cache-control']).toBe('private, no-store')
  })
}

test('the return page is carried in a cookie scoped to the sign-in route, then cleared', async ({ page, context }) => {
  await authorizeUrl(page, '/auth/github?return=%2Fgifts')
  const cookie = (await context.cookies()).find(cookie => cookie.name === 'merrychristmas-sign-in-return')
  expect(cookie).toMatchObject({ value: '%2Fgifts', path: '/auth/github', httpOnly: true, sameSite: 'Lax' })
  expect(cookie!.expires * 1000).toBeLessThanOrEqual(Date.now() + 10 * 60 * 1000 + 1000)
  await returnFromGitHub(page, 'alice', '/auth/github?return=%2Fgifts')
  await page.waitForURL(/\/gifts$/)
  expect((await context.cookies()).some(cookie => cookie.name === 'merrychristmas-sign-in-return')).toBe(false)
})

test('a failed sign-in started from another page still returns to the failure page', async ({ page }) => {
  await returnFromGitHub(page, 'nobody', '/auth/github?return=%2Fdiscover')
  await page.waitForURL(/\/me\?signin=failed$/)
  await expect(page.getByRole('alert')).toHaveText('Sign-in did not finish. Try again.')
})

test('a failed sign-in returns to the account page and says so', async ({ page }) => {
  await returnFromGitHub(page, 'nobody')
  await page.waitForURL(/signin=failed/)
  await expect(page.getByRole('alert')).toHaveText('Sign-in did not finish. Try again.')
})

test('sign-out clears the session', async ({ page }) => {
  await signIn(page, 'alice')
  await page.getByRole('banner').locator('summary').click()
  await page.getByRole('banner').getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.locator('#account-controls')).toHaveCount(0)
  expect((await api(page, 'GET', '/api/account/gifts')).status).toBe(401)
  await page.goto('/gifts')
  await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in with GitHub' })).toBeVisible()
})

test('signs out with no session, so an expired one can still be cleared', async ({ page }) => {
  await page.goto('/')
  const origin = new URL(page.url()).origin
  const response = await page.request.post('/auth/sign-out', { headers: { origin, 'sec-fetch-site': 'same-origin' }, maxRedirects: 0 })
  expect(response.status()).toBe(303)
  expect(response.headers().location).toBe('/')
})

test('refuses a cross-origin sign-out with no session', async ({ page }) => {
  await page.goto('/')
  const response = await page.request.post('/auth/sign-out', { headers: { 'origin': 'https://evil.example', 'sec-fetch-site': 'cross-site' }, maxRedirects: 0 })
  expect(response.status()).toBe(403)
})

test('refuses a cross-origin sign-out and keeps the session', async ({ page }) => {
  await signIn(page, 'alice')
  const response = await page.request.post('/auth/sign-out', { headers: { 'origin': 'https://evil.example', 'sec-fetch-site': 'cross-site' }, maxRedirects: 0 })
  expect(response.status()).toBe(403)
  expect((await api(page, 'GET', '/api/account/gifts')).status).toBe(200)
})

for (const [code, step] of [['broken-token', 'token exchange'], ['broken-profile', 'profile fetch']]) {
  test(`a failed ${step} returns to the failure page without logging GitHub's response`, async ({ page, _nuxtHooks }) => {
    await returnFromGitHub(page, code!)
    await page.waitForURL(/\/me\?signin=failed$/)
    await expect(page.getByRole('alert')).toHaveText('Sign-in did not finish. Try again.')
    expect((await api(page, 'GET', '/api/_auth/session')).json).not.toHaveProperty('user')
    const logs = (_nuxtHooks as { ctx: { serverLogs: string[] } }).ctx.serverLogs.join('\n')
    expect(logs).not.toContain('upstream failure body')
  })
}

test('a callback whose state does not match is refused', async ({ page }) => {
  const authorize = await authorizeUrl(page)
  const callback = new URL(authorize.searchParams.get('redirect_uri')!)
  callback.searchParams.set('code', 'alice')
  callback.searchParams.set('state', 'not-the-state-we-sent')
  await page.goto(callback.href)
  await page.waitForURL(/\/me\?signin=failed$/)
  expect((await api(page, 'GET', '/api/_auth/session')).json).not.toHaveProperty('user')
  expect(server.requests().some(r => r.url.includes('access_token') && r.url.includes('not-the-state'))).toBe(false)
})

test('a callback without the state cookie is refused', async ({ page, context }) => {
  const authorize = await authorizeUrl(page)
  await context.clearCookies()
  const callback = new URL(authorize.searchParams.get('redirect_uri')!)
  callback.searchParams.set('code', 'alice')
  callback.searchParams.set('state', authorize.searchParams.get('state')!)
  await page.goto(callback.href)
  await page.waitForURL(/\/me\?signin=failed$/)
  expect((await api(page, 'GET', '/api/_auth/session')).json).not.toHaveProperty('user')
})

test('signing in again replaces the whole session', async ({ page }) => {
  await signIn(page, 'alice')
  await signIn(page, 'bob')
  const session = await api(page, 'GET', '/api/_auth/session')
  expect(session.json.user).toEqual({ id: 1002, login: 'bob', avatarUrl: 'https://avatars.githubusercontent.com/u/1002?v=4' })
  const sponsorships = await api(page, 'GET', '/api/account/sponsorships')
  expect(sponsorships.json.map((s: { to: { login: string } }) => s.to.login)).toEqual(['maintainer-one'])
})
