import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import './database-timeout'
import { gifts } from '../../server/database/schema'
import { createPgliteDatabase } from '../../server/utils/database'
import { listAccountGifts, listReceivedGifts, removeGift, setGiftAnonymous } from '../../server/utils/gifts'
import { createGitHubClient } from '../../server/utils/github'
import { hangOrnament } from '../../server/utils/ornaments'
import { listAccountSponsorships, placePresents } from '../../server/utils/presents'
import type { PublishContext } from '../../server/utils/publish'
import { createFakeFetch } from '../fixtures/github/fake-github'
import { anonymousGiftsAfterDelay } from '../fixtures/received'
import { createWorld, NOW } from '../fixtures/github/world'

const SECRET = 'received-test-secret-that-is-long-enough'
const HOUR = 60 * 60 * 1000
const ALICE = { id: 1001, login: 'alice', type: 'User' as const, avatarUrl: 'https://avatars.githubusercontent.com/u/1001?v=4' }
const BOB = { id: 1002, login: 'bob', type: 'User' as const, avatarUrl: 'https://avatars.githubusercontent.com/u/1002?v=4' }
const MAINTAINER_ONE = 2001

function context(): PublishContext & { advance: (ms: number) => void, at: (ms: number) => Date } {
  let time = NOW.getTime()
  return {
    now: () => new Date(time),
    random: () => 0.5,
    nonce: () => '0'.repeat(32),
    advance: (ms) => {
      time += ms
    },
    at: ms => new Date(NOW.getTime() + ms),
  }
}

const github = (login: string) => createGitHubClient(`gho_${login}`, { fetch: createFakeFetch(createWorld()) })

async function placeAlicePresentForOne(db: Awaited<ReturnType<typeof createPgliteDatabase>>, anonymous: boolean, ctx: PublishContext) {
  const ref = (await listAccountSponsorships(db, github('alice'), SECRET, ALICE)).find(s => s.to.login === 'maintainer-one')!.id
  await placePresents(db, github('alice'), SECRET, ALICE, [{ id: ref, anonymous }], ctx)
  return (await listAccountGifts(db, ALICE.id, ctx.now())).find(g => g.to.login === 'maintainer-one')!
}

describe('gifts received by an account', () => {
  it('returns open gifts in full and summarises only what it returns', async () => {
    const db = await createPgliteDatabase()
    const ctx = context()
    const present = await placeAlicePresentForOne(db, false, ctx)
    await hangOrnament(db, github('bob'), SECRET, BOB, { to: 'maintainer-one', message: 'thanks', anonymous: false }, ctx)

    const received = await listReceivedGifts(db, MAINTAINER_ONE, ctx.at(0))
    expect(received.summary).toEqual({ presents: 1, ornaments: 1 })
    expect(received.gifts.find(g => g.id === present.id)).toEqual({
      id: present.id,
      kind: 'present',
      anonymous: false,
      placedAt: '2026-12-01T00:00:00.000Z',
      to: { login: 'maintainer-one', type: 'User', avatarUrl: expect.any(String) },
      from: { login: 'alice', type: 'User', avatarUrl: ALICE.avatarUrl },
      since: 2022,
      isNew: false,
    })
    expect(received.gifts.find(g => g.kind === 'ornament')).toMatchObject({ anonymous: false, message: 'thanks', from: { login: 'bob' } })
    expect(received.gifts.map(g => g.id)).toEqual(received.gifts.map(g => g.id).sort())
  })

  it('leaves a pending anonymous gift out and uncounted, then returns it without anything about the sender', async () => {
    const db = await createPgliteDatabase()
    const ctx = context()
    const present = await placeAlicePresentForOne(db, true, ctx)
    await hangOrnament(db, github('bob'), SECRET, BOB, { to: 'maintainer-one', message: 'unstuck', anonymous: true }, ctx)

    expect(await listReceivedGifts(db, MAINTAINER_ONE, ctx.at(0))).toEqual({ summary: { presents: 0, ornaments: 0 }, gifts: [], optedOut: false })

    const later = await listReceivedGifts(db, MAINTAINER_ONE, new Date(present.publishAt!))
    expect(later.summary).toEqual({ presents: 1, ornaments: 1 })
    const anonymousPresent = later.gifts.find(g => g.kind === 'present')!
    const anonymousOrnament = later.gifts.find(g => g.kind === 'ornament')!
    const to = { login: 'maintainer-one', type: 'User', avatarUrl: 'https://avatars.githubusercontent.com/u/2001?v=4' }
    expect(anonymousPresent).toEqual({ id: present.id, kind: 'present', anonymous: true, placedAt: '2026-12-01T00:00:00.000Z', to })
    expect(Object.keys(anonymousOrnament).sort()).toEqual(['anonymous', 'id', 'kind', 'message', 'placedAt', 'to'])
    expect(anonymousOrnament).toMatchObject({ anonymous: true, message: 'unstuck', to })
    expect(later).toEqual(anonymousGiftsAfterDelay)
    const body = JSON.stringify(later)
    for (const leak of ['alice', 'bob', 'since', 'isNew', '1001', '1002', 'from', 'u/1001', 'u/1002']) {
      expect(body).not.toContain(leak)
    }
  })

  it('matches on the account ID, not the stored login', async () => {
    const db = await createPgliteDatabase()
    const ctx = context()
    const present = await placeAlicePresentForOne(db, false, ctx)
    await db.update(gifts).set({ recipientLogin: 'maintainer-one-renamed' }).where(eq(gifts.id, present.id))
    expect((await listReceivedGifts(db, MAINTAINER_ONE, ctx.at(0))).gifts.map(g => g.id)).toEqual([present.id])

    await db.update(gifts).set({ recipientLogin: 'maintainer-two', recipientId: 9999 }).where(eq(gifts.id, present.id))
    expect((await listReceivedGifts(db, 2002, ctx.at(0))).gifts).toEqual([])
    expect((await listReceivedGifts(db, MAINTAINER_ONE, ctx.at(0))).gifts).toEqual([])
  })

  it('drops a gift the sender removes', async () => {
    const db = await createPgliteDatabase()
    const ctx = context()
    const present = await placeAlicePresentForOne(db, false, ctx)
    expect(await removeGift(db, ALICE.id, present.id)).toBe(true)
    expect(await listReceivedGifts(db, MAINTAINER_ONE, ctx.at(0))).toEqual({ summary: { presents: 0, ornaments: 0 }, gifts: [], optedOut: false })
  })

  it('hides a gift switched to anonymous until its new delay passes, then returns it without the sender', async () => {
    const db = await createPgliteDatabase()
    const ctx = context()
    const present = await placeAlicePresentForOne(db, false, ctx)
    ctx.advance(HOUR)
    const switched = await setGiftAnonymous(db, SECRET, ALICE.id, present.id, true, ctx)
    const anonymous = switched.ok ? switched.gift : null

    expect((await listReceivedGifts(db, MAINTAINER_ONE, ctx.at(HOUR))).gifts).toEqual([])
    expect((await listReceivedGifts(db, MAINTAINER_ONE, new Date(Date.parse(anonymous!.publishAt!) - 1))).summary.presents).toBe(0)
    const after = await listReceivedGifts(db, MAINTAINER_ONE, new Date(anonymous!.publishAt!))
    expect(after.gifts).toEqual([{ id: anonymous!.id, kind: 'present', anonymous: true, placedAt: '2026-12-01T00:00:00.000Z', to: { login: 'maintainer-one', type: 'User', avatarUrl: expect.any(String) } }])
    expect(JSON.stringify(after)).not.toMatch(/alice|since|isNew|from/)
  })
})
