import { expect, test } from '@nuxt/test-utils/playwright'
import { api, fakeGitHubServer, signIn } from './support/fake-github'

const server = fakeGitHubServer('sponsorship-lookup')
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

const lookup = (login: string, type = 'User') => `/api/account/sponsorships/${login}?type=${type}`

/** The GitHub lookups of one sponsorship made since the `from`th request. */
const lookups = (from = 0) => server.requests().slice(from).flatMap(request => request.query?.includes('sponsorshipForViewerAsSponsor') ? [request.query] : [])

test('answers 401 without a session', async ({ page }) => {
  const response = await api(page, 'GET', lookup('maintainer-one'))
  expect(response.status).toBe(401)
  expect(response.headers['cache-control']).toContain('no-store')
  expect(lookups()).toEqual([])
})

test('answers with the row the list gives for a user or an organisation, private or not, and null for none or an ended one', async ({ page }) => {
  await signIn(page, 'alice')
  const list = (await api(page, 'GET', '/api/account/sponsorships')).json as { recipientId: number }[]
  for (const [login, type, recipientId] of [['maintainer-one', 'User', 2001], ['tiny-org', 'Organization', 3001], ['maintainer-two', 'User', 2002]] as const) {
    const response = await api(page, 'GET', lookup(login, type))
    expect(response.status).toBe(200)
    expect(response.headers['cache-control']).toContain('no-store')
    expect(response.json).toEqual(list.find(s => s.recipientId === recipientId))
    expect(response.text).not.toMatch(/S_kwDO|MDExOlNwb25zb3JzaGlw/)
  }
  expect((await api(page, 'GET', lookup('maintainer-two'))).json).toMatchObject({ isPrivate: true })
  for (const login of ['maint-001', 'helper']) {
    const response = await api(page, 'GET', lookup(login))
    expect(response.status, login).toBe(200)
    expect(response.text, login).toBe('null')
  }
})

test('answers 404 when GitHub has no account by that login or type, naming no login back', async ({ page }) => {
  await signIn(page, 'alice')
  for (const [login, type] of [['no-such-person', 'User'], ['tiny-org', 'User'], ['maintainer-one', 'Organization']]) {
    const response = await api(page, 'GET', lookup(login!, type))
    expect(response.status, `${login} as ${type}`).toBe(404)
    expect(response.headers['cache-control']).toContain('no-store')
    expect(response.text, `${login} as ${type}`).not.toContain(login)
  }
})

test('refuses a login or type that is not valid before calling GitHub', async ({ page }) => {
  await signIn(page, 'bob')
  const before = server.requests().length
  for (const path of [
    lookup('a_b'),
    lookup('-ab'),
    lookup('a'.repeat(40)),
    lookup('a%2Fb'),
    lookup('%22%29%7Bviewer%7D'),
    lookup('maintainer-one', 'Bot'),
    lookup('maintainer-one', 'User&type=Organization'),
    '/api/account/sponsorships/maintainer-one',
  ]) {
    const response = await api(page, 'GET', path)
    expect(response.status, path).toBe(400)
    expect(response.text, path).not.toContain('viewer')
  }
  expect(lookups(before)).toEqual([])
})

test('passes the login to GitHub as a variable, never in the query', async ({ page }) => {
  await signIn(page, 'carol')
  const before = server.requests().length
  await api(page, 'GET', lookup('Tiny-Org', 'Organization'))
  const queries = lookups(before)
  expect(queries).toHaveLength(1)
  expect(queries[0]).toContain('organization(login: $login)')
  expect(queries[0]).not.toMatch(/tiny-org/i)
  expect(queries[0]).not.toMatch(/\btier\b/)
})

test('refuses a present whose recipient is not valid', async ({ page }) => {
  await signIn(page, 'carol')
  const id = '0123456789abcdef0123'
  for (const to of [
    'tiny-org',
    { login: 'tiny-org', type: 'Organization' },
    { id: 3001, login: 'tiny_org', type: 'Organization' },
    { id: 3001, login: 'tiny-org', type: 'Bot' },
    { id: '3001', login: 'tiny-org', type: 'Organization' },
    { id: 0, login: 'tiny-org', type: 'Organization' },
    null,
  ]) {
    expect((await api(page, 'POST', '/api/account/presents', { presents: [{ id, to, anonymous: false }] })).status, JSON.stringify(to)).toBe(400)
  }
})

test('counts each lookup in the same bucket as the list', async ({ page }) => {
  await signIn(page, 'dave')
  const statuses: number[] = []
  for (let i = 0; i < 70; i++) {
    const response = await api(page, 'GET', lookup('maint-001'))
    statuses.push(response.status)
    if (response.status === 429) {
      expect(Number(response.headers['retry-after'])).toBeGreaterThan(0)
      break
    }
  }
  expect(statuses.slice(0, -1).every(status => status === 200)).toBe(true)
  expect(statuses.length - 1).toBeGreaterThan(50)
  expect(statuses.length - 1).toBeLessThanOrEqual(60)
  expect((await api(page, 'GET', '/api/account/sponsorships')).status).toBe(429)
})
