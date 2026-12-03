import { getTableName, is, sql } from 'drizzle-orm'
import { PgTable } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'
import './database-timeout'
import * as schema from '../../server/database/schema'
import { createPgliteDatabase } from '../../server/utils/database'
import { discover } from '../../server/utils/discovery/pipeline'
import { listAccountGifts, setGiftAnonymous } from '../../server/utils/gifts'
import { createGitHubClient } from '../../server/utils/github'
import { hangOrnament } from '../../server/utils/ornaments'
import { listAccountSponsorships, placePresents } from '../../server/utils/presents'
import { claimScanSlot } from '../../server/utils/discovery/slots'
import { consumeRateLimit } from '../../server/utils/rate-limit'
import { readOptedOutAccounts, removeReceivedGift, setGiftOptOut } from '../../server/utils/recipients'
import { createFakeFetch } from '../fixtures/github/fake-github'
import { createWorld, NOW } from '../fixtures/github/world'

const SECRET = 'storage-test-secret-that-is-long-enough'
const ALICE = { id: 1001, login: 'alice', type: 'User' as const, avatarUrl: 'https://avatars.githubusercontent.com/u/1001?v=4' }
const TABLES = Object.values(schema).filter((value): value is PgTable => is(value, PgTable))
/** The tier prices in the test world, which may appear in the totals and nowhere else. */
const PRICES = ['104729', '130363', '271828']

describe('what the database stores', () => {
  it('dumps every table in the schema', () => {
    expect(TABLES.map(getTableName).sort()).toEqual([
      'account_identities', 'counted_sponsorships', 'custom_message_bans', 'custom_message_refusals', 'declined_sources', 'discover_gate', 'gift_opt_outs', 'gifts', 'named_accounts', 'owner_funding', 'package_repos',
      'rate_limits', 'recipient_handles', 'repo_aliases', 'repo_cache', 'sender_logins', 'sponsor_profiles', 'sponsorship_totals',
    ])
  })

  it('holds no token, no sponsorship node ID, and no amount outside the totals, in any row or key', async () => {
    const db = await createPgliteDatabase()
    const world = createWorld()
    const fetch = createFakeFetch(world)
    const github = createGitHubClient('gho_alice', { fetch })

    const sponsorships = await listAccountSponsorships(db, github, SECRET, ALICE)
    await placePresents(db, github, SECRET, ALICE, sponsorships.map((s, i) => ({ id: s.id, anonymous: i % 2 === 0 })))
    await hangOrnament(db, github, SECRET, ALICE, { to: 'helper', message: 'thanks', anonymous: true })
    const [first] = await listAccountGifts(db, ALICE.id)
    await setGiftAnonymous(db, SECRET, ALICE.id, first!.id, !first!.anonymous)
    await consumeRateLimit(db, 'mutation', ALICE.id)
    await hangOrnament(db, github, SECRET, ALICE, { to: 'maintainer-one', message: 'merry', anonymous: false })
    const toOne = (await listAccountGifts(db, ALICE.id)).find(g => g.kind === 'ornament' && g.to.login === 'maintainer-one')!
    expect(await removeReceivedGift(db, SECRET, 2001, toOne.id)).toBe(true)
    await setGiftOptOut(db, 2002, true)
    await setGiftOptOut(db, 4003, true)
    expect(await claimScanSlot(db, ALICE.id, 'storage-scan')).toBe(true)
    let marked = 0
    for await (const event of discover([{ ecosystem: 'npm', name: 'one-core', direct: true }, { ecosystem: 'npm', name: 'four-lib', direct: false }], { db, github, fetch, now: () => NOW, sleep: async () => {}, hideSponsored: true, optedOut: () => readOptedOutAccounts(db) })) {
      if (JSON.stringify(event).includes('acceptsGifts')) marked++
    }
    expect(marked).toBeGreaterThan(0)
    expect(await claimScanSlot(db, 1002, 'still-running')).toBe(true)

    const dump: Record<string, unknown[]> = {}
    for (const table of TABLES) {
      dump[getTableName(table)] = await db.select().from(table)
    }
    dump.app_migrations = (await db.execute(sql`select * from app_migrations`) as unknown as { rows: unknown[] }).rows
    const text = JSON.stringify(dump)

    expect(dump.gifts).toHaveLength(3)
    expect(dump.discover_gate).toEqual([{ id: 1, scans: { 1001: { scan: 'storage-scan', expiresAt: expect.any(Number) }, 1002: { scan: 'still-running', expiresAt: expect.any(Number) } } }])
    expect(text).not.toContain('acceptsGifts')
    expect(dump.declined_sources).toHaveLength(1)
    expect(JSON.stringify(dump.declined_sources)).not.toMatch(/alice|1001/)
    expect(dump.repo_cache!.length).toBeGreaterThan(0)
    expect(dump.account_identities!.length).toBeGreaterThan(0)
    expect(text).not.toContain('gho_')
    for (const sponsorship of Object.values(world.sponsorships).flat()) {
      expect(text).not.toContain(sponsorship.id)
    }
    expect(text).not.toMatch(/S_kwD|MDExOl/)

    expect(dump.counted_sponsorships).toHaveLength(3)
    expect(JSON.stringify(dump.sponsorship_totals)).toMatch(/104729|130363/)
    const { sponsorship_totals: _totals, ...rest } = dump
    const elsewhere = JSON.stringify(rest)
    for (const price of PRICES) {
      expect(elsewhere).not.toContain(price)
    }
    expect(elsewhere).not.toMatch(/tier|price|cents|amount/i)
  })
})

describe('privacy changing between listing and placing', () => {
  it('places a sponsorship made private since it was listed anonymously and locked', async () => {
    const db = await createPgliteDatabase()
    const world = createWorld()
    const github = createGitHubClient('gho_alice', { fetch: createFakeFetch(world) })
    const listed = await listAccountSponsorships(db, github, SECRET, ALICE)
    const one = listed.find(s => s.to.login === 'maintainer-one')!
    expect(one.isPrivate).toBe(false)

    world.sponsorships.alice!.find(s => s.to === 'maintainer-one')!.privacyLevel = 'PRIVATE'
    expect((await placePresents(db, github, SECRET, ALICE, [{ id: one.id, anonymous: false }])).placed).toEqual([one.id])

    const [gift] = await listAccountGifts(db, ALICE.id)
    expect(gift).toMatchObject({ anonymous: true, lockedAnonymous: true, pending: true })
    expect(await setGiftAnonymous(db, SECRET, ALICE.id, gift!.id, false)).toEqual({ ok: false, reason: 'locked' })
  })

  it('places a sponsorship made public since it was listed as the sender chose', async () => {
    const db = await createPgliteDatabase()
    const world = createWorld()
    const github = createGitHubClient('gho_alice', { fetch: createFakeFetch(world) })
    const listed = await listAccountSponsorships(db, github, SECRET, ALICE)
    const secret = listed.find(s => s.to.login === 'maintainer-two')!
    expect(secret.isPrivate).toBe(true)

    world.sponsorships.alice!.find(s => s.to === 'maintainer-two')!.privacyLevel = 'PUBLIC'
    await placePresents(db, github, SECRET, ALICE, [{ id: secret.id, anonymous: false }])
    expect((await listAccountGifts(db, ALICE.id))[0]).toMatchObject({ anonymous: false, lockedAnonymous: false, pending: false })
  })
})

describe('the mutation rate limit under concurrency', () => {
  it('counts every request when many arrive at once', async () => {
    const db = await createPgliteDatabase()
    const results = await Promise.all(Array.from({ length: 40 }, () => consumeRateLimit(db, 'mutation', ALICE.id, NOW)))
    expect(results.filter(r => r.allowed)).toHaveLength(30)
  })
})
