import { eq, sql } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import './database-timeout'
import { declinedSources, giftOptOuts, gifts } from '../../server/database/schema'
import type { Database } from '../../server/utils/database'
import { listAccountGifts, listReceivedGifts, setGiftAnonymous } from '../../server/utils/gifts'
import { createGitHubClient } from '../../server/utils/github'
import { hangOrnament } from '../../server/utils/ornaments'
import { listAccountSponsorships, placePresents } from '../../server/utils/presents'
import type { PublishContext } from '../../server/utils/publish'
import { listDeclinedOrnaments, removeReceivedGift, setGiftOptOut } from '../../server/utils/recipients'
import { readTotals } from '../../server/utils/totals'
import { createTestDatabase } from '../fixtures/database'
import { createFakeFetch } from '../fixtures/github/fake-github'
import { createWorld, NOW } from '../fixtures/github/world'

const SECRET = 'recipients-test-secret-that-is-long-enough'
const HOUR = 60 * 60 * 1000
const ALICE = { id: 1001, login: 'alice', type: 'User' as const, avatarUrl: 'https://avatars.githubusercontent.com/u/1001?v=4' }
const BOB = { id: 1002, login: 'bob', type: 'User' as const, avatarUrl: 'https://avatars.githubusercontent.com/u/1002?v=4' }
const CAROL = { id: 1003, login: 'carol', type: 'User' as const, avatarUrl: 'https://avatars.githubusercontent.com/u/1003?v=4' }
const ONE = 2001
const ctx: PublishContext = { now: () => NOW, random: () => 0.5 }
const later = new Date(NOW.getTime() + 7 * HOUR)
const EMPTY = { count: 0, cents: 0, unpriced: 0 }
const NO_TOTALS = { christmas: { monthly: EMPTY, oneTime: EMPTY }, all: { monthly: EMPTY, oneTime: EMPTY } }
/** What alice's one placed sponsorship of maintainer-one adds: its monthly tier. */
const ONE_TIER = { count: 1, cents: 104729, unpriced: 0 }

const github = (login: string) => createGitHubClient(`gho_${login}`, { fetch: createFakeFetch(createWorld()) })

/** The database, running `before` once just before the next insert into (or delete from) the gifts table, as a racing request would. */
function beforeGiftInsert(db: Database, before: () => Promise<unknown>, write: 'insert' | 'delete' = 'insert'): Database {
  let pending: (() => Promise<unknown>) | null = before
  const wrap = (value: unknown): unknown => {
    if (!value || typeof value !== 'object') return value
    return new Proxy(value, {
      get(target, prop) {
        if (prop === 'then') {
          const run = pending
          pending = null
          return (resolve: (v: unknown) => void, reject: (e: unknown) => void) =>
            (run ? run() : Promise.resolve()).then(() => (target as PromiseLike<unknown>).then(resolve, reject), reject)
        }
        const member = Reflect.get(target, prop, target)
        return typeof member === 'function' ? (...args: unknown[]) => wrap(member.apply(target, args)) : member
      },
    })
  }
  return new Proxy(db, {
    get(target, prop) {
      const member = Reflect.get(target, prop, target)
      if (prop === write) {
        return (table: unknown) => table === gifts && pending ? wrap(member.call(target, table)) : member.call(target, table)
      }
      return typeof member === 'function' ? member.bind(target) : member
    },
  })
}

/** The database, running `before` once just before the `at`th statement sent through it, counting from 1, as a racing request would. */
function beforeStatement(db: Database, at: number, before: () => Promise<unknown>) {
  let sent = 0
  const wrap = (value: unknown): unknown => {
    if (!value || typeof value !== 'object') return value
    return new Proxy(value, {
      get(target, prop) {
        if (prop === 'then') {
          const run = ++sent === at ? before : null
          return (resolve: (v: unknown) => void, reject: (e: unknown) => void) =>
            (run ? run() : Promise.resolve()).then(() => (target as PromiseLike<unknown>).then(resolve, reject), reject)
        }
        const member = Reflect.get(target, prop, target)
        return typeof member === 'function' ? (...args: unknown[]) => wrap(member.apply(target, args)) : member
      },
    })
  }
  const racing = new Proxy(db, {
    get(target, prop) {
      const member = Reflect.get(target, prop, target)
      return typeof member === 'function' ? (...args: unknown[]) => wrap(member.apply(target, args)) : member
    },
  })
  return { db: racing, ran: () => sent >= at }
}

async function aliceSponsorship(db: Database) {
  return (await listAccountSponsorships(db, github('alice'), SECRET, ALICE)).find(s => s.to.login === 'maintainer-one')!
}

async function placeAliceForOne(db: Database, anonymous = false) {
  const ref = (await aliceSponsorship(db)).id
  return await placePresents(db, github('alice'), SECRET, ALICE, [{ id: ref, anonymous }], ctx)
}

describe('a recipient removing a gift', () => {
  it('is allowed only to the account the gift is for, matched on its account ID', async () => {
    const db = await createTestDatabase()
    await placeAliceForOne(db)
    const [gift] = await listAccountGifts(db, ALICE.id, NOW)
    expect(await removeReceivedGift(db, SECRET, BOB.id, gift!.id, NOW)).toBe(false)
    expect(await removeReceivedGift(db, SECRET, ALICE.id, gift!.id, NOW)).toBe(false)
    await db.update(gifts).set({ recipientLogin: 'renamed' }).where(eq(gifts.id, gift!.id))
    expect(await removeReceivedGift(db, SECRET, ONE, gift!.id, NOW)).toBe(true)
    expect(await listAccountGifts(db, ALICE.id, NOW)).toEqual([])
    expect(await removeReceivedGift(db, SECRET, ONE, gift!.id, NOW)).toBe(false)
  })

  it('cannot reach a pending anonymous gift, so its existence is not revealed', async () => {
    const db = await createTestDatabase()
    await placeAliceForOne(db, true)
    const [gift] = await listAccountGifts(db, ALICE.id, NOW)
    expect(await removeReceivedGift(db, SECRET, ONE, gift!.id, NOW)).toBe(false)
    expect(await listAccountGifts(db, ALICE.id, NOW)).toHaveLength(1)
    expect(await removeReceivedGift(db, SECRET, ONE, gift!.id, later)).toBe(true)
  })

  it('stops the same sender placing the present again, in either mode, and tells them', async () => {
    const db = await createTestDatabase()
    await placeAliceForOne(db)
    const [gift] = await listAccountGifts(db, ALICE.id, NOW)
    expect(await removeReceivedGift(db, SECRET, ONE, gift!.id, NOW)).toBe(true)

    const listed = await aliceSponsorship(db)
    expect(listed).toMatchObject({ placed: false, declined: true })
    for (const anonymous of [false, true]) {
      expect(await placePresents(db, github('alice'), SECRET, ALICE, [{ id: listed.id, anonymous }], ctx)).toEqual({
        placed: [], alreadyPlaced: [], notFound: [], declined: [listed.id], optedOut: [],
      })
    }
    expect(await listAccountGifts(db, ALICE.id, NOW)).toEqual([])
    const bob = (await listAccountSponsorships(db, github('bob'), SECRET, BOB))[0]!
    expect((await placePresents(db, github('bob'), SECRET, BOB, [{ id: bob.id, anonymous: false }], ctx)).placed).toEqual([bob.id])
  })

  it('stops the same sender hanging the ornament again, in either mode, and keeps it on their page', async () => {
    const db = await createTestDatabase()
    const { id } = await hangOrnament(db, github('bob'), SECRET, BOB, { to: 'maintainer-one', message: 'thanks', anonymous: true }, ctx)
    const anonymous = await setGiftAnonymous(db, SECRET, BOB.id, id, false, ctx)
    expect(await removeReceivedGift(db, SECRET, ONE, anonymous.ok ? anonymous.gift.id : '', NOW)).toBe(true)
    for (const mode of [false, true]) {
      await expect(hangOrnament(db, github('bob'), SECRET, BOB, { to: 'maintainer-one', message: 'merry', anonymous: mode }, ctx))
        .rejects.toMatchObject({ status: 403, message: 'maintainer-one removed your ornament, so you cannot hang another.' })
    }
    expect(await listDeclinedOrnaments(db, SECRET, BOB.id)).toEqual([{ kind: 'ornament', to: { login: 'maintainer-one' } }])
    expect(await listDeclinedOrnaments(db, SECRET, CAROL.id)).toEqual([])
    await hangOrnament(db, github('carol'), SECRET, CAROL, { to: 'maintainer-one', message: 'thanks', anonymous: false }, ctx)
  })

  it('keeps nothing that names an anonymous sender, and shows the recipient nothing about them', async () => {
    const db = await createTestDatabase()
    await hangOrnament(db, github('bob'), SECRET, BOB, { to: 'maintainer-one', message: 'thanks', anonymous: true }, ctx)
    const received = await listReceivedGifts(db, ONE, later)
    expect(JSON.stringify(received)).not.toMatch(/bob|1002/)
    expect(await removeReceivedGift(db, SECRET, ONE, received.gifts[0]!.id, later)).toBe(true)
    const rows = await db.select().from(declinedSources)
    expect(rows).toHaveLength(1)
    expect(JSON.stringify(rows)).not.toMatch(/bob|1002/)
    expect(await listReceivedGifts(db, ONE, later)).toEqual({ summary: { presents: 0, ornaments: 0 }, gifts: [], optedOut: false })
  })
})

describe('a recipient removing a gift while its sender switches its mode', () => {
  it('removes it under its new ID', async () => {
    const db = await createTestDatabase()
    await placeAliceForOne(db)
    const [gift] = await listAccountGifts(db, ALICE.id, NOW)
    const racing = beforeGiftInsert(db, () => setGiftAnonymous(db, SECRET, ALICE.id, gift!.id, true, ctx), 'delete')
    expect(await removeReceivedGift(racing, SECRET, ONE, gift!.id, NOW)).toBe(true)
    expect(await listAccountGifts(db, ALICE.id, NOW)).toEqual([])
  })
})

describe('no gifts for me', () => {
  it('removes every gift for the account, pending ones included, refuses new ones, and allows them again when turned off', async () => {
    const db = await createTestDatabase()
    await placeAliceForOne(db)
    await hangOrnament(db, github('bob'), SECRET, BOB, { to: 'maintainer-one', message: 'thanks', anonymous: true }, ctx)
    await hangOrnament(db, github('bob'), SECRET, BOB, { to: 'helper', message: 'thanks', anonymous: false }, ctx)

    await setGiftOptOut(db, ONE, true)
    expect((await db.select().from(gifts)).map(g => g.recipientLogin)).toEqual(['helper'])
    expect(await db.select().from(giftOptOuts)).toEqual([{ accountId: ONE }])
    expect((await listReceivedGifts(db, ONE, later)).optedOut).toBe(true)

    const ref = (await aliceSponsorship(db)).id
    expect(await placePresents(db, github('alice'), SECRET, ALICE, [{ id: ref, anonymous: false }], ctx)).toMatchObject({ placed: [], optedOut: [ref] })
    await expect(hangOrnament(db, github('carol'), SECRET, CAROL, { to: 'maintainer-one', message: 'thanks', anonymous: false }, ctx))
      .rejects.toMatchObject({ status: 403, message: 'maintainer-one does not take gifts on this tree.' })

    await setGiftOptOut(db, ONE, false)
    expect(await aliceSponsorship(db)).toMatchObject({ declined: false })
    expect((await placePresents(db, github('alice'), SECRET, ALICE, [{ id: ref, anonymous: false }], ctx)).placed).toEqual([ref])
    await hangOrnament(db, github('bob'), SECRET, BOB, { to: 'maintainer-one', message: 'thanks', anonymous: false }, ctx)
    expect(await db.select().from(declinedSources)).toEqual([])
  })

  it('leaves no gift behind when gifts are turned off between the check and the insert', async () => {
    const db = await createTestDatabase()
    const ref = (await aliceSponsorship(db)).id
    const racing = beforeGiftInsert(db, () => setGiftOptOut(db, ONE, true))
    expect(await placePresents(racing, github('alice'), SECRET, ALICE, [{ id: ref, anonymous: false }], ctx)).toMatchObject({ placed: [], optedOut: [ref] })
    expect(await db.select().from(gifts)).toEqual([])
    expect(await readTotals(db)).toEqual(NO_TOTALS)

    await setGiftOptOut(db, ONE, false)
    const racingOrnament = beforeGiftInsert(db, () => setGiftOptOut(db, ONE, true))
    await expect(hangOrnament(racingOrnament, github('bob'), SECRET, BOB, { to: 'maintainer-one', message: 'thanks', anonymous: false }, ctx))
      .rejects.toMatchObject({ status: 403 })
    expect(await db.select().from(gifts)).toEqual([])
  })

  it('leaves no gift behind when the recipient removes it between the check and the insert', async () => {
    const db = await createTestDatabase()
    await placeAliceForOne(db)
    const [gift] = await listAccountGifts(db, ALICE.id, NOW)
    const ref = (await aliceSponsorship(db)).id
    const racing = beforeGiftInsert(db, () => removeReceivedGift(db, SECRET, ONE, gift!.id, NOW))
    expect(await placePresents(racing, github('alice'), SECRET, ALICE, [{ id: ref, anonymous: true }], ctx)).toMatchObject({ placed: [], declined: [ref] })
    expect(await db.select().from(gifts)).toEqual([])
    expect((await readTotals(db)).all.monthly).toEqual(ONE_TIER)
  })

  it('leaves no gift behind when placing races turning gifts off', async () => {
    const db = await createTestDatabase()
    const ref = (await aliceSponsorship(db)).id
    const gives = {
      present: (racing: Database) => placePresents(racing, github('alice'), SECRET, ALICE, [{ id: ref, anonymous: false }], ctx),
      ornament: (racing: Database) => hangOrnament(racing, github('bob'), SECRET, BOB, { to: 'maintainer-one', message: 'thanks', anonymous: false }, ctx).catch(() => null),
    }
    for (const [kind, give] of Object.entries(gives)) {
      for (let at = 1, ran = true; ran; at++) {
        await db.execute(sql`begin`)
        const racing = beforeStatement(db, at, () => setGiftOptOut(db, ONE, true))
        await give(racing.db)
        ran = racing.ran()
        if (!ran) await setGiftOptOut(db, ONE, true)
        expect(await db.select().from(gifts).where(eq(gifts.recipientId, ONE)), `${kind}, ${ran ? `before statement ${at}` : 'after'}`).toEqual([])
        await db.execute(sql`rollback`)
      }
    }
  })

  it('leaves no gift behind when placing again races the recipient removing it', async () => {
    const db = await createTestDatabase()
    await placeAliceForOne(db)
    const [gift] = await listAccountGifts(db, ALICE.id, NOW)
    const ref = (await aliceSponsorship(db)).id
    for (let at = 1, ran = true; ran; at++) {
      await db.execute(sql`begin`)
      const racing = beforeStatement(db, at, () => removeReceivedGift(db, SECRET, ONE, gift!.id, NOW))
      await placePresents(racing.db, github('alice'), SECRET, ALICE, [{ id: ref, anonymous: true }], ctx)
      ran = racing.ran()
      if (!ran) await removeReceivedGift(db, SECRET, ONE, gift!.id, NOW)
      const when = ran ? `before statement ${at}` : 'after'
      expect(await db.select().from(gifts).where(eq(gifts.recipientId, ONE)), when).toEqual([])
      expect((await readTotals(db)).all.monthly, when).toEqual(ONE_TIER)
      await db.execute(sql`rollback`)
    }
  })
})
