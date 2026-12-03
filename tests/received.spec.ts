import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@nuxt/test-utils/playwright'
import { api, fakeGitHubServer, signIn } from './support/fake-github'

const server = fakeGitHubServer('received')
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\/(avatars\.githubusercontent\.com|github\.com)\//, route => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
})

test('requires a session and is never cached', async ({ page }) => {
  expect((await api(page, 'GET', '/api/account/received')).status).toBe(401)
  await signIn(page, 'carol')
  const response = await api(page, 'GET', '/api/account/received')
  expect(response.status).toBe(200)
  expect(response.headers['cache-control']).toBe('private, no-store')
  expect(response.json).toEqual({ summary: { presents: 0, ornaments: 0 }, gifts: [], optedOut: false })
})

test('returns the public gifts for the signed-in account only, without pending anonymous ones', async ({ page }) => {
  await signIn(page, 'alice')
  const ref = (await api(page, 'GET', '/api/account/sponsorships')).json.find((s: { to: { login: string } }) => s.to.login === 'maintainer-one').id
  expect((await api(page, 'POST', '/api/account/presents', { presents: [{ id: ref, anonymous: false }] })).json.placed).toEqual([ref])

  await signIn(page, 'bob')
  expect((await api(page, 'POST', '/api/account/ornaments', { to: 'maintainer-one', message: 'depend', anonymous: false })).status).toBe(201)
  expect((await api(page, 'POST', '/api/account/ornaments', { to: 'maintainer-two', message: 'thanks', anonymous: true })).status).toBe(201)
  expect((await api(page, 'GET', '/api/account/received')).json.gifts).toEqual([])

  await signIn(page, 'maintainer-one')
  const received = await api(page, 'GET', '/api/account/received')
  expect(received.json.summary).toEqual({ presents: 1, ornaments: 1 })
  expect(received.json.gifts.map((g: { kind: string, from: { login: string } }) => [g.kind, g.from.login]).sort()).toEqual([['ornament', 'bob'], ['present', 'alice']])

  await signIn(page, 'alice')
  expect((await api(page, 'GET', '/api/account/received')).json).toEqual({ summary: { presents: 0, ornaments: 0 }, gifts: [], optedOut: false })
})

test('shows the gifts for you on the account page, above your own gifts', async ({ page }) => {
  await signIn(page, 'maintainer-one')
  const section = page.getByRole('region', { name: 'Gifts for you' })
  await expect(section.getByText('1 present and 1 ornament for you so far.')).toBeVisible({ timeout: 30_000 })
  await expect(section.getByRole('link', { name: 'Share your page' })).toHaveAttribute('href', '/to/maintainer-one')
  await expect(section).not.toContainText('organisations')

  const present = section.getByRole('listitem').filter({ hasText: 'Present for maintainer-one' })
  await expect(present).toContainText('Sponsoring since 2022')
  await expect(present.getByRole('heading', { level: 3, name: 'Present for maintainer-one' })).toBeVisible()
  const received = (await api(page, 'GET', '/api/account/received')).json.gifts as { id: string, kind: string }[]
  const presentId = received.find(g => g.kind === 'present')!.id
  await expect(present.getByRole('link', { name: 'View it: Present for maintainer-one' })).toHaveAttribute('href', `/gift/${presentId}`)
  await expect(present.getByRole('link', { name: 'Show it on the tree: Present for maintainer-one' })).toHaveAttribute('href', `/?gift=${presentId}`)
  await expect(section.getByRole('listitem').filter({ hasText: 'Ornament for maintainer-one' })).toContainText('I depend on your work every day.')

  const headings = await page.getByRole('heading', { level: 2 }).allTextContents()
  expect(headings.map(h => h.trim())).toEqual(['Gifts for you', 'Your ornaments', 'Your presents'])

  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).options({ rules: { 'label-content-name-mismatch': { enabled: true } } }).analyze()
  expect(results.violations.map(v => v.id)).toEqual([])
})

test('says plainly when nothing has been placed for you', async ({ page }) => {
  await signIn(page, 'carol')
  await expect(page.getByRole('region', { name: 'Gifts for you' }).getByText('Nothing has been placed for you yet.')).toBeVisible({ timeout: 30_000 })
})

test('a gift the sender removes or makes anonymous disappears at once', async ({ page }) => {
  await signIn(page, 'alice')
  const present = (await api(page, 'GET', '/api/account/gifts')).json.find((g: { to: { login: string } }) => g.to.login === 'maintainer-one')
  expect((await api(page, 'PATCH', `/api/account/gifts/${present.id}`, { anonymous: true })).json.pending).toBe(true)

  await signIn(page, 'maintainer-one')
  const received = await api(page, 'GET', '/api/account/received')
  expect(received.json.summary).toEqual({ presents: 0, ornaments: 1 })
  expect(received.text).not.toContain('alice')

  await signIn(page, 'bob')
  const ornament = (await api(page, 'GET', '/api/account/gifts')).json.find((g: { to: { login: string } }) => g.to.login === 'maintainer-one')
  expect((await api(page, 'DELETE', `/api/account/gifts/${ornament.id}`)).status).toBe(204)

  await signIn(page, 'maintainer-one')
  expect((await api(page, 'GET', '/api/account/received')).json).toEqual({ summary: { presents: 0, ornaments: 0 }, gifts: [], optedOut: false })
})

test('the recipient removes a gift, and the same sender cannot place it again', async ({ page }) => {
  await signIn(page, 'bob')
  const ref = (await api(page, 'GET', '/api/account/sponsorships')).json[0].id
  expect((await api(page, 'POST', '/api/account/presents', { presents: [{ id: ref, anonymous: false }] })).json.placed).toEqual([ref])
  await signIn(page, 'carol')
  expect((await api(page, 'POST', '/api/account/ornaments', { to: 'maintainer-one', message: 'merry', anonymous: false })).status).toBe(201)
  const carolOrnament = (await api(page, 'GET', '/api/account/gifts')).json[0].id

  await signIn(page, 'maintainer-one')
  const section = page.getByRole('region', { name: 'Gifts for you' })
  const present = section.getByRole('listitem').filter({ hasText: 'Present for maintainer-one' })
  await present.getByRole('button', { name: 'Remove the present for maintainer-one' }).click({ timeout: 30_000 })
  const confirm = present.getByRole('button', { name: 'Yes, remove it' })
  await expect(confirm).toBeFocused()
  await expect(confirm).toHaveAccessibleDescription('Remove the present for maintainer-one from the tree? It cannot be placed for you again by the same person.')
  await confirm.click()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText('Removed from the tree. The same person cannot place it for you again.')
  await expect(section.getByRole('heading', { level: 2, name: 'Gifts for you' })).toBeFocused()
  await expect(present).toHaveCount(0)
  expect((await api(page, 'GET', `/api/gifts/${ref}`)).status).toBe(404)

  await signIn(page, 'bob')
  expect((await api(page, 'DELETE', `/api/account/received/${carolOrnament}`)).status).toBe(404)
  const row = page.getByRole('region', { name: 'Your presents' }).locator('.items > li').filter({ hasText: 'maintainer-one' })
  await expect(row).toContainText('maintainer-one removed this present from the tree, so it cannot be placed again.', { timeout: 30_000 })
  await expect(row.getByRole('button', { name: /Place under the tree/ })).toHaveCount(0)
  for (const anonymous of [false, true]) {
    expect((await api(page, 'POST', '/api/account/presents', { presents: [{ id: ref, anonymous }] })).json).toMatchObject({ placed: [], declined: [ref] })
  }

  await signIn(page, 'maintainer-one')
  expect((await api(page, 'GET', '/api/account/received')).json.gifts.map((g: { id: string }) => g.id)).toEqual([carolOrnament])
})

test('No gifts for me removes every gift, pending ones included, and refuses new ones until it is off', async ({ page }) => {
  await signIn(page, 'maintainer-one')
  const section = page.getByRole('region', { name: 'Gifts for you' })
  const toggle = section.getByRole('switch', { name: 'No gifts for me' })
  await expect(toggle).toHaveAccessibleDescription('Removes every gift for you and refuses new ones.')
  await toggle.click()
  const confirm = section.getByRole('button', { name: 'Yes, remove them' })
  await expect(confirm).toBeFocused()
  await section.getByRole('button', { name: 'Keep them' }).click()
  await expect(toggle).toBeFocused()
  await expect(toggle).not.toBeChecked()
  await toggle.click()
  await section.getByRole('button', { name: 'Yes, remove them' }).click()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText('Gifts are off. Every gift for you has been removed.')
  await expect(toggle).toBeChecked()
  await expect(section).toContainText('You have turned gifts off.')
  expect((await api(page, 'GET', '/api/account/received')).json).toEqual({ summary: { presents: 0, ornaments: 0 }, gifts: [], optedOut: true })

  await signIn(page, 'alice')
  expect((await api(page, 'GET', '/api/account/gifts')).json.filter((g: { to: { login: string } }) => g.to.login === 'maintainer-one')).toEqual([])
  const ref = (await api(page, 'GET', '/api/account/sponsorships')).json.find((s: { to: { login: string } }) => s.to.login === 'maintainer-one').id
  expect((await api(page, 'POST', '/api/account/presents', { presents: [{ id: ref, anonymous: false }] })).json).toMatchObject({ placed: [], optedOut: [ref] })
  await signIn(page, 'carol')
  expect((await api(page, 'GET', '/api/account/gifts')).json).toEqual([])
  const refused = await api(page, 'POST', '/api/account/ornaments', { to: 'maintainer-one', message: 'thanks', anonymous: false })
  expect(refused.status).toBe(403)
  expect(refused.json.message).toBe('maintainer-one does not take gifts on this tree.')

  await signIn(page, 'maintainer-one')
  await toggle.uncheck({ timeout: 30_000 })
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText('Gifts are on again.')
  await signIn(page, 'carol')
  expect((await api(page, 'POST', '/api/account/ornaments', { to: 'maintainer-one', message: 'thanks', anonymous: false })).status).toBe(201)
})

test('removing gifts and turning them off count towards the mutation limit', async ({ page }) => {
  await signIn(page, 'dave')
  const statuses: number[] = []
  for (let i = 0; i < 31; i++) {
    statuses.push((await api(page, i % 2 ? 'PUT' : 'DELETE', i % 2 ? '/api/account/opt-out' : '/api/account/received/0123456789abcdef0123', i % 2 ? { optedOut: false } : undefined)).status)
  }
  expect(statuses.slice(0, 30).every(status => status === 200 || status === 404)).toBe(true)
  expect(statuses[30]).toBe(429)
})

test('server logs name no sender of an anonymous gift', async ({ _nuxtHooks }) => {
  const logs = (_nuxtHooks as { ctx: { serverLogs: string[] } }).ctx.serverLogs.join('\n')
  expect(logs).toContain('Listening')
  expect(logs).not.toContain('alice')
  expect(logs).not.toContain('bob')
})
