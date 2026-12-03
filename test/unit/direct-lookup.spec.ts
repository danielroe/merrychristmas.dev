import { describe, expect, it } from 'vitest'
import './database-timeout'
import { countedSponsorships, sponsorshipTotals } from '../../server/database/schema'
import { createPgliteDatabase } from '../../server/utils/database'
import { listAccountGifts } from '../../server/utils/gifts'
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

  it('is null for an account the viewer does not sponsor, an ended sponsorship, a deleted account and the wrong type', async () => {
    const { db, github } = await setup((world) => {
      world.sponsorships.alice!.push({ id: 'S_kwDOAliceGone1', createdAt: '2025-01-01T00:00:00Z', to: 'deleted-person' })
    })
    for (const recipient of [{ login: 'maint-001', type: 'User' as const }, HELPER, { login: 'deleted-person', type: 'User' as const }, { login: 'tiny-org', type: 'User' as const }, { login: 'maintainer-one', type: 'Organization' as const }]) {
      expect(await findAccountSponsorship(db, github('alice'), SECRET, ALICE, recipient, NOW)).toBeNull()
    }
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

  it('adds nothing to the totals when the present is already there', async () => {
    const { db, github } = await setup()
    const ref = await refOf('MDExOlNwb25zb3JzaGlwMTAwMjAwMQ==')
    await placePresents(db, github('alice'), SECRET, ALICE, [{ id: ref, to: TINY, anonymous: false }], ctx)
    await db.delete(countedSponsorships)
    await db.delete(sponsorshipTotals)
    expect((await placePresents(db, github('alice'), SECRET, ALICE, [{ id: ref, to: TINY, anonymous: false }], ctx)).alreadyPlaced).toEqual([ref])
    expect((await readTotals(db)).all.monthly).toEqual({ count: 0, cents: 0, unpriced: 0 })
  })

  it('fails as unreadable, placing nothing, when the node ID is unusable', async () => {
    const { db, github } = await setup((world) => {
      world.sponsorships.alice![0]!.id = ''
    })
    await expect(placePresents(db, github('alice'), SECRET, ALICE, [{ id: await refOf(''), to: ONE, anonymous: false }], ctx)).rejects.toEqual(new GitHubError(502))
    expect(await listAccountGifts(db, ALICE.id, NOW)).toEqual([])
  })
})
