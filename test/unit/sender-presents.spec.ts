import { describe, expect, it } from 'vitest'
import './database-timeout'
import { MAX_SENDER_PRESENTS } from '../../shared/types/gift'
import { gifts } from '../../server/database/schema'
import { createPgliteDatabase } from '../../server/utils/database'
import { getSenderPresents, hasSenderPresents, listAccountGifts, removeGift, setGiftAnonymous } from '../../server/utils/gifts'
import { createGitHubClient } from '../../server/utils/github'
import { hangOrnament } from '../../server/utils/ornaments'
import { listAccountSponsorships, placePresents } from '../../server/utils/presents'
import type { PublishContext } from '../../server/utils/publish'
import { createFakeFetch } from '../fixtures/github/fake-github'
import { createWorld, NOW } from '../fixtures/github/world'

const SECRET = 'sender-presents-test-secret-long-enough'
const DAY = 24 * 60 * 60 * 1000
const ALICE = { id: 1001, login: 'alice', type: 'User' as const, avatarUrl: 'https://avatars.githubusercontent.com/u/1001?v=4' }
const BOB = { id: 1002, login: 'bob', type: 'User' as const, avatarUrl: 'https://avatars.githubusercontent.com/u/1002?v=4' }

const context: PublishContext = { now: () => NOW, random: () => 0.5, nonce: () => '0'.repeat(32) }
const github = (login: string) => createGitHubClient(`gho_${login}`, { fetch: createFakeFetch(createWorld()) })

async function place(db: Awaited<ReturnType<typeof createPgliteDatabase>>, recipients: Record<string, boolean>) {
  const sponsorships = await listAccountSponsorships(db, github('alice'), SECRET, ALICE)
  const requests = Object.entries(recipients).map(([login, anonymous]) => ({ id: sponsorships.find(s => s.to.login === login)!.id, anonymous }))
  await placePresents(db, github('alice'), SECRET, ALICE, requests, context)
}

describe('the presents a sender has put under the tree', () => {
  it('lists only their open presents, with the sender and a total', async () => {
    const db = await createPgliteDatabase()
    await place(db, { 'maintainer-one': false, 'tiny-org': true })

    const found = await getSenderPresents(db, 'alice', NOW)
    expect(found).toEqual({
      sender: { login: 'alice', type: 'User', avatarUrl: ALICE.avatarUrl },
      total: 1,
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
    })
    expect(JSON.stringify(found)).not.toContain('tiny-org')
  })

  it('finds the sender whatever the case of the login', async () => {
    const db = await createPgliteDatabase()
    await place(db, { 'maintainer-one': false })
    expect((await getSenderPresents(db, 'ALICE', NOW))?.sender.login).toBe('alice')
    expect(await hasSenderPresents(db, 'Alice', NOW)).toBe(true)
  })

  it('has nothing for an account with no open present', async () => {
    const db = await createPgliteDatabase()
    await place(db, { 'maintainer-one': true, 'tiny-org': true })
    await hangOrnament(db, github('bob'), SECRET, BOB, { to: 'maintainer-one', message: 'thanks', anonymous: false }, context)

    const later = new Date(NOW.getTime() + DAY)
    for (const login of ['alice', 'bob', 'nobody']) {
      expect(await getSenderPresents(db, login, later)).toBeNull()
      expect(await hasSenderPresents(db, login, later)).toBe(false)
    }
  })

  it('stops showing a present once it becomes anonymous', async () => {
    const db = await createPgliteDatabase()
    await place(db, { 'maintainer-one': false })
    const [present] = await listAccountGifts(db, ALICE.id, NOW)
    expect(await hasSenderPresents(db, 'alice', NOW)).toBe(true)

    await setGiftAnonymous(db, SECRET, ALICE.id, present!.id, true, context)
    expect(await getSenderPresents(db, 'alice', NOW)).toBeNull()
    expect(await getSenderPresents(db, 'alice', new Date(NOW.getTime() + DAY))).toBeNull()
  })

  it('stops showing a present once it is removed', async () => {
    const db = await createPgliteDatabase()
    await place(db, { 'maintainer-one': false })
    const [present] = await listAccountGifts(db, ALICE.id, NOW)

    await removeGift(db, ALICE.id, present!.id)
    expect(await hasSenderPresents(db, 'alice', NOW)).toBe(false)
  })

  it('shows the account that most recently used a login, not one that used it before', async () => {
    const db = await createPgliteDatabase()
    await place(db, { 'maintainer-one': false })
    await db.insert(gifts).values({
      id: 'f'.repeat(20),
      kind: 'present',
      senderId: 5555,
      senderLogin: 'Alice',
      senderType: 'User',
      senderAvatarUrl: 'https://avatars.githubusercontent.com/u/5555?v=4',
      recipientId: 2002,
      recipientLogin: 'maintainer-two',
      recipientType: 'User',
      recipientAvatarUrl: 'https://avatars.githubusercontent.com/u/2002?v=4',
      anonymous: false,
      sinceYear: 2020,
      placedAt: NOW,
      publishAt: NOW,
      sourceHash: 'newer-holder',
    })

    const found = await getSenderPresents(db, 'alice', NOW)
    expect(found?.sender).toMatchObject({ login: 'Alice', avatarUrl: expect.stringContaining('5555') })
    expect(found?.presents.map(p => p.to.login)).toEqual(['maintainer-two'])
  })

  it('returns at most the first presents by ID, and counts them all', async () => {
    const db = await createPgliteDatabase()
    const count = MAX_SENDER_PRESENTS + 5
    const id = (i: number) => i.toString(16).padStart(20, '0')
    await db.insert(gifts).values(Array.from({ length: count }, (_, i) => ({
      id: id(i),
      kind: 'present' as const,
      senderId: 1001,
      senderLogin: 'alice',
      senderType: 'User' as const,
      senderAvatarUrl: ALICE.avatarUrl,
      recipientId: 3000 + i,
      recipientLogin: `maintainer-${i}`,
      recipientType: 'User' as const,
      recipientAvatarUrl: 'https://avatars.githubusercontent.com/u/1?v=4',
      anonymous: false,
      sinceYear: 2020,
      placedAt: NOW,
      publishAt: NOW,
      sourceHash: `source-${i}`,
    })))

    const found = await getSenderPresents(db, 'alice', NOW)
    expect(found?.total).toBe(count)
    expect(found?.presents.map(p => p.id)).toEqual(Array.from({ length: MAX_SENDER_PRESENTS }, (_, i) => id(i)))
  })
})
