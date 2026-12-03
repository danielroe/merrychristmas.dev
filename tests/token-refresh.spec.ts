import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page } from '@playwright/test'
import type { FakeWorld } from '../test/fixtures/github/fake-github'
import { api, fakeGitHubServer, returnFromGitHub, signIn } from './support/fake-github'

const server = fakeGitHubServer('token-refresh')
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

/** A world whose OAuth app issues refresh tokens, with `changes` on top of the defaults. */
function refreshable(changes: Partial<FakeWorld> = {}) {
  server.updateWorld((world) => {
    world.refreshTokens = true
    world.tokenExpirySeconds = 28800
    delete world.expiredTokens
    delete world.deadRefresh
    delete world.refreshStatus
    Object.assign(world, changes)
  })
}

/** Signs in from a page that asks GitHub nothing, so a test sees every request its next call makes. */
async function signInQuietly(page: Page, login: string) {
  await returnFromGitHub(page, login, '/auth/github?return=%2Fprivacy')
  await page.waitForURL(/\/privacy$/)
}

function requestsSince(count: number) {
  return server.requests().slice(count)
}

function tradesSince(count: number) {
  return requestsSince(count).filter(request => request.url === 'https://github.com/login/oauth/access_token')
}

test('refreshes a token that is about to expire before asking GitHub anything', async ({ page }) => {
  refreshable({ tokenExpirySeconds: 30 })
  await signInQuietly(page, 'alice')

  const before = server.requests().length
  expect((await api(page, 'GET', '/api/account/sponsorships')).status).toBe(200)

  const made = requestsSince(before)
  expect(made[0]).toMatchObject({ method: 'POST', url: 'https://github.com/login/oauth/access_token' })
  const calls = made.slice(1).filter(request => request.url.startsWith('https://api.github.com'))
  expect(calls.length).toBeGreaterThan(0)
  for (const call of calls) {
    expect(call.authorization).toBe('Bearer gho_alice_refresh')
  }
})

test('refreshes a token GitHub refuses, even when the session has no expiry for it', async ({ page }) => {
  refreshable({ tokenExpirySeconds: undefined })
  await signInQuietly(page, 'bob')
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

test('keeps the sign-in when GitHub will not trade the refresh token just now', async ({ page }) => {
  refreshable({ tokenExpirySeconds: 30 })
  await signInQuietly(page, 'alice')
  server.updateWorld((world) => {
    world.refreshStatus = 429
  })

  expect((await api(page, 'GET', '/api/account/sponsorships')).status).toBe(502)
  expect((await api(page, 'GET', '/api/_auth/session')).json.user.login).toBe('alice')

  server.updateWorld((world) => {
    delete world.refreshStatus
  })
  expect((await api(page, 'GET', '/api/account/sponsorships')).status).toBe(200)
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

test('refreshing the token does not move the session end', async ({ page, context }) => {
  refreshable({ tokenExpirySeconds: 30 })
  await signInQuietly(page, 'erin')
  const before = (await context.cookies()).find(cookie => cookie.name === 'nuxt-auth-session')!

  await page.waitForTimeout(3000)
  expect((await api(page, 'GET', '/api/account/sponsorships')).status).toBe(200)

  const after = (await context.cookies()).find(cookie => cookie.name === 'nuxt-auth-session')!
  expect(after.value).not.toBe(before.value)
  expect(after.expires).toBeGreaterThanOrEqual(before.expires - 2)
  expect(after.expires).toBeLessThan(before.expires + 2)
})
