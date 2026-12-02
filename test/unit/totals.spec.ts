import { describe, expect, it } from 'vitest'
import './database-timeout'
import { countedSponsorships, gifts } from '../../server/database/schema'
import { createPgliteDatabase } from '../../server/utils/database'
import { listAccountGifts, removeGift, setGiftAnonymous } from '../../server/utils/gifts'
import { createGitHubClient } from '../../server/utils/github'
import { listAccountSponsorships, placePresents } from '../../server/utils/presents'
import { parseTotalsAllowlist, readTotals } from '../../server/utils/totals'
import { createFakeFetch } from '../fixtures/github/fake-github'
import type { FakeWorld } from '../fixtures/github/fake-github'
import { createWorld } from '../fixtures/github/world'

const SECRET = 'totals-test-secret-that-is-long-enough'
const ALICE = { id: 1001 }
const BOB = { id: 1002 }
const CAROL = { id: 1003 }
const EMPTY = { count: 0, cents: 0, unpriced: 0 }

async function setup(change: (world: FakeWorld) => void = () => {}) {
  const db = await createPgliteDatabase()
  const world = createWorld()
  change(world)
  const queries: string[] = []
  const fake = createFakeFetch(world)
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init)
    if (request.url === 'https://api.github.com/graphql') {
      queries.push((await request.clone().json() as { query: string }).query)
    }
    return fake(input, init)
  }
  const github = (login: string) => createGitHubClient(`gho_${login}`, { fetch })
  async function placeAll(login: string, account: { id: number }, anonymous: (i: number) => boolean = () => false) {
    const listed = await listAccountSponsorships(db, github(login), SECRET, account)
    return await placePresents(db, github(login), SECRET, account, listed.map((s, i) => ({ id: s.id, anonymous: anonymous(i) })))
  }
  return { db, world, queries, github, placeAll }
}

describe('the sponsorship totals', () => {
  it('add monthly, one-time and unreadable tiers when placed, in either mode, new this Christmas or not', async () => {
    const { db, placeAll } = await setup((world) => {
      world.sponsorships.carol = [
        { id: 'S_kwDOCarolNew01', createdAt: '2026-12-02T00:00:00Z', isOneTimePayment: true, to: 'helper', tier: { monthlyPriceInCents: 2500 } },
        { id: 'S_kwDOCarolNew02', createdAt: '2026-12-03T00:00:00Z', isOneTimePayment: true, to: 'old-timer', tier: null },
      ]
    })
    expect(await readTotals(db)).toEqual({ christmas: { monthly: EMPTY, oneTime: EMPTY }, all: { monthly: EMPTY, oneTime: EMPTY } })

    await placeAll('alice', ALICE, i => i === 0)
    await placeAll('bob', BOB, () => true)
    await placeAll('carol', CAROL)

    expect(await readTotals(db)).toEqual({
      christmas: {
        monthly: { count: 1, cents: 130363, unpriced: 0 },
        oneTime: { count: 2, cents: 2500, unpriced: 1 },
      },
      all: {
        monthly: { count: 3, cents: 104729 + 130363, unpriced: 1 },
        oneTime: { count: 3, cents: 271828 + 2500, unpriced: 1 },
      },
    })
  })

  it('reads the tier only when placing, never when listing', async () => {
    const { queries, db, github } = await setup()
    await listAccountSponsorships(db, github('alice'), SECRET, ALICE)
    expect(queries).toHaveLength(1)
    expect(queries[0]).not.toMatch(/tier|price|amount/i)
    const listed = await listAccountSponsorships(db, github('alice'), SECRET, ALICE)
    await placePresents(db, github('alice'), SECRET, ALICE, [{ id: listed[0]!.id, anonymous: false }])
    const sponsorshipQueries = queries.filter(query => query.includes('sponsorshipsAsSponsor'))
    expect(sponsorshipQueries).toHaveLength(3)
    expect(sponsorshipQueries.at(-1)).toMatch(/tier \{ monthlyPriceInCents isOneTime \}/)
    expect(queries.filter(query => !query.includes('sponsorshipsAsSponsor')).join('\n')).not.toMatch(/tier|price|amount/i)
  })

  it('count a sponsorship once when it is placed again, switched, or removed and placed again', async () => {
    const { db, placeAll } = await setup()
    await placeAll('bob', BOB)
    const once = await readTotals(db)
    expect(once.all.oneTime).toEqual({ count: 1, cents: 271828, unpriced: 0 })

    await placeAll('bob', BOB)
    const [gift] = await listAccountGifts(db, BOB.id)
    const switched = await setGiftAnonymous(db, SECRET, BOB.id, gift!.id, true)
    expect(switched.ok).toBe(true)
    const [anonymous] = await listAccountGifts(db, BOB.id)
    expect(await removeGift(db, BOB.id, anonymous!.id)).toBe(true)
    expect(await db.select().from(gifts)).toEqual([])
    await placeAll('bob', BOB, () => true)
    expect(await listAccountGifts(db, BOB.id)).toHaveLength(1)

    expect(await readTotals(db)).toEqual(once)
    expect(await db.select().from(countedSponsorships)).toHaveLength(1)
  })

  it('count a sponsorship placed by two requests at once once', async () => {
    const { db, github } = await setup()
    const listed = await listAccountSponsorships(db, github('bob'), SECRET, BOB)
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) =>
      placePresents(db, github('bob'), SECRET, BOB, [{ id: listed[0]!.id, anonymous: i % 2 === 0 }])))
    expect(results.flatMap(r => r.placed)).toHaveLength(1)
    expect((await readTotals(db)).all.oneTime).toEqual({ count: 1, cents: 271828, unpriced: 0 })
  })

  it('ignore a price GitHub reports that is not a sane number of cents', async () => {
    const { db, world, github } = await setup()
    const listed = await listAccountSponsorships(db, github('bob'), SECRET, BOB)
    world.sponsorships.bob![0]!.tier = { monthlyPriceInCents: -5 }
    await placePresents(db, github('bob'), SECRET, BOB, [{ id: listed[0]!.id, anonymous: false }])
    expect((await readTotals(db)).all.oneTime).toEqual({ count: 1, cents: 0, unpriced: 1 })
  })
})

describe('parseTotalsAllowlist', () => {
  it.each([
    ['1001', [1001]],
    ['1001, 2002 3003', [1001, 2002, 3003]],
    ['', []],
    [undefined, []],
    ['0, -1, 1e3, 12abc, 9999999999999999999, alice', []],
  ])('reads %j', (value, ids) => {
    expect([...parseTotalsAllowlist(value)]).toEqual(ids)
  })
})
