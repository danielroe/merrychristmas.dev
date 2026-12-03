import { describe, expect, it } from 'vitest'
import './database-timeout'
import { gifts } from '../../server/database/schema'
import { createPgliteDatabase } from '../../server/utils/database'
import type { Database } from '../../server/utils/database'
import { getGift, getTreeSnapshot, getTreeStats, listAccountGifts, listGifts, removeGift, setGiftAnonymous } from '../../server/utils/gifts'
import { createSourceHash, ornamentSourceKey } from '../../server/utils/gift-id'
import { createGitHubClient } from '../../server/utils/github'
import { hangOrnament } from '../../server/utils/ornaments'
import { listAccountSponsorships, placePresents } from '../../server/utils/presents'
import { ANONYMOUS_PUBLISH_DELAY_MAX, ANONYMOUS_PUBLISH_DELAY_MIN, cryptoRandom, publishAt } from '../../server/utils/publish'
import type { PublishContext } from '../../server/utils/publish'
import { createFakeFetch } from '../fixtures/github/fake-github'
import type { FakeRequest } from '../fixtures/github/fake-github'
import { createWorld, NOW } from '../fixtures/github/world'

const SECRET = 'publish-test-secret-that-is-long-enough'
const HOUR = 60 * 60 * 1000
const ALICE = { id: 1001, login: 'alice', type: 'User' as const, avatarUrl: 'https://avatars.githubusercontent.com/u/1001?v=4' }

function clock(randoms: number[]) {
  let time = NOW.getTime()
  const context: PublishContext = {
    now: () => new Date(time),
    random: () => randoms.shift() ?? 0.5,
  }
  return {
    context,
    at: (offset: number) => new Date(NOW.getTime() + offset),
    advance: (ms: number) => {
      time += ms
    },
  }
}

const github = () => createGitHubClient('gho_alice', { fetch: createFakeFetch(createWorld()) })

async function publicIds(db: Database, now: Date) {
  const tree = await getTreeSnapshot(db, now)
  const list = await listGifts(db, { limit: 100 }, now)
  return { tree, treeIds: [...tree.presents, ...tree.ornaments].sort(), listIds: list.items.map(g => g.id).sort() }
}

async function placeAliceBatch(db: Database, context: PublishContext) {
  const sponsorships = await listAccountSponsorships(db, github(), SECRET, ALICE)
  const ref = (login: string) => sponsorships.find(s => s.to.login === login)!.id
  await placePresents(db, github(), SECRET, ALICE, [
    { id: ref('maintainer-one'), anonymous: false },
    { id: ref('tiny-org'), anonymous: true },
    { id: ref('maintainer-two'), anonymous: false },
  ], context)
  const placed = await listAccountGifts(db, ALICE.id, context.now())
  return {
    open: placed.find(g => g.to.login === 'maintainer-one')!,
    chosen: placed.find(g => g.to.login === 'tiny-org')!,
    forced: placed.find(g => g.to.login === 'maintainer-two')!,
  }
}

describe('the publication delay', () => {
  it('draws each delay between one and six hours', () => {
    const context = { now: () => NOW, random: () => 0 }
    expect(publishAt(true, context).getTime() - NOW.getTime()).toBe(ANONYMOUS_PUBLISH_DELAY_MIN)
    expect(publishAt(true, { ...context, random: () => 0.999999 }).getTime() - NOW.getTime()).toBeLessThan(ANONYMOUS_PUBLISH_DELAY_MAX)
    expect(publishAt(false, context)).toEqual(NOW)
    expect(ANONYMOUS_PUBLISH_DELAY_MIN).toBe(HOUR)
    expect(ANONYMOUS_PUBLISH_DELAY_MAX).toBe(6 * HOUR)
    for (let i = 0; i < 1000; i++) {
      const value = cryptoRandom()
      expect(value).toBeGreaterThanOrEqual(0)
      expect(value).toBeLessThan(1)
    }
  })

  it('keeps each anonymous gift of a mixed batch out of every public route until its own time', async () => {
    const db = await createPgliteDatabase()
    const { context, at } = clock([0.1, 0.8])
    const { open, chosen, forced } = await placeAliceBatch(db, context)
    expect(chosen.anonymous && forced.anonymous).toBe(true)
    expect(chosen.pending && forced.pending).toBe(true)
    expect(open.pending).toBe(false)

    const chosenAt = new Date(chosen.publishAt!)
    const forcedAt = new Date(forced.publishAt!)
    expect(chosenAt.getTime()).toBe(at(HOUR + 0.1 * 5 * HOUR).getTime())
    expect(forcedAt.getTime()).toBe(at(HOUR + 0.8 * 5 * HOUR).getTime())

    const now = await publicIds(db, at(0))
    expect(now.treeIds).toEqual([open.id])
    expect(now.listIds).toEqual([open.id])
    expect(now.tree.stats).toEqual({ presents: 1, ornaments: 0, newThisChristmas: 0 })
    expect(await getGift(db, chosen.id, at(0))).toBeNull()
    expect(await getGift(db, forced.id, at(0))).toBeNull()

    const between = new Date(chosenAt.getTime() + 1)
    const middle = await publicIds(db, between)
    expect(middle.treeIds).toEqual([open.id, chosen.id].sort())
    expect(middle.tree.stats).toEqual({ presents: 2, ornaments: 0, newThisChristmas: 1 })
    expect(await getGift(db, forced.id, between)).toBeNull()
    expect(await getGift(db, chosen.id, between)).toEqual({
      id: chosen.id,
      kind: 'present',
      anonymous: true,
      placedAt: `${chosenAt.toISOString().slice(0, 10)}T00:00:00.000Z`,
      to: { login: 'tiny-org', type: 'Organization', avatarUrl: 'https://avatars.githubusercontent.com/u/3001?v=4', x: 'tinyorg', hasSponsorsListing: true },
    })

    const later = await publicIds(db, forcedAt)
    expect(later.listIds).toEqual([open.id, chosen.id, forced.id].sort())
    expect(later.tree.stats.presents).toBe(3)
  })

  it('shows a published anonymous gift\'s recipient on every public route, and never its sender, start year or newness', async () => {
    const db = await createPgliteDatabase()
    const { context, at } = clock([0.1, 0.8])
    const { open, chosen, forced } = await placeAliceBatch(db, context)
    await hangOrnament(db, github(), SECRET, ALICE, { to: 'helper', message: 'unstuck', anonymous: true }, context)
    const later = at(7 * HOUR)

    const list = await listGifts(db, { limit: 100 }, later)
    const anonymous = list.items.filter(g => g.anonymous)
    expect(anonymous.map(g => [g.kind, g.to.login]).sort()).toEqual([['ornament', 'helper'], ['present', 'maintainer-two'], ['present', 'tiny-org']])
    expect(anonymous.find(g => g.kind === 'ornament')).toMatchObject({ message: 'unstuck' })
    const bodies = [
      JSON.stringify(anonymous),
      JSON.stringify(await getGift(db, chosen.id, later)),
      JSON.stringify(await getGift(db, forced.id, later)),
      JSON.stringify((await listGifts(db, { limit: 100, q: 'tiny' }, later)).items),
      JSON.stringify((await listGifts(db, { limit: 100, kind: 'ornament' }, later)).items),
    ]
    for (const body of bodies) {
      expect(body).not.toMatch(/alice|u\/1001|"from"|since|isNew/)
    }
    expect(JSON.stringify(await getGift(db, open.id, later))).toContain('alice')
  })

  it('matches an anonymous gift in search by its recipient only, never by its sender', async () => {
    const db = await createPgliteDatabase()
    const { context, at } = clock([0.1, 0.8])
    const { open, chosen, forced } = await placeAliceBatch(db, context)
    const later = at(7 * HOUR)
    const search = async (q: string) => (await listGifts(db, { limit: 100, q }, later)).items.map(g => g.id).sort()
    expect(await search('alice')).toEqual([open.id])
    expect(await search('ALI')).toEqual([open.id])
    expect(await search('tiny-org')).toEqual([chosen.id])
    expect(await search('maintainer')).toEqual([open.id, forced.id].sort())
  })

  it('gives a gift a new ID when it turns anonymous, hides the old one at once and shows the new one after the delay', async () => {
    const db = await createPgliteDatabase()
    const { context, at, advance } = clock([0.5])
    const { open } = await placeAliceBatch(db, context)
    expect(await getGift(db, open.id, at(0))).toMatchObject({ anonymous: false })

    const switched = await setGiftAnonymous(db, SECRET, ALICE.id, open.id, true, context)
    expect(switched.ok).toBe(true)
    const anonymous = switched.ok ? switched.gift : null
    expect(anonymous!.id).not.toBe(open.id)
    expect(anonymous!.pending).toBe(true)

    for (const now of [at(0), at(7 * HOUR)]) {
      expect(await getGift(db, open.id, now)).toBeNull()
      const ids = await publicIds(db, now)
      expect(ids.treeIds).not.toContain(open.id)
      expect(ids.listIds).not.toContain(open.id)
    }
    expect(await getGift(db, anonymous!.id, at(0))).toBeNull()
    expect((await publicIds(db, at(0))).treeIds).not.toContain(anonymous!.id)
    expect(await getGift(db, anonymous!.id, new Date(anonymous!.publishAt!))).toMatchObject({ anonymous: true })

    advance(2 * HOUR)
    const back = await setGiftAnonymous(db, SECRET, ALICE.id, anonymous!.id, false, context)
    expect(back.ok && back.gift).toMatchObject({ id: open.id, anonymous: false, pending: false, publishAt: null })
    expect(await getGift(db, anonymous!.id, at(2 * HOUR))).toBeNull()
    expect(await getGift(db, open.id, at(2 * HOUR))).toMatchObject({ anonymous: false, placedAt: '2026-12-01T00:00:00.000Z' })

    advance(8 * HOUR)
    const nextDay = await setGiftAnonymous(db, SECRET, ALICE.id, open.id, true, context)
    const nextDayId = nextDay.ok ? nextDay.gift.id : ''
    expect(await getGift(db, nextDayId, at(17 * HOUR))).toEqual({
      id: nextDayId,
      kind: 'present',
      anonymous: true,
      placedAt: '2026-12-02T00:00:00.000Z',
      to: { login: 'maintainer-one', type: 'User', avatarUrl: expect.any(String), bluesky: 'maintainer-one.bsky.social', x: 'maintainer_one', hasSponsorsListing: true },
    })
  })

  it('gives a gift a fresh anonymous ID every time it becomes anonymous, and always the same public ID', async () => {
    const db = await createPgliteDatabase()
    const { context } = clock([])
    const { open, chosen } = await placeAliceBatch(db, context)
    const ornament = await hangOrnament(db, github(), SECRET, ALICE, { to: 'helper', message: 'thanks', anonymous: true }, context)
    const anonymousIds = new Set([chosen.id, ornament.id])
    let present = open.id
    let hung = ornament.id
    for (let round = 0; round < 3; round++) {
      const presentAnonymous = await setGiftAnonymous(db, SECRET, ALICE.id, present, true, context)
      const ornamentPublic = await setGiftAnonymous(db, SECRET, ALICE.id, hung, false, context)
      expect(ornamentPublic.ok).toBe(true)
      const ornamentAnonymous = await setGiftAnonymous(db, SECRET, ALICE.id, ornamentPublic.ok ? ornamentPublic.gift.id : '', true, context)
      for (const result of [presentAnonymous, ornamentAnonymous]) {
        expect(result.ok).toBe(true)
        anonymousIds.add(result.ok ? result.gift.id : '')
      }
      const presentPublic = await setGiftAnonymous(db, SECRET, ALICE.id, presentAnonymous.ok ? presentAnonymous.gift.id : '', false, context)
      expect(presentPublic.ok && presentPublic.gift.id).toBe(open.id)
      present = open.id
      hung = ornamentAnonymous.ok ? ornamentAnonymous.gift.id : ''
    }
    expect(anonymousIds.size).toBe(8)
    expect(anonymousIds).not.toContain(open.id)
    const rows = await db.select({ id: gifts.id, anonymous: gifts.anonymous, nonce: gifts.anonymousNonce }).from(gifts)
    for (const row of rows) {
      expect(row.nonce === null).toBe(!row.anonymous)
    }
  })

  it('names a sponsorship\'s anonymous present only once it is public', async () => {
    const db = await createPgliteDatabase()
    const { context, at } = clock([0])
    const sponsorship = (await listAccountSponsorships(db, github(), SECRET, ALICE)).find(s => s.to.login === 'maintainer-one')!
    await placePresents(db, github(), SECRET, ALICE, [{ id: sponsorship.id, anonymous: true }], context)
    const [gift] = await listAccountGifts(db, ALICE.id, NOW)
    const listed = async (now: Date) => (await listAccountSponsorships(db, github(), SECRET, ALICE, now)).find(s => s.id === sponsorship.id)!
    expect(await listed(at(ANONYMOUS_PUBLISH_DELAY_MIN - 1))).toMatchObject({ placed: true, anonymous: true, pending: true, giftId: null })
    expect(await listed(at(ANONYMOUS_PUBLISH_DELAY_MIN))).toMatchObject({ placed: true, anonymous: true, pending: false, giftId: gift!.id })
  })

  it('gives a present placed anonymously again after a removal a fresh ID', async () => {
    const db = await createPgliteDatabase()
    const { context } = clock([])
    const sponsorship = (await listAccountSponsorships(db, github(), SECRET, ALICE)).find(s => s.to.login === 'maintainer-one')!
    await placePresents(db, github(), SECRET, ALICE, [{ id: sponsorship.id, anonymous: true }], context)
    const [first] = await listAccountGifts(db, ALICE.id, NOW)
    expect(await removeGift(db, ALICE.id, first!.id)).toBe(true)
    await placePresents(db, github(), SECRET, ALICE, [{ id: sponsorship.id, anonymous: true }], context)
    const [second] = await listAccountGifts(db, ALICE.id, NOW)
    expect(second!.anonymous).toBe(true)
    expect(second!.id).not.toBe(first!.id)
  })

  it('gives an ornament hung anonymously again after a removal a fresh ID', async () => {
    const db = await createPgliteDatabase()
    const { context } = clock([])
    const first = await hangOrnament(db, github(), SECRET, ALICE, { to: 'helper', message: 'thanks', anonymous: true }, context)
    expect(await removeGift(db, ALICE.id, first.id)).toBe(true)
    const second = await hangOrnament(db, github(), SECRET, ALICE, { to: 'helper', message: 'thanks', anonymous: true }, context)
    expect(second.id).not.toBe(first.id)
  })

  it('does not link to a pending ornament when one is hung twice', async () => {
    const db = await createPgliteDatabase()
    const { context } = clock([])
    await hangOrnament(db, github(), SECRET, ALICE, { to: 'helper', message: 'thanks', anonymous: true }, context)
    await expect(hangOrnament(db, github(), SECRET, ALICE, { to: 'helper', message: 'merry', anonymous: false }, context))
      .rejects.toMatchObject({ status: 409, data: { id: null } })
  })

  it('counts the tree\'s stats as the snapshot does, leaving out a pending anonymous gift until it is public', async () => {
    const db = await createPgliteDatabase()
    const { context, at } = clock([])
    expect(await getTreeStats(db, at(0))).toEqual((await getTreeSnapshot(db, at(0))).stats)
    await placeAliceBatch(db, context)
    await hangOrnament(db, github(), SECRET, ALICE, { to: 'helper', message: 'thanks', anonymous: false }, context)

    const pending = await getTreeStats(db, at(0))
    expect(pending).toEqual({ presents: 1, ornaments: 1, newThisChristmas: 0 })
    expect(pending).toEqual((await getTreeSnapshot(db, at(0))).stats)

    const published = await getTreeStats(db, at(7 * HOUR))
    expect(published).toEqual({ presents: 3, ornaments: 1, newThisChristmas: 1 })
    expect(published).toEqual((await getTreeSnapshot(db, at(7 * HOUR))).stats)
  })

  it('orders the tree and the list by ID, not by placement', async () => {
    const db = await createPgliteDatabase()
    const { context, at } = clock([])
    const dave = { id: 1004, login: 'dave', type: 'User' as const, avatarUrl: 'https://avatars.githubusercontent.com/u/1004?v=4' }
    const daveGitHub = createGitHubClient('gho_dave', { fetch: createFakeFetch(createWorld()) })
    const refs = (await listAccountSponsorships(db, daveGitHub, SECRET, dave)).slice(0, 8).map(s => s.id)
    const descending = [...refs].sort().reverse()
    await placePresents(db, daveGitHub, SECRET, dave, descending.map(id => ({ id, anonymous: false })), context)

    const tree = await getTreeSnapshot(db, at(0))
    expect(tree.presents).toEqual([...refs].sort())
    const list = await listGifts(db, { limit: 3 }, at(0))
    expect(list.items.map(g => g.id)).toEqual([...refs].sort().slice(0, 3))
    const next = await listGifts(db, { limit: 100, cursor: list.nextCursor! }, at(0))
    expect(next.items.map(g => g.id)).toEqual([...refs].sort().slice(3))
  })

  it('keeps a private sponsorship anonymous', async () => {
    const db = await createPgliteDatabase()
    const { context } = clock([])
    const { forced } = await placeAliceBatch(db, context)
    expect(await setGiftAnonymous(db, SECRET, ALICE.id, forced.id, false, context)).toEqual({ ok: false, reason: 'locked' })
  })

  it('allows one gift per source whatever its mode', async () => {
    const db = await createPgliteDatabase()
    const { context } = clock([])
    const sponsorships = await listAccountSponsorships(db, github(), SECRET, ALICE)
    const ref = sponsorships.find(s => s.to.login === 'maintainer-one')!.id
    expect((await placePresents(db, github(), SECRET, ALICE, [{ id: ref, anonymous: true }], context)).placed).toEqual([ref])
    expect(await placePresents(db, github(), SECRET, ALICE, [{ id: ref, anonymous: false }], context)).toEqual({ placed: [], alreadyPlaced: [ref], notFound: [], declined: [], optedOut: [] })

    await hangOrnament(db, github(), SECRET, ALICE, { to: 'helper', message: 'thanks', anonymous: true }, context)
    await expect(hangOrnament(db, github(), SECRET, ALICE, { to: 'helper', message: 'thanks', anonymous: false }, context)).rejects.toMatchObject({ status: 409 })
    expect((await db.select().from(gifts)).length).toBe(2)

    const [row] = await db.select().from(gifts).limit(1)
    await expect(db.insert(gifts).values({ ...row!, seq: undefined, id: 'ffffffffffffffffffff' } as typeof gifts.$inferInsert)).rejects.toThrow()
  })

  it('removes a pending gift at once', async () => {
    const db = await createPgliteDatabase()
    const { context, at } = clock([])
    await hangOrnament(db, github(), SECRET, ALICE, { to: 'helper', message: 'merry', anonymous: true }, context)
    const [pending] = await listAccountGifts(db, ALICE.id, at(0))
    const { removeGift } = await import('../../server/utils/gifts')
    expect(await removeGift(db, ALICE.id, pending!.id)).toBe(true)
    expect(await getGift(db, pending!.id, at(7 * HOUR))).toBeNull()
    expect((await getTreeSnapshot(db, at(7 * HOUR))).stats.ornaments).toBe(0)
  })
})

describe('who an ornament may thank', () => {
  async function refusal(task: Promise<unknown>) {
    return await task.then(() => null, (error: { status: number, data?: { id?: string } }) => error)
  }

  it('hangs one for an account whose activity reads as automation, without reading its activity', async () => {
    const db = await createPgliteDatabase()
    const { context } = clock([])
    const requests: FakeRequest[] = []
    const client = createGitHubClient('gho_alice', { fetch: createFakeFetch(createWorld(), { onRequest: request => requests.push(request) }) })
    const { id } = await hangOrnament(db, client, SECRET, ALICE, { to: 'busy-script', message: 'thanks', anonymous: false }, context)
    expect(await getGift(db, id, context.now())).toMatchObject({ to: { login: 'busy-script' }, from: { login: 'alice' } })
    expect(requests.map(request => new URL(request.url).pathname)).not.toContain('/users/busy-script/events')
  })

  it('refuses an ai agent and a bot login', async () => {
    const db = await createPgliteDatabase()
    const { context } = clock([])
    const world = createWorld()
    world.accounts.push({ id: 81847, login: 'claude', type: 'User' })
    const client = createGitHubClient('gho_alice', { fetch: createFakeFetch(world) })

    expect((await refusal(hangOrnament(db, client, SECRET, ALICE, { to: 'claude', message: 'thanks', anonymous: false }, context)))?.status).toBe(422)
    expect((await refusal(hangOrnament(db, client, SECRET, ALICE, { to: 'renovate-bot', message: 'thanks', anonymous: false }, context)))?.status).toBe(422)
  })

  it('reports the ornament it already hung before refusing an automated recipient', async () => {
    const db = await createPgliteDatabase()
    const { context } = clock([])
    const sourceHash = await createSourceHash(SECRET, 'ornament', ornamentSourceKey(ALICE.id, 4002))
    await db.insert(gifts).values({
      id: 'a'.repeat(20),
      sourceHash,
      kind: 'ornament',
      senderId: ALICE.id,
      senderLogin: ALICE.login,
      senderType: 'User',
      senderAvatarUrl: ALICE.avatarUrl,
      recipientId: 4002,
      recipientLogin: 'renovate-bot',
      recipientType: 'User',
      recipientAvatarUrl: '',
      anonymous: false,
      message: 'thanks',
      publishAt: context.now(),
    })
    expect(await refusal(hangOrnament(db, github(), SECRET, ALICE, { to: 'renovate-bot', message: 'merry', anonymous: false }, context)))
      .toMatchObject({ status: 409, data: { id: 'aaaaaaaaaaaaaaaaaaaa' } })
  })
})
