import { describe, expect, it } from 'vitest'
import './database-timeout'
import type { Database } from '../../server/utils/database'
import { listPersonGifts, personGiftsDigest, removeGift } from '../../server/utils/gifts'
import { createGitHubClient } from '../../server/utils/github'
import { hangOrnament } from '../../server/utils/ornaments'
import { listAccountSponsorships, placePresents } from '../../server/utils/presents'
import type { PublishContext } from '../../server/utils/publish'
import { setGiftOptOut } from '../../server/utils/recipients'
import { createTestDatabase } from '../fixtures/database'
import { createFakeFetch } from '../fixtures/github/fake-github'
import { createWorld, NOW } from '../fixtures/github/world'

const SECRET = 'person-gifts-test-secret-that-is-long-enough'
const ALICE = { id: 1001, login: 'alice', type: 'User' as const, avatarUrl: 'https://avatars.githubusercontent.com/u/1001?v=4' }
const BOB = { id: 1002, login: 'bob', type: 'User' as const, avatarUrl: 'https://avatars.githubusercontent.com/u/1002?v=4' }
const CAROL = { id: 1003, login: 'carol', type: 'User' as const, avatarUrl: 'https://avatars.githubusercontent.com/u/1003?v=4' }
const MAINTAINER_ONE = 2001
const ctx: PublishContext = { now: () => NOW, random: () => 0.5 }
const later = new Date(NOW.getTime() + 7 * 60 * 60 * 1000)

const github = (login: string) => createGitHubClient(`gho_${login}`, { fetch: createFakeFetch(createWorld()) })

async function placeAlicePresent(db: Database, anonymous = false) {
  const ref = (await listAccountSponsorships(db, github('alice'), SECRET, ALICE)).find(s => s.to.login === 'maintainer-one')!.id
  return await placePresents(db, github('alice'), SECRET, ALICE, [{ id: ref, anonymous }], ctx)
}

async function hang(db: Database, sender: typeof BOB, anonymous = false, to = 'maintainer-one') {
  return await hangOrnament(db, github(sender.login), SECRET, sender, { to, message: 'thanks', anonymous }, ctx)
}

describe('a recipient\'s page', () => {
  it('lists every public gift a recipient received, including Santa\'s, with the counts and their canonical login', async () => {
    const db = await createTestDatabase()
    const present = await placeAlicePresent(db)
    const ornament = await hang(db, BOB)
    const santa = await hang(db, CAROL, true)

    const page = await listPersonGifts(db, 'MAINTAINER-ONE', { limit: 10 }, later)
    expect(page).not.toBeNull()
    expect(page!.login).toBe('maintainer-one')
    expect(page!.person).toEqual({
      login: 'maintainer-one',
      type: 'User',
      avatarUrl: 'https://avatars.githubusercontent.com/u/2001?v=4',
      bluesky: 'maintainer-one.bsky.social',
      x: 'maintainer_one',
      hasSponsorsListing: true,
    })
    expect(page!.summary).toEqual({ presents: 1, ornaments: 2 })
    expect(page!.items.map(gift => gift.id).sort()).toEqual([present.placed[0]!, ornament.id, santa.id].sort())
    expect(page!.items.every(gift => gift.to.login === 'maintainer-one')).toBe(true)
    const anonymous = page!.items.find(gift => gift.anonymous)
    expect(anonymous).toMatchObject({ kind: 'ornament', message: 'thanks' })
    expect(JSON.stringify(anonymous)).not.toContain('carol')
  })

  it('finds no page for an unknown login, or for a recipient who has turned gifts off', async () => {
    const db = await createTestDatabase()
    await placeAlicePresent(db)
    await setGiftOptOut(db, MAINTAINER_ONE, true)
    expect(await listPersonGifts(db, 'maintainer-one', { limit: 10 }, ctx.now())).toBeNull()
    expect(await listPersonGifts(db, 'nobody', { limit: 10 }, ctx.now())).toBeNull()
  })

  it('pages after and before a gift without repeating one, and keeps the counts for every page', async () => {
    const db = await createTestDatabase()
    await hang(db, BOB)
    await hang(db, CAROL)
    await hang(db, BOB, false, 'maintainer-two')
    const first = await listPersonGifts(db, 'maintainer-one', { limit: 1 }, ctx.now())
    expect(first!.items).toHaveLength(1)
    expect(first!.position).toMatchObject({ page: 1, pages: 2, previousCursor: null })
    expect(first!.summary).toEqual({ presents: 0, ornaments: 2 })
    const second = await listPersonGifts(db, 'maintainer-one', { limit: 1, cursor: { after: first!.position.nextCursor! } }, ctx.now())
    expect(second!.items).toHaveLength(1)
    expect(second!.items[0]!.id).not.toBe(first!.items[0]!.id)
    expect(second!.position).toMatchObject({ page: 2, pages: 2, nextCursor: null })
    expect(second!.summary).toEqual(first!.summary)
    const back = await listPersonGifts(db, 'maintainer-one', { limit: 1, cursor: { before: second!.position.previousCursor! } }, ctx.now())
    expect(back!.items).toEqual(first!.items)
  })

  it('drops a gift as soon as its sender removes it, and a pending anonymous gift is not listed', async () => {
    const db = await createTestDatabase()
    const open = await hang(db, BOB)
    await hang(db, CAROL, true)
    expect((await listPersonGifts(db, 'maintainer-one', { limit: 10 }, ctx.now()))!.summary.ornaments).toBe(1)
    expect(await removeGift(db, BOB.id, open.id)).toBe(true)
    expect(await listPersonGifts(db, 'maintainer-one', { limit: 10 }, ctx.now())).toBeNull()
    expect((await listPersonGifts(db, 'maintainer-one', { limit: 10 }, later))!.summary.ornaments).toBe(1)
  })
})

describe('a recipient\'s image key', () => {
  it('keys a recipient\'s image on the gifts they have, whatever the case of the login', async () => {
    const db = await createTestDatabase()
    expect(await personGiftsDigest(db, 'maintainer-one', later)).toBeNull()

    await placeAlicePresent(db)
    const digest = await personGiftsDigest(db, 'maintainer-one', later)
    expect(digest).not.toBeNull()
    expect(await personGiftsDigest(db, 'MAINTAINER-ONE', later)).toBe(digest)
    expect(await personGiftsDigest(db, 'maintainer-two', later)).toBeNull()

    await hang(db, BOB, false, 'maintainer-two')
    expect(await personGiftsDigest(db, 'maintainer-one', later)).toBe(digest)

    const ornament = await hang(db, BOB)
    expect(await personGiftsDigest(db, 'maintainer-one', later)).not.toBe(digest)

    expect(await removeGift(db, BOB.id, ornament.id)).toBe(true)
    expect(await personGiftsDigest(db, 'maintainer-one', later)).toBe(digest)

    await hang(db, CAROL, true)
    expect(await personGiftsDigest(db, 'maintainer-one', ctx.now())).toBe(digest)
    expect(await personGiftsDigest(db, 'maintainer-one', later)).not.toBe(digest)
  })
})
