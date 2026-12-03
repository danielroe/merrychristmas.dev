import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import './database-timeout'
import { rateLimits } from '../../server/database/schema'
import { createPgliteDatabase } from '../../server/utils/database'
import type { Database } from '../../server/utils/database'
import { getSenderPresents, listAccountGifts } from '../../server/utils/gifts'
import { createGiftId, createSourceHash, presentSourceKey } from '../../server/utils/gift-id'
import { createGitHubClient, GitHubError } from '../../server/utils/github'
import { findAccountSponsorship, listAccountSponsorships, placePresents } from '../../server/utils/presents'
import type { PlacePresentRecipient } from '../../server/utils/presents'
import type { PublishContext } from '../../server/utils/publish'
import { removeReceivedGift, setGiftOptOut } from '../../server/utils/recipients'
import { readTotals } from '../../server/utils/totals'
import { createFakeFetch } from '../fixtures/github/fake-github'
import type { FakeWorld } from '../fixtures/github/fake-github'
import { createWorld, NOW } from '../fixtures/github/world'

const SECRET = 'direct-lookup-test-secret-that-is-long-enough'
const ALICE = { id: 1001 }
const BOB = { id: 1002 }
const DAVE = { id: 1004 }
const ctx: PublishContext = { now: () => NOW, random: () => 0.5 }
const ONE: PlacePresentRecipient = { id: 2001, login: 'maintainer-one', type: 'User' }
const TWO: PlacePresentRecipient = { id: 2002, login: 'maintainer-two', type: 'User' }
const TINY: PlacePresentRecipient = { id: 3001, login: 'tiny-org', type: 'Organization' }
const HELPER: PlacePresentRecipient = { id: 2003, login: 'helper', type: 'User' }

async function setup(change: (world: FakeWorld) => void = () => {}) {
  const db = await createPgliteDatabase()
  const world = createWorld()
  change(world)
  const queries: string[] = []
  const fetch = createFakeFetch(world, {
    onRequest: (request) => {
      if (request.query) queries.push(request.query)
    },
  })
  const github = (login: string) => createGitHubClient(`gho_${login}`, { fetch })
  return { db, world, queries, github }
}

/** The reference a sponsorship with this node ID has in the account API. */
async function refOf(nodeId: string) {
  return await createGiftId(SECRET, 'present', await createSourceHash(SECRET, 'present', presentSourceKey(nodeId)), null)
}

const lookups = (queries: string[]) => queries.filter(q => q.includes('sponsorshipForViewerAsSponsor')).length
const listReads = (queries: string[]) => queries.filter(q => q.includes('sponsorshipsAsSponsor')).length

/** How much of the `github` bucket an account has spent. */
async function charged(db: Database, accountId: number) {
  const [row] = await db.select().from(rateLimits).where(eq(rateLimits.key, `github:${accountId}`))
  return row?.count ?? 0
}

/** The database, throwing once from `execute`, as a totals statement that fails transiently. */
function failNextExecute(db: Database): Database {
  let pending = true
  return new Proxy(db, {
    get(target, prop) {
      const member = Reflect.get(target, prop, target)
      if (prop !== 'execute' || !pending) {
        return typeof member === 'function' ? member.bind(target) : member
      }
      return async () => {
        pending = false
        throw new Error('The totalling statement failed.')
      }
    },
  })
}

describe('looking up one sponsorship', () => {
  it('gives a user\'s and an organisation\'s row exactly as the list gives it, in one request each', async () => {
    const { db, queries, github } = await setup()
    const listed = await listAccountSponsorships(db, github('alice'), SECRET, ALICE, NOW)
    queries.length = 0
    for (const recipient of [ONE, TINY]) {
      const found = await findAccountSponsorship(db, github('alice'), SECRET, ALICE, recipient, NOW)
      expect(found).toEqual(listed.find(s => s.recipientId === recipient.id))
    }
    expect(queries.map(q => /\b(user|organization)\(login:/.exec(q)?.[1])).toEqual(['user', 'organization'])
    expect(queries.some(q => /\btier\b/.test(q))).toBe(false)
  })

  it('finds a sponsorship the list does not show yet', async () => {
    const { db, github } = await setup((world) => {
      world.sponsorships.alice!.push({ id: 'S_kwDOAliceNew01', createdAt: '2026-12-02T18:00:22Z', to: 'old-timer', unlisted: true })
    })
    expect((await listAccountSponsorships(db, github('alice'), SECRET, ALICE, NOW)).some(s => s.to.login === 'old-timer')).toBe(false)
    expect(await findAccountSponsorship(db, github('alice'), SECRET, ALICE, { login: 'Old-Timer', type: 'User' }, NOW)).toMatchObject({
      id: await refOf('S_kwDOAliceNew01'), to: { login: 'old-timer' }, recipientId: 2004, isNew: true, placed: false,
    })
  })

  it('is null for an account the viewer does not sponsor or an ended one, and a 404 for a login GitHub does not have', async () => {
    const { db, github } = await setup((world) => {
      world.sponsorships.alice!.push({ id: 'S_kwDOAliceGone1', createdAt: '2025-01-01T00:00:00Z', to: 'deleted-person' })
    })
    for (const recipient of [{ login: 'maint-001', type: 'User' as const }, HELPER]) {
      expect(await findAccountSponsorship(db, github('alice'), SECRET, ALICE, recipient, NOW)).toBeNull()
    }
    for (const recipient of [
      { login: 'deleted-person', type: 'User' as const },
      { login: 'no-such-login', type: 'User' as const },
      { login: 'tiny-org', type: 'User' as const },
      { login: 'maintainer-one', type: 'Organization' as const },
    ]) {
      await expect(findAccountSponsorship(db, github('alice'), SECRET, ALICE, recipient, NOW)).rejects.toMatchObject({ status: 404 })
    }
  })

  it('reads an organisation\'s sponsorship with read:user alone, taking its recipient from the sponsorship', async () => {
    const { db, queries, github } = await setup((world) => {
      world.scopes = { alice: ['read:user'] }
    })
    expect(await findAccountSponsorship(db, github('alice'), SECRET, ALICE, TINY, NOW)).toMatchObject({ recipientId: 3001, to: { login: 'tiny-org', type: 'Organization' } })
    const [query] = queries
    expect(query).toContain('organization(login: $login)')
    expect(query).toMatch(/organization\(login: \$login\) \{\s*__typename\s*\n\s*sponsorshipForViewerAsSponsor\(/)
    expect(query).toContain('sponsorable')
    const ref = await refOf('MDExOlNwb25zb3JzaGlwMTAwMjAwMQ==')
    expect((await placePresents(db, github('alice'), SECRET, ALICE, [{ id: ref, to: TINY, anonymous: false }], ctx)).placed).toEqual([ref])
  })

  it('asks for active sponsorships only, and refuses one GitHub returns despite that', async () => {
    const { db, queries, github } = await setup((world) => {
      world.sponsorships.alice!.push({ id: 'S_kwDOAliceEnd01', createdAt: '2025-01-01T00:00:00Z', to: 'maint-001', isActive: false, returnInactive: true })
    })
    const recipient = { login: 'maint-001', type: 'User' as const }
    expect(await findAccountSponsorship(db, github('alice'), SECRET, ALICE, recipient, NOW)).toBeNull()
    expect(queries[0]).toContain('sponsorshipForViewerAsSponsor(activeOnly: true)')
    const ref = await refOf('S_kwDOAliceEnd01')
    expect((await placePresents(db, github('alice'), SECRET, ALICE, [{ id: ref, to: { id: 5001, login: 'maint-001', type: 'User' }, anonymous: false }], ctx)).notFound).toEqual([ref])
    expect(await listAccountGifts(db, ALICE.id, NOW)).toEqual([])
  })

  it('marks a private sponsorship private', async () => {
    const { db, github } = await setup()
    expect(await findAccountSponsorship(db, github('alice'), SECRET, ALICE, TWO, NOW)).toMatchObject({ isPrivate: true, recipientId: 2002 })
  })

  it('shows whether its present is placed, pending or declined, as the list does', async () => {
    const { db, github } = await setup()
    const ref = await refOf('S_kwDOAliceOne01')
    await placePresents(db, github('alice'), SECRET, ALICE, [{ id: ref, to: ONE, anonymous: false }], ctx)
    expect(await findAccountSponsorship(db, github('alice'), SECRET, ALICE, ONE, NOW)).toMatchObject({ placed: true, giftId: ref, pending: false, declined: false })
    expect(await removeReceivedGift(db, SECRET, ONE.id, ref, NOW)).toBe(true)
    expect(await findAccountSponsorship(db, github('alice'), SECRET, ALICE, ONE, NOW)).toMatchObject({ placed: false, giftId: null, declined: true })
    await placePresents(db, github('alice'), SECRET, ALICE, [{ id: await refOf('S_kwDOAliceSecr1'), to: TWO, anonymous: false }], ctx)
    expect(await findAccountSponsorship(db, github('alice'), SECRET, ALICE, TWO, NOW)).toMatchObject({ placed: true, anonymous: true, pending: true, giftId: null })
  })

  it('fails as unreadable, not as "not yet", when the scope is missing or the node ID is unusable', async () => {
    for (const change of [
      (world: FakeWorld) => { world.scopes = { alice: [] } },
      (world: FakeWorld) => { world.sponsorships.alice![0]!.id = '' },
      (world: FakeWorld) => { world.sponsorships.alice![0]!.id = 'S'.repeat(257) },
    ]) {
      const { db, github } = await setup(change)
      await expect(findAccountSponsorship(db, github('alice'), SECRET, ALICE, ONE, NOW)).rejects.toEqual(new GitHubError(502))
    }
  })

  it('refuses a session that does not match the token\'s account', async () => {
    const { db, github } = await setup()
    await expect(findAccountSponsorship(db, github('bob'), SECRET, ALICE, ONE, NOW)).rejects.toMatchObject({ status: 401 })
  })
})

describe('placing one sponsorship found by its recipient', () => {
  it('places a sponsorship the list does not show yet, reading only that one, with its price', async () => {
    const { db, queries, github } = await setup((world) => {
      world.sponsorships.alice!.push({ id: 'S_kwDOAliceNew01', createdAt: '2026-12-02T18:00:22Z', to: 'old-timer', unlisted: true, tier: { monthlyPriceInCents: 700 } })
    })
    const ref = await refOf('S_kwDOAliceNew01')
    expect(await placePresents(db, github('alice'), SECRET, ALICE, [{ id: ref, to: { id: 2004, login: 'old-timer', type: 'User' }, anonymous: false }], ctx)).toEqual({
      placed: [ref], alreadyPlaced: [], notFound: [], declined: [], optedOut: [],
    })
    expect(lookups(queries)).toBe(1)
    expect(listReads(queries)).toBe(0)
    expect(queries.find(q => q.includes('sponsorshipForViewerAsSponsor'))).toMatch(/\btier\s*\{\s*monthlyPriceInCents/)
    expect((await readTotals(db)).christmas.monthly).toEqual({ count: 1, cents: 700, unpriced: 0 })
    expect((await listAccountGifts(db, ALICE.id, NOW)).map(g => g.to.login)).toEqual(['old-timer'])
  })

  it('records the sender of a public present it places, so the page of their presents resolves', async () => {
    const { db, github } = await setup()
    const ref = await refOf('S_kwDOAliceOne01')
    expect((await placePresents(db, github('alice'), SECRET, ALICE, [{ id: ref, to: ONE, anonymous: false }], ctx)).placed).toEqual([ref])
    expect((await getSenderPresents(db, 'alice', NOW))?.presents.map(p => p.to.login)).toEqual(['maintainer-one'])
  })

  it('reads each recipient once, and the list only for requests that name none', async () => {
    const { db, queries, github } = await setup()
    const result = await placePresents(db, github('alice'), SECRET, ALICE, [
      { id: await refOf('S_kwDOAliceOne01'), to: ONE, anonymous: false },
      { id: await refOf('S_kwDOAliceSecr1'), to: ONE, anonymous: false },
      { id: await refOf('MDExOlNwb25zb3JzaGlwMTAwMjAwMQ=='), anonymous: false },
    ], ctx)
    expect(result.placed).toHaveLength(2)
    expect(result.notFound).toEqual([await refOf('S_kwDOAliceSecr1')])
    expect(lookups(queries)).toBe(1)
    expect(listReads(queries)).toBe(1)
  })

  it('refuses an ended sponsorship', async () => {
    const { db, github } = await setup()
    const ref = await refOf('S_kwDOAlicePast1')
    expect((await placePresents(db, github('alice'), SECRET, ALICE, [{ id: ref, to: HELPER, anonymous: false }], ctx)).notFound).toEqual([ref])
    expect(await listAccountGifts(db, ALICE.id, NOW)).toEqual([])
  })

  it('refuses a reference from another sponsorship of the viewer\'s', async () => {
    const { db, github } = await setup()
    const ref = await refOf('S_kwDOAliceOne01')
    expect((await placePresents(db, github('alice'), SECRET, ALICE, [{ id: ref, to: TINY, anonymous: false }], ctx)).notFound).toEqual([ref])
    expect(await listAccountGifts(db, ALICE.id, NOW)).toEqual([])
  })

  it('refuses someone else\'s sponsorship, of an account the viewer sponsors too or not', async () => {
    const { db, github } = await setup((world) => {
      world.sponsorships.bob!.push({ id: 'S_kwDOBobTiny001', createdAt: '2025-01-01T00:00:00Z', to: 'old-timer' })
    })
    const sameRecipient = await refOf('S_kwDOBobOne0001')
    const otherRecipient = await refOf('S_kwDOBobTiny001')
    expect((await placePresents(db, github('alice'), SECRET, ALICE, [
      { id: sameRecipient, to: ONE, anonymous: false },
      { id: otherRecipient, to: { id: 2004, login: 'old-timer', type: 'User' }, anonymous: false },
    ], ctx)).notFound).toEqual([sameRecipient, otherRecipient])
    expect(await listAccountGifts(db, ALICE.id, NOW)).toEqual([])
    expect(await listAccountGifts(db, BOB.id, NOW)).toEqual([])
  })

  it('refuses a session that does not match the token\'s account', async () => {
    const { db, github } = await setup()
    await expect(placePresents(db, github('bob'), SECRET, ALICE, [{ id: await refOf('S_kwDOBobOne0001'), to: ONE, anonymous: false }], ctx)).rejects.toMatchObject({ status: 401 })
    await expect(placePresents(db, github('bob'), SECRET, ALICE, [{ id: '0123456789abcdef0123', to: ONE, anonymous: false }], ctx)).rejects.toMatchObject({ status: 401 })
    expect(await listAccountGifts(db, BOB.id, NOW)).toEqual([])
  })

  it('places a private sponsorship anonymously and locked, even when asked to place it publicly', async () => {
    const { db, github } = await setup()
    const ref = await refOf('S_kwDOAliceSecr1')
    expect((await placePresents(db, github('alice'), SECRET, ALICE, [{ id: ref, to: TWO, anonymous: false }], ctx)).placed).toEqual([ref])
    expect(await listAccountGifts(db, ALICE.id, NOW)).toEqual([expect.objectContaining({ anonymous: true, lockedAnonymous: true, pending: true })])
  })

  it('refuses a recipient other than the one its row showed', async () => {
    const { db, github } = await setup()
    const ref = await refOf('S_kwDOAliceOne01')
    expect((await placePresents(db, github('alice'), SECRET, ALICE, [{ id: ref, to: { ...ONE, id: 9999 }, anonymous: false }], ctx)).notFound).toEqual([ref])
    expect(await listAccountGifts(db, ALICE.id, NOW)).toEqual([])
  })

  it('refuses a recipient who removed the present before, or turned gifts off, as the list does', async () => {
    const { db, github } = await setup()
    const one = await refOf('S_kwDOAliceOne01')
    const tiny = await refOf('MDExOlNwb25zb3JzaGlwMTAwMjAwMQ==')
    await placePresents(db, github('alice'), SECRET, ALICE, [{ id: one, to: ONE, anonymous: false }], ctx)
    expect(await removeReceivedGift(db, SECRET, ONE.id, one, NOW)).toBe(true)
    await setGiftOptOut(db, TINY.id, true)
    expect(await placePresents(db, github('alice'), SECRET, ALICE, [
      { id: one, to: ONE, anonymous: false },
      { id: tiny, to: TINY, anonymous: true },
    ], ctx)).toEqual({ placed: [], alreadyPlaced: [], notFound: [], declined: [one], optedOut: [tiny] })
    expect(await listAccountGifts(db, ALICE.id, NOW)).toEqual([])
  })

  it('places a sponsorship once, and adds it to the totals once, however often it is placed', async () => {
    const { db, github } = await setup()
    const ref = await refOf('MDExOlNwb25zb3JzaGlwMTAwMjAwMQ==')
    expect((await placePresents(db, github('alice'), SECRET, ALICE, [{ id: ref, to: TINY, anonymous: false }], ctx)).placed).toEqual([ref])
    expect((await placePresents(db, github('alice'), SECRET, ALICE, [{ id: ref, to: TINY, anonymous: true }], ctx)).alreadyPlaced).toEqual([ref])
    expect((await placePresents(db, github('alice'), SECRET, ALICE, [{ id: ref, anonymous: false }], ctx)).alreadyPlaced).toEqual([ref])
    expect(await listAccountGifts(db, ALICE.id, NOW)).toHaveLength(1)
    expect((await readTotals(db)).all.monthly).toEqual({ count: 1, cents: 130363, unpriced: 0 })
  })

  it('counts a sponsorship whose total failed on the next press, and never twice', async () => {
    const { db, github } = await setup()
    const ref = await refOf('MDExOlNwb25zb3JzaGlwMTAwMjAwMQ==')
    const press = (database: Database) => placePresents(database, github('alice'), SECRET, ALICE, [{ id: ref, to: TINY, anonymous: false }], ctx)
    expect((await press(failNextExecute(db))).placed).toEqual([ref])
    expect((await readTotals(db)).all.monthly).toEqual({ count: 0, cents: 0, unpriced: 0 })
    expect((await press(db)).alreadyPlaced).toEqual([ref])
    expect((await readTotals(db)).all.monthly).toEqual({ count: 1, cents: 130363, unpriced: 0 })
    expect((await press(db)).alreadyPlaced).toEqual([ref])
    expect((await readTotals(db)).all.monthly).toEqual({ count: 1, cents: 130363, unpriced: 0 })
    expect(await listAccountGifts(db, ALICE.id, NOW)).toHaveLength(1)
  })

  it('refuses a sponsorship whose recipient node is neither a user nor an organisation', async () => {
    const { db, github } = await setup((world) => {
      world.sponsorships.alice!.push({ id: 'S_kwDOAliceBot01', createdAt: '2025-01-01T00:00:00Z', to: 'renovate-bot', sponsorableType: 'Bot' })
    })
    const recipient = { id: 4002, login: 'renovate-bot', type: 'User' as const }
    expect(await findAccountSponsorship(db, github('alice'), SECRET, ALICE, recipient, NOW)).toBeNull()
    expect((await placePresents(db, github('alice'), SECRET, ALICE, [{ id: await refOf('S_kwDOAliceBot01'), to: recipient, anonymous: false }], ctx)).notFound).toHaveLength(1)
    expect(await listAccountGifts(db, ALICE.id, NOW)).toEqual([])
  })

  it('refuses a sponsorship GitHub reports for an account of another type than the row showed', async () => {
    const { db, github } = await setup((world) => {
      world.looseTypes = true
    })
    const ref = await refOf('S_kwDOAliceOne01')
    expect((await placePresents(db, github('alice'), SECRET, ALICE, [{ id: ref, to: { ...ONE, type: 'Organization' }, anonymous: false }], ctx)).notFound).toEqual([ref])
    expect(await listAccountGifts(db, ALICE.id, NOW)).toEqual([])
  })

  it('fails as unreadable when GitHub\'s answer carries an error inside the sponsorship', async () => {
    const { db, github } = await setup((world) => {
      world.lookupErrors = [{ type: 'FORBIDDEN', path: ['user', 'sponsorshipForViewerAsSponsor', 'tier'], message: 'Resource not accessible by integration' }]
    })
    await expect(findAccountSponsorship(db, github('alice'), SECRET, ALICE, ONE, NOW)).rejects.toEqual(new GitHubError(502))
    await expect(placePresents(db, github('alice'), SECRET, ALICE, [{ id: await refOf('S_kwDOAliceOne01'), to: ONE, anonymous: false }], ctx)).rejects.toEqual(new GitHubError(502))
    expect(await listAccountGifts(db, ALICE.id, NOW)).toEqual([])
  })

  it('charges the github bucket once per lookup, and once for a list read', async () => {
    const { db, github } = await setup()
    await placePresents(db, github('alice'), SECRET, ALICE, [
      { id: await refOf('S_kwDOAliceOne01'), to: ONE, anonymous: false },
      { id: await refOf('MDExOlNwb25zb3JzaGlwMTAwMjAwMQ=='), to: TINY, anonymous: false },
    ], ctx)
    expect(await charged(db, ALICE.id)).toBe(2)
    await placePresents(db, github('alice'), SECRET, ALICE, [{ id: await refOf('S_kwDOAliceSecr1'), anonymous: false }], ctx)
    expect(await charged(db, ALICE.id)).toBe(3)
    const many = (await listAccountSponsorships(db, github('dave'), SECRET, DAVE, NOW)).slice(0, 11)
    await placePresents(db, github('dave'), SECRET, DAVE, many.map(s => ({ id: s.id, to: { id: s.recipientId, login: s.to.login, type: s.to.type }, anonymous: false })), ctx)
    expect(await charged(db, DAVE.id)).toBe(1)
  })

  it('reads the list once instead of one lookup per recipient when a batch names more than ten', async () => {
    const { db, queries, github } = await setup()
    const listed = (await listAccountSponsorships(db, github('dave'), SECRET, DAVE, NOW)).slice(0, 100)
    queries.length = 0
    const result = await placePresents(db, github('dave'), SECRET, DAVE, listed.map(s => ({ id: s.id, to: { id: s.recipientId, login: s.to.login, type: s.to.type }, anonymous: false })), ctx)
    expect(result.placed).toHaveLength(100)
    expect(result.notFound).toEqual([])
    expect(lookups(queries)).toBe(0)
    expect(listReads(queries)).toBeLessThanOrEqual(10)
  })

  it('refuses a named request whose recipient is not the sponsorship\'s, even in a batch read through the list', async () => {
    const { db, github } = await setup()
    const listed = (await listAccountSponsorships(db, github('dave'), SECRET, DAVE, NOW)).slice(0, 11)
    const requests = listed.map((s, i) => ({ id: s.id, to: { id: i === 0 ? 9999 : s.recipientId, login: s.to.login, type: s.to.type }, anonymous: false }))
    const result = await placePresents(db, github('dave'), SECRET, DAVE, requests, ctx)
    expect(result.notFound).toEqual([requests[0]!.id])
    expect(result.placed).toHaveLength(10)
  })

  it('fails as unreadable, placing nothing, when the node ID is unusable', async () => {
    const { db, github } = await setup((world) => {
      world.sponsorships.alice![0]!.id = ''
    })
    await expect(placePresents(db, github('alice'), SECRET, ALICE, [{ id: await refOf(''), to: ONE, anonymous: false }], ctx)).rejects.toEqual(new GitHubError(502))
    expect(await listAccountGifts(db, ALICE.id, NOW)).toEqual([])
  })
})

/** Runs `query` against the fake GitHub with this login's token, as a browser or a client would. */
async function ask(world: FakeWorld, login: string, query: string, variables: Record<string, unknown> = { login: 'maintainer-one' }) {
  const response = await createFakeFetch(world)('https://api.github.com/graphql', {
    method: 'POST',
    headers: { 'authorization': `Bearer gho_${login}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  })
  return await response.json() as { data: unknown, errors?: { type?: string, message: string }[] }
}

describe('what GitHub refuses without a scope', () => {
  it('answers a token with no scopes with GitHub\'s own wording', async () => {
    const world = createWorld()
    world.scopes = { alice: [] }
    const body = await ask(world, 'alice', `query($login: String!) {
  viewer { databaseId login avatarUrl }
  user(login: $login) {
    __typename
    sponsorshipForViewerAsSponsor(activeOnly: true) {
      id
      createdAt
    }
  }
}`)
    expect(body.data).toBeNull()
    expect(body.errors).toEqual([expect.objectContaining({
      type: 'INSUFFICIENT_SCOPES',
      message: 'Your token has not been granted the required scopes to execute this query. The \'id\' field requires one of the following scopes: [\'read:user\'], but your token has only been granted the: [\'\'] scopes. Please modify your token\'s scopes at: https://github.com/settings/tokens.',
    })])
  })

  it('refuses an organisation\'s own fields without read:org, as GitHub does, and answers no data', async () => {
    const world = createWorld()
    world.scopes = { alice: ['read:user'] }
    const body = await ask(world, 'alice', `query($login: String!) {
  viewer { databaseId login avatarUrl }
  organization(login: $login) {
    __typename
    id
    databaseId
    login
    avatarUrl
    sponsorshipForViewerAsSponsor(activeOnly: true) {
      id
    }
  }
}`, { login: 'tiny-org' })
    expect(body.data).toBeNull()
    expect(body.errors).toEqual([expect.objectContaining({
      type: 'INSUFFICIENT_SCOPES',
      message: expect.stringContaining('The \'id\' field requires one of the following scopes: [\'read:org\']'),
    })])
  })
})

/** A single-sponsorship lookup, as the site writes it, with `activeOnly` spelled out. */
const lookupFor = (activeOnly: boolean) => `query($login: String!) {
  viewer { databaseId login avatarUrl }
  user(login: $login) {
    __typename
    sponsorshipForViewerAsSponsor(activeOnly: ${activeOnly}) {
      id
      isActive
    }
  }
}`

describe('what the fake GitHub answers for one sponsorship', () => {
  it('returns null for an ended one unless the query asks for them all, as GitHub does', async () => {
    const world = createWorld()
    type Lookup = { data: { user: { sponsorshipForViewerAsSponsor: { isActive: boolean } | null } } }
    const ended = await ask(world, 'alice', lookupFor(true), { login: 'helper' }) as Lookup
    expect(ended.data.user.sponsorshipForViewerAsSponsor).toBeNull()
    const all = await ask(world, 'alice', lookupFor(false), { login: 'helper' }) as Lookup
    expect(all.data.user.sponsorshipForViewerAsSponsor).toEqual(expect.objectContaining({ isActive: false }))
    const sponsored = await ask(world, 'alice', lookupFor(true), { login: 'maintainer-one' }) as Lookup
    expect(sponsored.data.user.sponsorshipForViewerAsSponsor).toEqual(expect.objectContaining({ isActive: true }))
  })
})
