import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page } from '@playwright/test'
import { api, fakeGitHubServer, signIn } from './support/fake-github'

const server = fakeGitHubServer('arrivals')
test.use({ nuxt: server.nuxt })

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const MAINTAINER_ONE = 2001

test.beforeEach(async ({ page }) => {
  // The toast closes itself after a few seconds, which a slow page load could outlast.
  await page.addInitScript(() => {
    window.__ARRIVALS_SHOWN_MS__ = 600_000
  })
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
  // Checked now that the first visit stored what it saw, so no page of this visit checks again.
  await leaveForAWhile(page, MAINTAINER_ONE)

  await signIn(page, 'alice')
  const ref = (await api(page, 'GET', '/api/account/sponsorships')).json.find((s: { to: { login: string } }) => s.to.login === 'maintainer-one').id
  expect((await api(page, 'POST', '/api/account/presents', { presents: [{ id: ref, anonymous: false }] })).json.placed).toEqual([ref])
  await signIn(page, 'bob')
  expect((await api(page, 'POST', '/api/account/ornaments', { to: 'maintainer-one', message: 'depend', anonymous: false })).status).toBe(201)
  await expect(page.getByText(/arrived for you since your last visit/)).toHaveCount(0)

  await signIn(page, 'maintainer-one')
  const toast = page.getByRole('status').filter({ hasText: '1 present and 1 ornament have arrived for you since your last visit.' })
  await expect(toast).toBeVisible({ timeout: 30_000 })
  await expect(toast.getByRole('link', { name: 'See them' })).toHaveAttribute('href', '/me#received-heading')
  await toast.getByRole('button', { name: 'Dismiss' }).click()
  await expect(page.getByText(/arrived for you since your last visit/)).toHaveCount(0)

  // The next visit after a while has nothing new to show.
  await leaveForAWhile(page, MAINTAINER_ONE)
  await page.reload()
  await expect.poll(() => checkedAgo(page, MAINTAINER_ONE), { timeout: 30_000 }).toBeLessThan(60_000)
  expect(await seenBy(page, MAINTAINER_ONE)).toHaveLength(2)
  await expect(page.getByText(/arrived for you since your last visit/)).toHaveCount(0)
})

/** How long ago the toast last checked for an account. */
async function checkedAgo(page: Page, account: number): Promise<number> {
  return await page.evaluate(key => Date.now() - JSON.parse(localStorage.getItem(key)!).checkedAt, `merrychristmas:received-seen:${account}`)
}
