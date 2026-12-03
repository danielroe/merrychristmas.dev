import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import './database-timeout'
import { SENDER_PRESENTS_PAGE_OVERFLOW, SENDER_PRESENTS_PAGE_SIZE } from '../../shared/types/gift'
import { gifts, senderLogins } from '../../server/database/schema'
import { createPgliteDatabase } from '../../server/utils/database'
import { getSenderPresents, listAccountGifts, removeGift, senderPresentsDigest, setGiftAnonymous } from '../../server/utils/gifts'
import { createGitHubClient } from '../../server/utils/github'
import { hangOrnament } from '../../server/utils/ornaments'
import { listAccountSponsorships, placePresents } from '../../server/utils/presents'
import type { PublishContext } from '../../server/utils/publish'
import { recordSenderLogin, resolveSenderAccount } from '../../server/utils/sender-logins'
import type { SenderAccount } from '../../server/utils/sender-logins'
import { createFakeFetch } from '../fixtures/github/fake-github'
import { createWorld, NOW } from '../fixtures/github/world'

const SECRET = 'sender-presents-test-secret-long-enough'
const DAY = 24 * 60 * 60 * 1000
const ALICE = { id: 1001, login: 'alice', type: 'User' as const, avatarUrl: 'https://avatars.githubusercontent.com/u/1001?v=4' }
const BOB = { id: 1002, login: 'bob', type: 'User' as const, avatarUrl: 'https://avatars.githubusercontent.com/u/1002?v=4' }
const NEWCOMER = { id: 3001, login: 'newcomer', type: 'User' as const, avatarUrl: 'https://avatars.githubusercontent.com/u/3001?v=4' }

const context: PublishContext = { now: () => NOW, random: () => 0.5, nonce: () => '0'.repeat(32) }
const github = (login: string) => createGitHubClient(`gho_${login}`, { fetch: createFakeFetch(createWorld()) })

async function place(db: Awaited<ReturnType<typeof createPgliteDatabase>>, recipients: Record<string, boolean>) {
  const sponsorships = await listAccountSponsorships(db, github('alice'), SECRET, ALICE)
  const requests = Object.entries(recipients).map(([login, anonymous]) => ({ id: sponsorships.find(s => s.to.login === login)!.id, anonymous }))
  await placePresents(db, github('alice'), SECRET, ALICE, requests, context)
}

/** A present an account placed, as the site stores it. */
function placedBy(sender: SenderAccount, i: number) {
  return {
    id: i.toString(16).padStart(20, '0'),
    kind: 'present' as const,
    senderId: sender.id,
    senderLogin: sender.login,
    senderType: sender.type,
    senderAvatarUrl: sender.avatarUrl,
    recipientId: 3000 + i,
    recipientLogin: `maintainer-${i}`,
    recipientType: 'User' as const,
    recipientAvatarUrl: 'https://avatars.githubusercontent.com/u/1?v=4',
    anonymous: false,
    sinceYear: 2020,
    placedAt: NOW,
    publishAt: NOW,
    sourceHash: `source-${sender.id}-${i}`,
  }
}

describe('the presents a sender has put under the tree', () => {
  it('records the sender of a public present at the moment it is placed', async () => {
    const db = await createPgliteDatabase()
    await place(db, { 'maintainer-one': false })

    expect((await getSenderPresents(db, 'alice', NOW))?.presents.map(p => p.to.login)).toEqual(['maintainer-one'])
    expect(await resolveSenderAccount(db, 'Alice')).toMatchObject({ id: ALICE.id, login: 'alice' })
  })

  it('records nothing for an account whose presents are all anonymous', async () => {
    const db = await createPgliteDatabase()
    await place(db, { 'maintainer-one': true })

    expect(await db.select().from(senderLogins)).toEqual([])
    expect(await getSenderPresents(db, 'alice', new Date(NOW.getTime() + DAY))).toBeNull()
  })

  it('records nothing when an anonymous present becomes public', async () => {
    const db = await createPgliteDatabase()
    await place(db, { 'maintainer-one': true })

    const later = new Date(NOW.getTime() + DAY)
    expect(await getSenderPresents(db, 'alice', later)).toBeNull()
    expect(await senderPresentsDigest(db, ALICE.id, later)).toBeNull()
    expect(await db.select().from(senderLogins)).toEqual([])
  })

  it('lists only their open presents, with the sender and a total', async () => {
    const db = await createPgliteDatabase()
    await place(db, { 'maintainer-one': false, 'tiny-org': true })

    const found = await getSenderPresents(db, 'alice', NOW)
    expect(found).toEqual({
      sender: { login: 'alice', type: 'User', avatarUrl: ALICE.avatarUrl },
      total: 1,
      remaining: 0,
      presents: [{
        id: expect.stringMatching(/^[0-9a-f]{20}$/),
        kind: 'present',
        anonymous: false,
        placedAt: '2026-12-01T00:00:00.000Z',
        to: { login: 'maintainer-one', type: 'User', avatarUrl: expect.any(String) },
        from: { login: 'alice', type: 'User', avatarUrl: ALICE.avatarUrl },
        since: 2022,
        isNew: false,
      }],
      nextCursor: null,
    })
    expect(JSON.stringify(found)).not.toContain('tiny-org')
  })

  it('finds the sender whatever the case of the login', async () => {
    const db = await createPgliteDatabase()
    await place(db, { 'maintainer-one': false })
    expect((await getSenderPresents(db, 'ALICE', NOW))?.sender.login).toBe('alice')
    expect((await resolveSenderAccount(db, 'Alice'))?.id).toBe(ALICE.id)
    expect(await getSenderPresents(db, 'Alice', NOW)).not.toBeNull()
  })

  it('has nothing for an account with no open present', async () => {
    const db = await createPgliteDatabase()
    await place(db, { 'maintainer-one': true, 'tiny-org': true })
    await hangOrnament(db, github('bob'), SECRET, BOB, { to: 'maintainer-one', message: 'thanks', anonymous: false }, context)

    const later = new Date(NOW.getTime() + DAY)
    for (const login of ['alice', 'bob', 'nobody']) {
      expect(await getSenderPresents(db, login, later)).toBeNull()
    }
    expect(await senderPresentsDigest(db, ALICE.id, later)).toBeNull()
  })

  it('never lists an anonymous present, before or after it becomes public', async () => {
    const db = await createPgliteDatabase()
    await place(db, { 'maintainer-one': false, 'tiny-org': true })
    const digest = await senderPresentsDigest(db, ALICE.id, NOW)

    for (const later of [new Date(NOW.getTime() + 30 * 60 * 1000), new Date(NOW.getTime() + DAY)]) {
      const found = await getSenderPresents(db, 'alice', later)
      expect(found?.total).toBe(1)
      expect(found?.presents.map(p => p.to.login)).toEqual(['maintainer-one'])
      expect(JSON.stringify(found)).not.toContain('tiny-org')
      expect(await senderPresentsDigest(db, ALICE.id, later)).toBe(digest)
    }
  })

  it('stops showing a present once it becomes anonymous', async () => {
    const db = await createPgliteDatabase()
    await place(db, { 'maintainer-one': false })
    const [present] = await listAccountGifts(db, ALICE.id, NOW)
    expect(await senderPresentsDigest(db, ALICE.id, NOW)).not.toBeNull()

    await setGiftAnonymous(db, SECRET, ALICE.id, present!.id, true, context)
    expect(await getSenderPresents(db, 'alice', NOW)).toBeNull()
    expect(await getSenderPresents(db, 'alice', new Date(NOW.getTime() + DAY))).toBeNull()
    expect(await senderPresentsDigest(db, ALICE.id, new Date(NOW.getTime() + DAY))).toBeNull()
  })

  it('stops showing a present once it is removed', async () => {
    const db = await createPgliteDatabase()
    await place(db, { 'maintainer-one': false })
    const [present] = await listAccountGifts(db, ALICE.id, NOW)

    await removeGift(db, ALICE.id, present!.id)
    expect(await getSenderPresents(db, 'alice', NOW)).toBeNull()
  })

  it('follows an account that renames, and leaves its old login with nothing', async () => {
    const db = await createPgliteDatabase()
    await place(db, { 'maintainer-one': false })
    const before = await getSenderPresents(db, 'alice', NOW)

    const renamed = { ...ALICE, login: 'alice-renamed' }
    await recordSenderLogin(db, renamed, NOW)

    expect(await getSenderPresents(db, 'alice', NOW)).toBeNull()
    const after = await getSenderPresents(db, 'alice-renamed', NOW)
    expect(after?.sender.login).toBe('alice-renamed')
    expect(after?.presents.map(p => p.id)).toEqual(before?.presents.map(p => p.id))
    expect(after?.presents.map(p => p.from.login)).toEqual(['alice-renamed'])
    expect((await listAccountGifts(db, ALICE.id, NOW)).map(gift => gift.to.login)).toEqual(['maintainer-one'])
  })

  it('does not serve a previous holder\'s presents to the account that took their old login', async () => {
    const db = await createPgliteDatabase()
    await place(db, { 'maintainer-one': false })
    const renamed = { ...ALICE, login: 'alice-renamed' }
    await recordSenderLogin(db, renamed, NOW)

    const taker = { ...NEWCOMER, login: 'alice' }
    await recordSenderLogin(db, taker, NOW)

    expect(await getSenderPresents(db, 'alice', NOW)).toBeNull()
    expect((await getSenderPresents(db, 'alice-renamed', NOW))?.presents.map(p => p.to.login)).toEqual(['maintainer-one'])
  })

  it('gives a login both accounts held in turn to the account that holds it now', async () => {
    const db = await createPgliteDatabase()
    await db.insert(gifts).values(placedBy(BOB, 1))
    await recordSenderLogin(db, BOB, NOW)

    const renamed = { ...BOB, login: 'robert' }
    await recordSenderLogin(db, renamed, NOW)

    const taker = { ...NEWCOMER, login: 'bob' }
    await db.insert(gifts).values(placedBy(taker, 2))
    await recordSenderLogin(db, taker, NOW)
    expect((await getSenderPresents(db, 'bob', NOW))?.presents.map(p => p.to.login)).toEqual(['maintainer-2'])

    const takerRenamed = { ...taker, login: 'carol' }
    await recordSenderLogin(db, takerRenamed, NOW)

    expect(await getSenderPresents(db, 'bob', NOW)).toBeNull()
    expect((await getSenderPresents(db, 'carol', NOW))?.presents.map(p => p.to.login)).toEqual(['maintainer-2'])
    expect((await getSenderPresents(db, 'robert', NOW))?.presents.map(p => p.to.login)).toEqual(['maintainer-1'])
  })

  it('pages through the presents by ID, and gives the count of the rest', async () => {
    const db = await createPgliteDatabase()
    const tail = SENDER_PRESENTS_PAGE_OVERFLOW + 1
    const count = SENDER_PRESENTS_PAGE_SIZE * 2 + tail
    await db.insert(gifts).values(Array.from({ length: count }, (_, i) => placedBy(ALICE, i)))
    await recordSenderLogin(db, ALICE, NOW)

    const first = await getSenderPresents(db, 'alice', NOW)
    expect(first?.total).toBe(count)
    expect(first?.presents.map(p => p.id)).toEqual(Array.from({ length: SENDER_PRESENTS_PAGE_SIZE }, (_, i) => i.toString(16).padStart(20, '0')))
    expect(first?.remaining).toBe(count - SENDER_PRESENTS_PAGE_SIZE)
    expect(first?.nextCursor).toBe(first?.presents.at(-1)!.id)

    const second = await getSenderPresents(db, 'alice', NOW, first!.nextCursor!)
    expect(second?.presents).toHaveLength(SENDER_PRESENTS_PAGE_SIZE)
    expect(second?.remaining).toBe(tail)
    expect(second?.presents[0]!.id > first!.presents.at(-1)!.id).toBe(true)

    const last = await getSenderPresents(db, 'alice', NOW, second!.nextCursor!)
    expect(last?.presents).toHaveLength(tail)
    expect(last?.remaining).toBe(0)
    expect(last?.nextCursor).toBeNull()

    const past = await getSenderPresents(db, 'alice', NOW, last!.presents.at(-1)!.id)
    expect(past?.presents).toEqual([])
    expect(past?.remaining).toBe(0)
    expect(past?.nextCursor).toBeNull()
  })

  it('absorbs a small trailing remainder onto the final page instead of leaving a near-empty page', async () => {
    for (const count of [SENDER_PRESENTS_PAGE_SIZE + 1, SENDER_PRESENTS_PAGE_SIZE + SENDER_PRESENTS_PAGE_OVERFLOW]) {
      const db = await createPgliteDatabase()
      await db.insert(gifts).values(Array.from({ length: count }, (_, i) => placedBy(ALICE, i)))
      await recordSenderLogin(db, ALICE, NOW)

      const page = await getSenderPresents(db, 'alice', NOW)
      expect(page?.total).toBe(count)
      expect(page?.presents).toHaveLength(count)
      expect(page?.remaining).toBe(0)
      expect(page?.nextCursor).toBeNull()
    }

    const db = await createPgliteDatabase()
    const split = SENDER_PRESENTS_PAGE_SIZE + SENDER_PRESENTS_PAGE_OVERFLOW + 1
    await db.insert(gifts).values(Array.from({ length: split }, (_, i) => placedBy(ALICE, i)))
    await recordSenderLogin(db, ALICE, NOW)

    const first = await getSenderPresents(db, 'alice', NOW)
    expect(first?.presents).toHaveLength(SENDER_PRESENTS_PAGE_SIZE)
    expect(first?.remaining).toBe(SENDER_PRESENTS_PAGE_OVERFLOW + 1)
    expect(first?.nextCursor).toBe(first?.presents.at(-1)!.id)

    const second = await getSenderPresents(db, 'alice', NOW, first!.nextCursor!)
    expect(second?.presents).toHaveLength(SENDER_PRESENTS_PAGE_OVERFLOW + 1)
    expect(second?.remaining).toBe(0)
    expect(second?.nextCursor).toBeNull()

    const dbMulti = await createPgliteDatabase()
    const absorbedSecond = SENDER_PRESENTS_PAGE_SIZE * 2 + SENDER_PRESENTS_PAGE_OVERFLOW
    await dbMulti.insert(gifts).values(Array.from({ length: absorbedSecond }, (_, i) => placedBy(ALICE, i)))
    await recordSenderLogin(dbMulti, ALICE, NOW)

    const pageOne = await getSenderPresents(dbMulti, 'alice', NOW)
    expect(pageOne?.presents).toHaveLength(SENDER_PRESENTS_PAGE_SIZE)
    expect(pageOne?.remaining).toBe(SENDER_PRESENTS_PAGE_SIZE + SENDER_PRESENTS_PAGE_OVERFLOW)

    const pageTwo = await getSenderPresents(dbMulti, 'alice', NOW, pageOne!.nextCursor!)
    expect(pageTwo?.presents).toHaveLength(SENDER_PRESENTS_PAGE_SIZE + SENDER_PRESENTS_PAGE_OVERFLOW)
    expect(pageTwo?.remaining).toBe(0)
    expect(pageTwo?.nextCursor).toBeNull()
  })

  it('keys the share image on the set of presents it draws', async () => {
    const db = await createPgliteDatabase()
    await place(db, { 'maintainer-one': false })
    const key = await senderPresentsDigest(db, ALICE.id, NOW)
    expect(key).toMatch(/^1:[0-9a-f]{32}$/)
    expect(await senderPresentsDigest(db, ALICE.id, NOW)).toBe(key)

    const added = placedBy(ALICE, 99)
    await db.insert(gifts).values(added)
    expect(await senderPresentsDigest(db, ALICE.id, NOW)).not.toBe(key)

    await db.delete(gifts).where(eq(gifts.id, added.id))
    expect(await senderPresentsDigest(db, ALICE.id, NOW)).toBe(key)
  })
})
