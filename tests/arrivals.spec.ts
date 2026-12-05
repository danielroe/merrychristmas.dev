import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page } from '@playwright/test'
import { api, fakeGitHubServer, signIn } from './support/fake-github'

const server = fakeGitHubServer('arrivals')
test.use({ nuxt: server.nuxt })

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const MAINTAINER_ONE = 2001

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\/(avatars\.githubusercontent\.com|github\.com)\//, route => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
})

/** The gift IDs the toast stored for an account on its last visit. */
async function seenBy(page: Page, account: number): Promise<string[] | null> {
  return await page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null')?.seen ?? null, `merrychristmas:received-seen:${account}`)
}

/** Moves an account's last check back an hour, as if the visitor left and came back. */
async function leaveForAWhile(page: Page, account: number) {
  await page.evaluate((key) => {
    const visit = JSON.parse(localStorage.getItem(key)!)
    localStorage.setItem(key, JSON.stringify({ ...visit, checkedAt: visit.checkedAt - 60 * 60_000 }))
  }, `merrychristmas:received-seen:${account}`)
}

test('tells a returning recipient what arrived for them since their last visit', async ({ page }) => {
  await signIn(page, 'maintainer-one')
  await expect.poll(() => seenBy(page, MAINTAINER_ONE), { timeout: 30_000 }).toEqual([])
  await expect(page.getByText(/arrived for you since your last visit/)).toHaveCount(0)

  await signIn(page, 'alice')
  const ref = (await api(page, 'GET', '/api/account/sponsorships')).json.find((s: { to: { login: string } }) => s.to.login === 'maintainer-one').id
  expect((await api(page, 'POST', '/api/account/presents', { presents: [{ id: ref, anonymous: false }] })).json.placed).toEqual([ref])
  await signIn(page, 'bob')
  expect((await api(page, 'POST', '/api/account/ornaments', { to: 'maintainer-one', message: 'depend', anonymous: false })).status).toBe(201)
  await expect(page.getByText(/arrived for you since your last visit/)).toHaveCount(0)

  // Coming straight back reads nothing, so the toast waits for a visit after a while.
  await signIn(page, 'maintainer-one')
  await expect.poll(() => seenBy(page, MAINTAINER_ONE)).toEqual([])
  await leaveForAWhile(page, MAINTAINER_ONE)
  await page.reload()
  const toast = page.getByRole('status').filter({ hasText: '1 present and 1 ornament have arrived for you since your last visit.' })
  await expect(toast).toBeVisible({ timeout: 30_000 })
  await expect(toast.getByRole('link', { name: 'See them' })).toHaveAttribute('href', '/me#received-heading')
  await toast.getByRole('button', { name: 'Dismiss' }).click()
  await expect(page.getByText(/arrived for you since your last visit/)).toHaveCount(0)

  await leaveForAWhile(page, MAINTAINER_ONE)
  await page.reload()
  await expect.poll(() => seenBy(page, MAINTAINER_ONE)).toHaveLength(2)
  await expect(page.getByText(/arrived for you since your last visit/)).toHaveCount(0)
})
