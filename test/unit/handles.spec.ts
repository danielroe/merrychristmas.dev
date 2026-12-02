import { describe, expect, it } from 'vitest'
import './database-timeout'
import { recipientHandles } from '../../server/database/schema'
import { createPgliteDatabase } from '../../server/utils/database'
import { getGift, listAccountGifts, listGifts } from '../../server/utils/gifts'
import { createGitHubClient } from '../../server/utils/github'
import { handlesFor, refreshRecipientHandles } from '../../server/utils/handles'
import { hangOrnament } from '../../server/utils/ornaments'
import { listAccountSponsorships, placePresents } from '../../server/utils/presents'
import { createFakeFetch } from '../fixtures/github/fake-github'
import { createWorld, NOW } from '../fixtures/github/world'

const SECRET = 'handles-test-secret-that-is-long-enough'
const ALICE = { id: 1001, login: 'alice', type: 'User' as const, avatarUrl: 'https://avatars.githubusercontent.com/u/1001?v=4' }
const DAY = 24 * 60 * 60 * 1000
const at = (now: Date) => ({ now: () => now, random: () => 0.5 })

function socialQueries(fetch: typeof globalThis.fetch, log: string[], fail?: (query: string) => Response | Promise<Response> | null): typeof globalThis.fetch {
  return async (input, init) => {
    const request = new Request(input, init)
    if (request.url === 'https://api.github.com/graphql') {
      const { query } = await request.clone().json() as { query: string }
      if (query.includes('socialAccounts')) {
        log.push(query)
        const failure = fail?.(query)
        if (failure) return failure
      }
    }
    return fetch(input, init)
  }
}

describe('recipient handles', () => {
  it('are looked up when presents are placed, validated, and returned with the public gift only', async () => {
    const db = await createPgliteDatabase()
    const log: string[] = []
    const github = createGitHubClient('gho_alice', { fetch: socialQueries(createFakeFetch(createWorld()), log) })
    const listed = await listAccountSponsorships(db, github, SECRET, ALICE)
    await placePresents(db, github, SECRET, ALICE, listed.map(s => ({ id: s.id, anonymous: s.isPrivate })), at(NOW))
    expect(log).toHaveLength(1)

    const stored = new Map((await db.select().from(recipientHandles)).map(row => [row.accountId, row]))
    expect(stored.get(2001)).toMatchObject({ bluesky: 'maintainer-one.bsky.social', x: 'maintainer_one' })
    expect(stored.get(2002)).toMatchObject({ bluesky: null, x: 'two_x' })
    expect(stored.get(3001)).toMatchObject({ bluesky: null, x: 'tinyorg', sponsorsListing: true })
    expect(stored.get(2001)).toMatchObject({ sponsorsListing: true })

    const gifts = await listAccountGifts(db, ALICE.id, NOW)
    const toOne = gifts.find(g => g.to.login === 'maintainer-one')!
    expect(await getGift(db, toOne.id, NOW)).toMatchObject({ to: { login: 'maintainer-one', bluesky: 'maintainer-one.bsky.social', x: 'maintainer_one' } })
    expect(JSON.stringify(await getGift(db, toOne.id, NOW))).not.toMatch(/"from":\{[^}]*(bluesky|"x")/)
    expect(JSON.stringify(gifts)).not.toMatch(/bsky|maintainer_one/)
  })

  it('are looked up when an ornament is hung, and again only once they are a week old', async () => {
    const db = await createPgliteDatabase()
    const log: string[] = []
    const github = createGitHubClient('gho_alice', { fetch: socialQueries(createFakeFetch(createWorld()), log) })
    const { id } = await hangOrnament(db, github, SECRET, ALICE, { to: 'maintainer-one', message: 'thanks', anonymous: false }, at(NOW))
    expect(log).toHaveLength(1)
    expect(log[0]).toContain('hasSponsorsListing')
    expect(await getGift(db, id, NOW)).toMatchObject({ to: { login: 'maintainer-one', hasSponsorsListing: true } })
    const helper = await hangOrnament(db, github, SECRET, ALICE, { to: 'helper', message: 'thanks', anonymous: false }, at(NOW))
    expect((await getGift(db, helper.id, NOW))!.to).toMatchObject({ login: 'helper', hasSponsorsListing: false })
    const listed = await listGifts(db, { limit: 10 }, NOW)
    expect(JSON.stringify(listed)).not.toContain('hasSponsorsListing')
    log.length = 1
    await refreshRecipientHandles(db, github, [{ id: 2001, login: 'maintainer-one' }], new Date(NOW.getTime() + 6 * DAY))
    expect(log).toHaveLength(1)
    await refreshRecipientHandles(db, github, [{ id: 2001, login: 'maintainer-one' }], new Date(NOW.getTime() + 8 * DAY))
    expect(log).toHaveLength(2)
  })

  it('are not used once they are too old to trust', async () => {
    const db = await createPgliteDatabase()
    const github = createGitHubClient('gho_alice', { fetch: createFakeFetch(createWorld()) })
    await refreshRecipientHandles(db, github, [{ id: 2001, login: 'maintainer-one' }], NOW)
    expect((await handlesFor(db, [2001], new Date(NOW.getTime() + 29 * DAY))).get(2001)).toEqual({ bluesky: 'maintainer-one.bsky.social', x: 'maintainer_one', hasSponsorsListing: true })
    expect((await handlesFor(db, [2001], new Date(NOW.getTime() + 31 * DAY))).get(2001)).toBeUndefined()
  })

  it('are not stored for an account whose login now belongs to someone else', async () => {
    const db = await createPgliteDatabase()
    const github = createGitHubClient('gho_alice', { fetch: createFakeFetch(createWorld()) })
    await refreshRecipientHandles(db, github, [{ id: 9999, login: 'maintainer-one' }], NOW)
    expect(await db.select().from(recipientHandles)).toEqual([])
  })

  it.each([
    ['a GraphQL error', () => new Response(JSON.stringify({ data: null, errors: [{ type: 'INTERNAL', message: 'Something went wrong' }] }), { headers: { 'content-type': 'application/json' } })],
    ['a server error', () => new Response('oops', { status: 502 })],
    ['a rate limit', () => new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0' } })],
    ['a network failure', () => Promise.reject(new TypeError('fetch failed'))],
    ['a malformed body', () => new Response('{"data":{"a0":{"databaseId":2001,"twitterUsername":{"evil":1},"socialAccounts":"x"}}}', { headers: { 'content-type': 'application/json' } })],
  ])('never stop a gift being placed when the lookup fails with %s', async (_, failure) => {
    const db = await createPgliteDatabase()
    const log: string[] = []
    const github = createGitHubClient('gho_alice', { fetch: socialQueries(createFakeFetch(createWorld()), log, failure as () => Response) })
    const listed = await listAccountSponsorships(db, github, SECRET, ALICE)
    const result = await placePresents(db, github, SECRET, ALICE, listed.map(s => ({ id: s.id, anonymous: false })), at(NOW))
    expect(result.placed).toHaveLength(3)
    const { id } = await hangOrnament(db, github, SECRET, ALICE, { to: 'helper', message: 'thanks', anonymous: false }, at(NOW))
    expect(id).toMatch(/^[0-9a-f]{20}$/)
    expect(log).toHaveLength(_ === 'a rate limit' ? 1 : 2)
    const rows = await db.select().from(recipientHandles)
    expect(rows.every(row => row.bluesky === null && row.x === null)).toBe(true)
  })
})
