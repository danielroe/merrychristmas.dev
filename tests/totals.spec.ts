import { expect, test } from '@nuxt/test-utils/playwright'
import { api, fakeGitHubServer, signIn } from './support/fake-github'

const server = fakeGitHubServer('totals', { NUXT_TOTALS_ACCOUNT_IDS: '1002, 9999' })
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

const PRICES = /104729|130363|271828|1,047\.29|1,303\.63|2,718\.28|2,350\.92/
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\/(avatars\.githubusercontent\.com|github\.com)\//, route => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
})

test('the totals are a 404 signed out, like a route that does not exist', async ({ page }) => {
  const totals = await api(page, 'GET', '/api/account/totals')
  const missing = await api(page, 'GET', '/api/account/no-such-route')
  expect(totals.status).toBe(404)
  expect(missing.status).toBe(404)
  expect(totals.headers['cache-control']).toBe('private, no-store')
  expect(totals.text).not.toMatch(/total|allow/i)
})

test('an account that is not on the allowlist gets a 404, and no amount reaches it while placing', async ({ page }) => {
  const bodies: string[] = []
  page.on('response', async (response) => {
    if (/json|html/.test(response.headers()['content-type'] ?? '')) {
      bodies.push(await response.text().catch(() => ''))
    }
  })
  await signIn(page, 'alice')
  expect((await api(page, 'GET', '/api/account/totals')).status).toBe(404)
  const sponsorships = await api(page, 'GET', '/api/account/sponsorships')
  const placed = await api(page, 'POST', '/api/account/presents', { presents: sponsorships.json.map((s: { id: string }, i: number) => ({ id: s.id, anonymous: i === 0 })) })
  expect(placed.json.placed).toHaveLength(3)
  expect((await api(page, 'GET', '/api/account/totals')).status).toBe(404)
  await page.goto('/me')
  await expect(page.getByRole('heading', { level: 2, name: 'Your presents' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Totals' })).toHaveCount(0)

  for (const text of [...bodies, sponsorships.text, placed.text, (await api(page, 'GET', '/api/account/gifts')).text, await page.content()]) {
    expect(text).not.toMatch(PRICES)
  }
})

test('an account on the allowlist reads the totals on its page, and from a private route', async ({ page }) => {
  await signIn(page, 'bob')
  const totals = await api(page, 'GET', '/api/account/totals')
  expect(totals.status).toBe(200)
  expect(totals.headers['cache-control']).toBe('private, no-store')
  expect(totals.json).toEqual({
    christmas: {
      monthly: { count: 1, cents: 130363, unpriced: 0 },
      oneTime: { count: 0, cents: 0, unpriced: 0 },
    },
    all: {
      monthly: { count: 3, cents: 235092, unpriced: 1 },
      oneTime: { count: 0, cents: 0, unpriced: 0 },
    },
  })

  await page.goto('/me')
  const section = page.getByRole('region', { name: 'Totals' })
  const allMonthly = section.locator('[aria-labelledby="totals-all"] > div').filter({ hasText: 'Monthly' }).getByRole('definition')
  const newMonthly = section.locator('[aria-labelledby="totals-christmas"] > div').filter({ hasText: 'Monthly' }).getByRole('definition')
  const allOneTime = section.locator('[aria-labelledby="totals-all"] > div').filter({ hasText: 'One-time' }).getByRole('definition')
  await expect(section.getByRole('heading', { level: 3 })).toHaveText(['New this Christmas', 'Everything under the tree'])
  await expect(allMonthly).toHaveText(/^\s*\$2,350\.92\s*3 sponsorships\s*1 without an amount\s*$/)
  await expect(newMonthly).toHaveText(/^\s*\$1,303\.63\s*1 sponsorship\s*$/)
  await expect(allOneTime).toHaveText(/^\s*\$0\.00\s*0 sponsorships\s*$/)

  const sponsorships = await api(page, 'GET', '/api/account/sponsorships')
  await api(page, 'POST', '/api/account/presents', { presents: [{ id: sponsorships.json[0].id, anonymous: false }] })
  expect((await api(page, 'GET', '/api/account/totals')).json.all.oneTime).toEqual({ count: 1, cents: 271828, unpriced: 0 })
  await page.reload()
  await expect(allOneTime).toHaveText(/^\s*\$2,718\.28\s*1 sponsorship\s*$/)
})

test('server logs never hold an amount', async ({ _nuxtHooks }) => {
  const logs = (_nuxtHooks as { ctx: { serverLogs: string[] } }).ctx.serverLogs.join('\n')
  expect(logs).toContain('Listening')
  expect(logs).not.toMatch(PRICES)
})
