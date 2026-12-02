import { expect, test } from '@nuxt/test-utils/playwright'
import { api, authorizeUrl, fakeGitHubServer, returnFromGitHub, signIn } from './support/fake-github'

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

test('a failed sign-in returns to the account page and says so', async ({ page }) => {
  await returnFromGitHub(page, 'nobody')
  await page.waitForURL(/signin=failed/)
  await expect(page.getByRole('alert')).toHaveText('Sign-in did not finish. Try again.')
})

test('sign-out clears the session', async ({ page }) => {
  await signIn(page, 'alice')
  await page.getByRole('banner').locator('summary').click()
  await page.getByRole('banner').getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in with GitHub' })).toBeVisible()
  expect((await api(page, 'GET', '/api/account/gifts')).status).toBe(401)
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
