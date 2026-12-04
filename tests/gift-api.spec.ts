import { createHmac } from 'node:crypto'
import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page } from '@playwright/test'
import { api, fakeGitHubServer, GIFT_ID_SECRET, signIn } from './support/fake-github'

const server = fakeGitHubServer('gifts')
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

function hmac(message: string) {
  return createHmac('sha256', GIFT_ID_SECRET).update(message).digest('hex')
}

function giftId(kind: string, mode: 'open' | 'anonymous', sourceKey: string) {
  return hmac(`gift:${kind}:${mode}:${hmac(`source:${kind}:${sourceKey}`)}`).slice(0, 20)
}

const ALICE_TO_ONE = giftId('present', 'open', 'S_kwDOAliceOne01')
const ALICE_TO_ORG = giftId('present', 'open', 'MDExOlNwb25zb3JzaGlwMTAwMjAwMQ==')
const ALICE_SECRET = giftId('present', 'open', 'S_kwDOAliceSecr1')
const ALICE_PAST = giftId('present', 'open', 'S_kwDOAlicePast1')
const BOB_TO_ONE = giftId('present', 'open', 'S_kwDOBobOne0001')
const BOB_ORNAMENT = giftId('ornament', 'open', '1002:2001')
const NODE_ID = /S_kwDO|MDExOl/
const GIFT_ID = /^[0-9a-f]{20}$/
const TODAY = `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`

let aliceToOrgAnonymous = ''
let aliceSecretAnonymous = ''
let bobOrgOrnament = ''

async function publicIds(page: Page) {
  const tree = await api(page, 'GET', '/api/tree')
  const list = await api(page, 'GET', '/api/gifts?limit=100')
  return { tree: tree.json, ids: [...tree.json.presents, ...tree.json.ornaments].sort(), listIds: list.json.items.map((g: { id: string }) => g.id).sort() }
}

test('lists active sponsorships by reference, without node IDs, tiers or amounts', async ({ page }) => {
  await signIn(page, 'alice')
  const { status, json, text } = await api(page, 'GET', '/api/account/sponsorships')
  expect(status).toBe(200)
  expect(text).not.toMatch(NODE_ID)
  expect(text).not.toMatch(/tier|amount|cents/i)
  expect(json).toEqual([
    { id: ALICE_TO_ONE, to: { login: 'maintainer-one', type: 'User', avatarUrl: expect.any(String) }, recipientId: 2001, since: 2022, isNew: false, isOneTimePayment: false, isPrivate: false, placed: false, giftId: null, anonymous: false, pending: false, declined: false },
    { id: ALICE_TO_ORG, to: { login: 'tiny-org', type: 'Organization', avatarUrl: expect.any(String) }, recipientId: 3001, since: 2026, isNew: true, isOneTimePayment: false, isPrivate: false, placed: false, giftId: null, anonymous: false, pending: false, declined: false },
    { id: ALICE_SECRET, to: { login: 'maintainer-two', type: 'User', avatarUrl: expect.any(String) }, recipientId: 2002, since: 2026, isNew: false, isOneTimePayment: false, isPrivate: true, placed: false, giftId: null, anonymous: false, pending: false, declined: false },
  ])
})

test('places only the signed-in user\'s own sponsorships, and private ones anonymously', async ({ page }) => {
  await signIn(page, 'alice')
  const result = await api(page, 'POST', '/api/account/presents', {
    presents: [
      { id: ALICE_TO_ONE, anonymous: false },
      { id: ALICE_TO_ORG, anonymous: true },
      { id: ALICE_SECRET, anonymous: false },
      { id: ALICE_PAST, anonymous: false },
      { id: BOB_TO_ONE, anonymous: false },
      { id: '0123456789abcdef0123', anonymous: false },
    ],
  })
  expect(result.status).toBe(200)
  expect(result.json).toEqual({
    placed: [ALICE_TO_ONE, ALICE_TO_ORG, ALICE_SECRET],
    alreadyPlaced: [],
    notFound: [ALICE_PAST, BOB_TO_ONE, '0123456789abcdef0123'],
    declined: [],
    optedOut: [],
  })

  const again = await api(page, 'POST', '/api/account/presents', { presents: [{ id: ALICE_TO_ONE, anonymous: true }] })
  expect(again.json).toEqual({ placed: [], alreadyPlaced: [ALICE_TO_ONE], notFound: [], declined: [], optedOut: [] })

  expect((await api(page, 'GET', `/api/gifts/${ALICE_TO_ONE}`)).json).toEqual({
    id: ALICE_TO_ONE,
    kind: 'present',
    placedAt: TODAY,
    anonymous: false,
    to: { login: 'maintainer-one', type: 'User', avatarUrl: expect.any(String), bluesky: 'maintainer-one.bsky.social', x: 'maintainer_one', hasSponsorsListing: true },
    from: { login: 'alice', type: 'User', avatarUrl: expect.any(String) },
    since: 2022,
    isNew: false,
  })

  const mine = await api(page, 'GET', '/api/account/gifts')
  expect(mine.json.map((g: { to: { login: string }, anonymous: boolean, pending: boolean }) => [g.to.login, g.anonymous, g.pending])).toEqual([
    ['maintainer-one', false, false],
    ['tiny-org', true, true],
    ['maintainer-two', true, true],
  ])
  const [open, org, secret] = mine.json.map((g: { id: string }) => g.id) as string[]
  expect(open).toBe(ALICE_TO_ONE)
  expect(org).toMatch(GIFT_ID)
  expect(org).not.toBe(ALICE_TO_ORG)
  expect(secret).toMatch(GIFT_ID)
  expect(secret).not.toBe(ALICE_SECRET)
  aliceToOrgAnonymous = org!
  aliceSecretAnonymous = secret!
  for (const gift of mine.json.filter((g: { pending: boolean }) => g.pending)) {
    const delay = Date.parse(gift.publishAt) - Date.now()
    expect(delay).toBeGreaterThan(55 * 60 * 1000)
    expect(delay).toBeLessThanOrEqual(6 * 60 * 60 * 1000)
  }
  const sponsorships = await api(page, 'GET', '/api/account/sponsorships')
  expect(sponsorships.json.map((s: { giftId: string | null, pending: boolean }) => [s.giftId, s.pending])).toEqual([[ALICE_TO_ONE, false], [null, true], [null, true]])
  expect(sponsorships.text).not.toContain(aliceToOrgAnonymous)
  expect(sponsorships.text).not.toContain(aliceSecretAnonymous)
})

test('a mixed open and anonymous batch shows only the open gift until the others publish', async ({ page }) => {
  const { tree, ids, listIds } = await publicIds(page)
  expect(ids).toEqual([ALICE_TO_ONE])
  expect(listIds).toEqual([ALICE_TO_ONE])
  expect(tree.stats).toEqual({ presents: 1, ornaments: 0, newThisChristmas: 0 })
  for (const id of [ALICE_TO_ORG, aliceToOrgAnonymous, ALICE_SECRET, aliceSecretAnonymous]) {
    const response = await api(page, 'GET', `/api/gifts/${id}`)
    expect(response.status, id).toBe(404)
    expect(response.json).toEqual((await api(page, 'GET', '/api/gifts/0123456789abcdef0123')).json)
  }

  const first = await api(page, 'GET', '/api/gifts?limit=1')
  expect(first.json.items.map((g: { placedAt: string }) => g.placedAt)).toEqual([TODAY])
  expect(first.json.position.nextCursor).toBeNull()
})

test('the tree is shared-cached for 15 seconds at most, never stale, and names nobody', async ({ page }) => {
  const tree = await api(page, 'GET', '/api/tree')
  expect(tree.text).not.toMatch(/alice|maintainer|tiny-org/)
  expect(tree.headers['cache-control']).toBe('public, max-age=0, must-revalidate, s-maxage=15')
})

test('the tree\'s stats alone match the tree\'s and are cached the same way', async ({ page }) => {
  const tree = await api(page, 'GET', '/api/tree')
  const stats = await api(page, 'GET', '/api/tree/stats')
  expect(stats.json).toEqual(tree.json.stats)
  expect(stats.headers['cache-control']).toBe('public, max-age=0, must-revalidate, s-maxage=15')
})

test('the home page keeps its early tree request, fetches the tree once on load and reads only the stats for its counts', async ({ page, goto }) => {
  const paths: string[] = []
  page.on('request', (request) => {
    const { pathname } = new URL(request.url())
    if (pathname === '/api/tree' || pathname === '/api/tree/stats') paths.push(pathname)
  })
  const response = await page.goto('/')
  expect(await response!.text()).toMatch(/<link rel="preload" as="fetch" href="\/api\/tree"/)
  await expect(page.getByRole('application', { name: /^Christmas tree with/ })).toHaveAccessibleName(/presents and/)
  await page.waitForLoadState('networkidle')
  expect(paths).toEqual(['/api/tree'])

  await goto('/privacy', { waitUntil: 'hydration' })
  paths.length = 0
  await page.getByRole('link', { name: 'merrychristmas.dev, home' }).click()
  await expect(page.getByRole('application', { name: /^Christmas tree with/ })).toHaveAccessibleName(/presents and/)
  await page.waitForLoadState('networkidle')
  expect(paths).toContain('/api/tree/stats')
  expect(paths).toContain('/api/tree')
})

test('the tree answers a refresh that finds nothing new with a 304 and no body', async ({ page }) => {
  const first = await page.request.get('/api/tree')
  const etag = first.headers().etag!
  expect(etag).toMatch(/^"[\w-]{32}"$/)
  for (const header of [etag, `W/${etag}`, `"other", ${etag}`]) {
    const again = await page.request.get('/api/tree', { headers: { 'if-none-match': header } })
    expect(again.status()).toBe(304)
    expect(await again.body()).toHaveLength(0)
    expect(again.headers().etag).toBe(etag)
    expect(again.headers()['cache-control']).toBe('public, max-age=0, must-revalidate, s-maxage=15')
  }
  const stale = await page.request.get('/api/tree', { headers: { 'if-none-match': '"something-else"' } })
  expect(stale.status()).toBe(200)
  expect(await stale.json()).toEqual(await first.json())
})

test('a browser fetching the tree again after a switch no longer sees the old ID', async ({ page }) => {
  await signIn(page, 'alice')
  const before = await api(page, 'GET', '/api/tree')
  expect(before.json.presents).toContain(ALICE_TO_ONE)

  expect((await api(page, 'PATCH', `/api/account/gifts/${ALICE_TO_ONE}`, { anonymous: true })).status).toBe(200)
  const after = await api(page, 'GET', '/api/tree')
  expect(after.json.presents).not.toContain(ALICE_TO_ONE)
  expect(after.json.stats.presents).toBe(before.json.stats.presents - 1)

  const anonymous = (await api(page, 'GET', '/api/account/gifts')).json.find((g: { to: { login: string } }) => g.to.login === 'maintainer-one')
  expect((await api(page, 'PATCH', `/api/account/gifts/${anonymous.id}`, { anonymous: false })).json.id).toBe(ALICE_TO_ONE)
  expect((await api(page, 'GET', '/api/tree')).json.presents).toContain(ALICE_TO_ONE)
})

test('switching modes changes the ID: the old one is gone at once, and the open one returns on switching back', async ({ page }) => {
  await signIn(page, 'alice')
  expect((await api(page, 'PATCH', `/api/account/gifts/${aliceSecretAnonymous}`, { anonymous: false })).status).toBe(409)

  const opened = await api(page, 'PATCH', `/api/account/gifts/${aliceToOrgAnonymous}`, { anonymous: false })
  expect(opened.json).toMatchObject({ id: ALICE_TO_ORG, anonymous: false, pending: false, publishAt: null })
  expect((await api(page, 'GET', `/api/gifts/${ALICE_TO_ORG}`)).json).toMatchObject({ anonymous: false, to: { login: 'tiny-org' } })
  expect((await api(page, 'GET', `/api/gifts/${aliceToOrgAnonymous}`)).status).toBe(404)

  const hidden = await api(page, 'PATCH', `/api/account/gifts/${ALICE_TO_ORG}`, { anonymous: true })
  expect(hidden.json).toMatchObject({ id: expect.stringMatching(GIFT_ID), anonymous: true, pending: true })
  expect([ALICE_TO_ORG, aliceToOrgAnonymous]).not.toContain(hidden.json.id)
  expect((await api(page, 'GET', `/api/gifts/${ALICE_TO_ORG}`)).status).toBe(404)
  expect((await api(page, 'GET', `/api/gifts/${hidden.json.id}`)).status).toBe(404)
  expect((await api(page, 'PATCH', `/api/account/gifts/${aliceToOrgAnonymous}`, { anonymous: false })).status).toBe(404)
  aliceToOrgAnonymous = hidden.json.id
  const { ids, listIds, tree } = await publicIds(page)
  expect(ids).not.toContain(ALICE_TO_ORG)
  expect(listIds).not.toContain(ALICE_TO_ORG)
  expect(tree.stats.presents).toBe(1)
  expect((await api(page, 'PATCH', `/api/account/gifts/${ALICE_TO_ORG}`, { anonymous: false })).status).toBe(404)
})

test('nobody can change or remove another user\'s gift', async ({ page }) => {
  await signIn(page, 'bob')
  expect((await api(page, 'PATCH', `/api/account/gifts/${ALICE_TO_ONE}`, { anonymous: true })).status).toBe(404)
  expect((await api(page, 'DELETE', `/api/account/gifts/${ALICE_TO_ONE}`)).status).toBe(404)
  expect((await api(page, 'DELETE', `/api/account/gifts/${aliceSecretAnonymous}`)).status).toBe(404)
  expect((await api(page, 'GET', '/api/account/gifts')).json).toEqual([])
  expect((await api(page, 'GET', `/api/gifts/${ALICE_TO_ONE}`)).json.anonymous).toBe(false)
})

test('hangs one ornament per sender and recipient, for users and organisations', async ({ page }) => {
  await signIn(page, 'bob')
  const hung = await api(page, 'POST', '/api/account/ornaments', { to: 'Maintainer-One', message: 'thanks', anonymous: false })
  expect(hung.status).toBe(201)
  expect(hung.json).toEqual({ id: BOB_ORNAMENT })

  const twice = await api(page, 'POST', '/api/account/ornaments', { to: 'maintainer-one', message: 'merry', anonymous: true })
  expect(twice.status).toBe(409)
  expect(twice.json.data).toEqual({ id: BOB_ORNAMENT })

  const org = await api(page, 'POST', '/api/account/ornaments', { to: 'tiny-org', message: 'depend', anonymous: true })
  expect(org.status).toBe(201)
  expect(org.json).toEqual({ id: expect.stringMatching(GIFT_ID) })
  expect(org.json.id).not.toBe(giftId('ornament', 'open', '1002:3001'))
  bobOrgOrnament = org.json.id
  expect((await api(page, 'GET', `/api/gifts/${bobOrgOrnament}`)).status).toBe(404)
  expect((await publicIds(page)).tree.stats.ornaments).toBe(1)

  expect((await api(page, 'GET', `/api/gifts/${hung.json.id}`)).json).toMatchObject({
    kind: 'ornament',
    anonymous: false,
    message: 'thanks',
    to: { login: 'maintainer-one', type: 'User' },
    from: { login: 'bob', type: 'User' },
  })
})

test('refuses ornaments with an unknown message, recipient or a bot, and for yourself', async ({ page }) => {
  await signIn(page, 'bob')
  expect((await api(page, 'POST', '/api/account/ornaments', { to: 'helper', message: 'free text', anonymous: false })).status).toBe(400)
  expect((await api(page, 'POST', '/api/account/ornaments', { to: 'helper', message: 'toString', anonymous: false })).status).toBe(400)
  expect((await api(page, 'POST', '/api/account/ornaments', { to: 'nobody-here', message: 'thanks', anonymous: false })).status).toBe(404)
  expect((await api(page, 'POST', '/api/account/ornaments', { to: 'renovate[bot]', message: 'thanks', anonymous: false })).status).toBe(400)
  expect((await api(page, 'POST', '/api/account/ornaments', { to: 'some-app', message: 'thanks', anonymous: false })).status).toBe(422)
  expect((await api(page, 'POST', '/api/account/ornaments', { to: 'renovate-bot', message: 'thanks', anonymous: false })).status).toBe(422)
  expect((await api(page, 'POST', '/api/account/ornaments', { to: 'bob', message: 'thanks', anonymous: false })).status).toBe(422)
  expect((await api(page, 'POST', '/api/account/ornaments', { to: '../users', message: 'thanks', anonymous: false })).status).toBe(400)
})

test('refuses a message of the sender\'s own while the site does not take them', async ({ page }) => {
  await signIn(page, 'bob')
  const refused = await api(page, 'POST', '/api/account/ornaments', { to: 'helper', customMessage: 'Thank you!', anonymous: false })
  expect(refused.status).toBe(403)
  expect(refused.json.message).toBe('Ornaments use one of the preset messages for now.')
  expect(server.requests().some(request => request.url.startsWith('https://ai-gateway.vercel.sh'))).toBe(false)
})

test('the gift list pages through public gifts, newest first, and never finds a pending gift', async ({ page }) => {
  await signIn(page, 'carol')
  await api(page, 'POST', '/api/account/ornaments', { to: 'helper', message: 'merry', anonymous: false })
  const all = await api(page, 'GET', '/api/gifts?limit=2')
  expect(all.json.items).toHaveLength(2)
  expect(all.json.position).toEqual({ previousCursor: null, nextCursor: all.json.items[1].id, page: 1, pages: 2 })
  const rest = await api(page, 'GET', `/api/gifts?limit=100&after=${all.json.position.nextCursor}`)
  const ids = [...all.json.items, ...rest.json.items].map((g: { id: string }) => g.id)
  expect(new Set(ids).size).toBe(ids.length)
  expect(ids).toHaveLength(3)
  expect(rest.json.position).toEqual({ previousCursor: rest.json.items[0].id, nextCursor: null, page: 2, pages: 2 })
  const back = await api(page, 'GET', `/api/gifts?limit=2&before=${rest.json.position.previousCursor}`)
  expect(back.json.items).toEqual(all.json.items)

  const ornaments = await api(page, 'GET', '/api/gifts?kind=ornament')
  expect(ornaments.json.items.every((g: { kind: string }) => g.kind === 'ornament')).toBe(true)

  expect((await api(page, 'GET', '/api/gifts?q=tiny')).json.items).toEqual([])
  expect((await api(page, 'GET', '/api/gifts?q=BOB')).json.items.map((g: { id: string }) => g.id)).toEqual([BOB_ORNAMENT])
  expect((await api(page, 'GET', '/api/gifts?q=maintainer-two')).json.items).toEqual([])
})

test('validates every query and route parameter', async ({ page }) => {
  for (const query of ['kind=tree', 'q=%25', 'q=a_b', `q=${'a'.repeat(40)}`, 'after=-1', 'after=abc', 'after=12', 'after=0123456789ABCDEF0123', 'before=abc', 'before=0123456789ABCDEF0123', 'limit=0', 'limit=101', 'limit=1&limit=2']) {
    const response = await api(page, 'GET', `/api/gifts?${query}`)
    expect(response.status, query).toBe(400)
  }
  for (const id of ['not-an-id', '0123456789ABCDEF0123', '0123456789abcdef012', `${ALICE_TO_ONE}0`, '0123456789abcdef0123']) {
    expect((await api(page, 'GET', `/api/gifts/${id}`)).status, id).toBe(404)
  }
})

test('the sender can remove their gift, pending or public', async ({ page }) => {
  await signIn(page, 'alice')
  expect((await api(page, 'DELETE', `/api/account/gifts/${ALICE_TO_ONE}`)).status).toBe(204)
  expect((await api(page, 'GET', `/api/gifts/${ALICE_TO_ONE}`)).status).toBe(404)
  expect((await api(page, 'DELETE', `/api/account/gifts/${aliceToOrgAnonymous}`)).status).toBe(204)
  const sponsorships = await api(page, 'GET', '/api/account/sponsorships')
  expect(sponsorships.json.filter((s: { placed: boolean }) => s.placed).map((s: { id: string }) => s.id)).toEqual([ALICE_SECRET])
})

test('no public route names the sender of an anonymous gift, the year it started or whether it is new', async ({ page }) => {
  const tree = await api(page, 'GET', '/api/tree')
  const list = await api(page, 'GET', '/api/gifts?limit=100')
  const single = [
    await api(page, 'GET', `/api/gifts/${aliceSecretAnonymous}`),
    await api(page, 'GET', `/api/gifts/${bobOrgOrnament}`),
  ]
  for (const body of [tree.text, list.text, ...single.map(r => r.text)]) {
    expect(body).not.toMatch(NODE_ID)
  }
  for (const response of single) {
    expect(response.text).not.toMatch(/alice|bob|since|isNew/)
  }
  for (const gift of list.json.items.filter((g: { anonymous: boolean }) => g.anonymous)) {
    expect(Object.keys(gift).sort()).toEqual(gift.kind === 'present' ? ['anonymous', 'id', 'kind', 'placedAt', 'to'] : ['anonymous', 'id', 'kind', 'message', 'placedAt', 'to'])
  }
})

test('the tree orders gifts by ID and the list by when they went public', async ({ page }) => {
  await signIn(page, 'dave')
  const refs = (await api(page, 'GET', '/api/account/sponsorships')).json.slice(0, 6).map((s: { id: string }) => s.id) as string[]
  const descending = [...refs].sort().reverse()
  const placed = await api(page, 'POST', '/api/account/presents', { presents: descending.map(id => ({ id, anonymous: false })) })
  expect(placed.json.placed).toEqual(descending)

  const tree = (await api(page, 'GET', '/api/tree')).json
  expect(tree.presents).toEqual([...tree.presents].sort())
  expect(tree.presents.filter((id: string) => refs.includes(id))).toEqual([...refs].sort())

  const items = (await api(page, 'GET', '/api/gifts?kind=present&limit=100')).json.items.map((g: { id: string }) => g.id)
  expect(items.filter((id: string) => refs.includes(id))).toEqual([...refs].sort().reverse())
})

test('hangs one ornament for an account whose activity reads as automation', async ({ page }) => {
  await signIn(page, 'bob')
  const hung = await api(page, 'POST', '/api/account/ornaments', { to: 'busy-script', message: 'thanks', anonymous: false })
  expect(hung.status).toBe(201)
  const twice = await api(page, 'POST', '/api/account/ornaments', { to: 'busy-script', message: 'merry', anonymous: false })
  expect(twice.status).toBe(409)
  expect(twice.json.data).toEqual({ id: hung.json.id })
})

test('outbound requests only reach GitHub and the npm registry', async () => {
  for (const request of server.requests()) {
    const url = new URL(request.url)
    expect(['https://api.github.com', 'https://registry.npmjs.org', 'https://github.com']).toContain(url.origin)
    if (url.origin === 'https://github.com') {
      expect(url.pathname).toBe('/login/oauth/access_token')
    }
  }
})
