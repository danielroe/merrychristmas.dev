import { describe, expect, it } from 'vitest'
import './database-timeout'
import type { SignedResultCard } from '../../shared/utils/result-card'
import { createPgliteDatabase } from '../../server/utils/database'
import { publicGiftLogins, removeGift, setGiftAnonymous } from '../../server/utils/gifts'
import { createGitHubClient } from '../../server/utils/github'
import { hangOrnament } from '../../server/utils/ornaments'
import type { PublishContext } from '../../server/utils/publish'
import { currentResultCard } from '../../server/utils/result-card'
import { createFakeFetch } from '../fixtures/github/fake-github'
import { createWorld, NOW } from '../fixtures/github/world'

const SECRET = 'result-card-gifts-test-secret-that-is-long-enough'
const HOUR = 60 * 60 * 1000
const ALICE = { id: 1001, login: 'alice', type: 'User' as const, avatarUrl: 'https://avatars.githubusercontent.com/u/1001?v=4' }

function context() {
  let time = NOW.getTime()
  return {
    now: () => new Date(time),
    random: () => 0.5,
    nonce: () => '0'.repeat(32),
    advance: (ms: number) => {
      time += ms
    },
  } satisfies PublishContext & { advance: (ms: number) => void }
}

/** A database of alice's gifts, and a way to hang one for a login. */
async function prepare() {
  const db = await createPgliteDatabase()
  const github = createGitHubClient('gho_alice', { fetch: createFakeFetch(createWorld()) })
  const ctx = context()
  const hang = async (to: string, anonymous: boolean) => (await hangOrnament(db, github, SECRET, ALICE, { to, message: 'thanks', anonymous }, ctx)).id
  return { db, ctx, hang }
}

describe('the people a card may name', () => {
  it('leaves out an anonymous gift, even once it is public', async () => {
    const { db, ctx, hang } = await prepare()
    await hang('helper', false)
    await hang('maintainer-one', true)
    ctx.advance(7 * HOUR)
    expect(await publicGiftLogins(db, ALICE.id, ['helper', 'maintainer-one'], ctx.now())).toEqual(['helper'])
  })

  it('finds nobody the account was not asked about', async () => {
    const { db, ctx, hang } = await prepare()
    await hang('helper', false)
    expect(await publicGiftLogins(db, ALICE.id, ['nobody'], ctx.now())).toEqual([])
    expect(await publicGiftLogins(db, ALICE.id, [], ctx.now())).toEqual([])
  })

  it('matches a login however its case was written', async () => {
    const { db, ctx, hang } = await prepare()
    await hang('helper', false)
    expect(await publicGiftLogins(db, ALICE.id, ['HeLpEr'], ctx.now())).toEqual(['helper'])
  })

  it('keeps the count of a card that names nobody, and lists nobody', async () => {
    const { db, ctx, hang } = await prepare()
    await hang('helper', false)
    const card: SignedResultCard = { accountId: null, people: 2, packages: 1, thanked: 1, login: null, thankedLogins: ['helper'], repo: null }
    expect(await currentResultCard(db, card, ctx.now())).toEqual({ people: 2, packages: 1, thanked: 1, login: null, thankedLogins: [], repo: null })
  })

  it('drops a person whose gift was removed, or turned anonymous', async () => {
    const { db, ctx, hang } = await prepare()
    const helper = await hang('helper', false)
    const patchy = await hang('patchy-dev', false)
    const card: SignedResultCard = { accountId: ALICE.id, people: 4, packages: 2, thanked: 2, login: 'alice', thankedLogins: ['helper', 'patchy-dev'], repo: 'alice/app' }
    expect(await currentResultCard(db, card, ctx.now())).toEqual({ people: 4, packages: 2, thanked: 2, login: 'alice', thankedLogins: ['helper', 'patchy-dev'], repo: 'alice/app' })

    await setGiftAnonymous(db, SECRET, ALICE.id, helper, true, ctx)
    ctx.advance(7 * HOUR)
    expect((await currentResultCard(db, card, ctx.now())).thankedLogins).toEqual(['patchy-dev'])

    await removeGift(db, ALICE.id, patchy)
    expect(await currentResultCard(db, card, ctx.now())).toEqual({ people: 4, packages: 2, thanked: 2, login: 'alice', thankedLogins: [], repo: 'alice/app' })
  })
})
