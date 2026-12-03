import { sql } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import './database-timeout'
import type { DiscoverEvent, DiscoveryRanking } from '../../shared/utils/discovery/types'
import * as schema from '../../server/database/schema'
import { createPgliteDatabase } from '../../server/utils/database'
import type { Database } from '../../server/utils/database'
import { discover } from '../../server/utils/discovery/pipeline'
import { createGitHubClient } from '../../server/utils/github'
import { createFakeFetch } from '../fixtures/github/fake-github'
import type { FakeRequest, FakeWorld } from '../fixtures/github/fake-github'
import { createWorld, NOW } from '../fixtures/github/world'
import type { ParsedPackage } from '../../shared/utils/discovery/lockfile/types'

const PACKAGES: ParsedPackage[] = [{ ecosystem: 'npm', name: 'one-core', direct: true }, { ecosystem: 'npm', name: 'two-utils', direct: true }, { ecosystem: 'npm', name: 'four-lib', direct: false }]
/** maintainer-one, maintainer-two (privately) and the tiny-org organisation. */
const ALICE_SPONSORS = [2001, 2002, 3001]

async function scanAs(db: Database, world: FakeWorld, login: string, { wrap, ...options }: { hideSponsored?: boolean, sponsoredWaitMs?: number, wrap?: (fetch: typeof globalThis.fetch) => typeof globalThis.fetch } = {}) {
  const requests: FakeRequest[] = []
  const fake = createFakeFetch(world, { onRequest: request => requests.push(request) })
  const fetch = wrap ? wrap(fake) : fake
  const account = world.accounts.find(a => a.login === login)
  const viewer = account ? { viewer: { id: account.id, login } } : {}
  const events: DiscoverEvent[] = []
  for await (const event of discover(PACKAGES, { db, github: createGitHubClient(`gho_${login}`, { fetch }), fetch, now: () => NOW, sleep: async () => {}, hideSponsored: true, ...viewer, ...options })) {
    events.push(event)
  }
  const ranking = (events.find(e => e.type === 'ranked') as { ranking: DiscoveryRanking }).ranking
  return { events, ranking, requests }
}

/** Every account ID and GitHub login anywhere in the events. */
function mentioned(events: DiscoverEvent[]) {
  const text = JSON.stringify(events)
  return {
    ids: new Set([...text.matchAll(/"id":(\d+)/g)].map(m => Number(m[1]))),
    text,
  }
}

function people(ranking: DiscoveryRanking) {
  return ranking.people.map(p => p.login).sort()
}

async function cacheRows(db: Database) {
  const tables = [schema.packageRepos, schema.repoAliases, schema.repoCache, schema.ownerFunding, schema.namedAccounts, schema.sponsorProfiles]
  return await Promise.all(tables.map(table => db.select().from(table).orderBy(sql`1`)))
}

describe('leaving out the scanning account', () => {
  it('leaves the scanning account out of every event, where it contributed and where a funding file names it', async () => {
    const db = await createPgliteDatabase()
    const world = createWorld()
    const own = await scanAs(db, world, 'maintainer-one')
    const { ids, text } = mentioned(own.events)
    expect(ids.has(2001)).toBe(false)
    expect(text).not.toContain('maintainer-one')
    expect(people(own.ranking)).not.toContain('maintainer-one')
    expect(own.ranking.projects.find(p => p.repo === 'one/core')!.sponsorLogins).toEqual(['tiny-org'])

    const carol = await scanAs(db, world, 'carol')
    expect(people(carol.ranking)).toContain('maintainer-one')
    expect(carol.ranking.projects.find(p => p.repo === 'one/core')!.sponsorLogins).toContain('maintainer-one')
  })
})

/** The automated-account cache. Accounts left out of a scan are not checked, so it can hold fewer
 * rows after one user's scan than another's, but never a row of its own.
 */
async function identityRows(db: Database) {
  return await db.select().from(schema.accountIdentities).orderBy(schema.accountIdentities.login)
}

/** Rejects when `signal` aborts, as `fetch` does. */
function abortable<T>(promise: Promise<T>, signal: AbortSignal | null | undefined): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
    promise.then(resolve, reject)
  })
}

const failSponsorships = (response: () => Response | Promise<Response>) => (fetch: typeof globalThis.fetch): typeof globalThis.fetch => async (input, init) => {
  const request = new Request(input, init)
  if (request.url.endsWith('/graphql') && (await request.clone().text()).includes('sponsorshipsAsSponsor')) {
    return await abortable(Promise.resolve().then(response), init?.signal)
  }
  return await fetch(request)
}

describe('leaving out accounts the viewer sponsors', () => {
  it('leaves every account alice sponsors out of every event, the collapsed contributors included', async () => {
    const db = await createPgliteDatabase()
    const alice = await scanAs(db, createWorld(), 'alice')
    const { ids, text } = mentioned(alice.events)
    for (const id of ALICE_SPONSORS) {
      expect(ids.has(id)).toBe(false)
    }
    expect(text).not.toMatch(/maintainer-one|maintainer-two|tiny-org/)
    expect(people(alice.ranking)).toEqual(['busy-script', 'helper', 'patchy-dev'])
    const core = alice.ranking.projects.find(p => p.repo === 'one/core')!
    expect(core.sponsorLogins).toEqual([])
    expect([...core.contributors, ...core.otherContributors].sort()).toEqual(['busy-script', 'helper', 'patchy-dev'])
    expect(alice.events.at(-1)).toEqual({ type: 'done' })
  })

  it('still shows someone whose sponsorship has ended', async () => {
    const db = await createPgliteDatabase()
    const alice = await scanAs(db, createWorld(), 'alice')
    expect(alice.ranking.people.find(p => p.login === 'helper')).toMatchObject({ id: 2003, listed: true })
  })

  it('reads the sponsorships once per scan', async () => {
    const db = await createPgliteDatabase()
    let reads = 0
    await scanAs(db, createWorld(), 'alice', {
      wrap: fetch => async (input, init) => {
        const request = new Request(input, init)
        if (request.url.endsWith('/graphql') && (await request.clone().text()).includes('sponsorshipsAsSponsor')) {
          reads++
        }
        return await fetch(request)
      },
    })
    expect(reads).toBe(1)
  })

  it('sends nothing about a person before the sponsorships are known', async () => {
    const db = await createPgliteDatabase()
    let known = false
    const world = createWorld()
    const fake = createFakeFetch(world)
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const request = new Request(input, init)
      if (request.url.endsWith('/graphql') && (await request.clone().text()).includes('sponsorshipsAsSponsor')) {
        await new Promise(resolve => setTimeout(resolve, 300))
        const response = await fake(request)
        known = true
        return response
      }
      return await fake(request)
    }
    for await (const event of discover(PACKAGES, { db, github: createGitHubClient('gho_alice', { fetch }), fetch, now: () => NOW, sleep: async () => {}, hideSponsored: true })) {
      if (event.type !== 'resolved') {
        expect(known, event.type).toBe(true)
      }
    }
  })

  it('does not spend the automated-account check on accounts it leaves out', async () => {
    const db = await createPgliteDatabase()
    const world = createWorld()
    const alice = await scanAs(db, world, 'alice')
    const bob = await scanAs(await createPgliteDatabase(), world, 'bob')
    const checked = (requests: FakeRequest[]) => requests.flatMap(r => /\/users\/([^/]+)\/events/.exec(r.url)?.[1] ?? []).sort()
    expect(checked(bob.requests)).toContain('maintainer-two')
    expect(checked(alice.requests)).not.toContain('maintainer-two')
    expect(checked(alice.requests)).toEqual(checked(bob.requests).filter(login => login !== 'maintainer-two'))
  })

  it('gives two users different results from identical cache rows', async () => {
    const world = createWorld()
    const first = await createPgliteDatabase()
    const second = await createPgliteDatabase()
    const alice = await scanAs(first, world, 'alice')
    const bob = await scanAs(second, world, 'bob')
    expect(people(alice.ranking)).not.toEqual(people(bob.ranking))
    expect(people(bob.ranking)).toEqual(['busy-script', 'helper', 'maintainer-two', 'patchy-dev', 'tiny-org'])
    expect(await cacheRows(first)).toEqual(await cacheRows(second))
    expect(await identityRows(first)).toEqual((await identityRows(second)).filter(row => row.login !== 'maintainer-two'))

    const unhidden = await createPgliteDatabase()
    await scanAs(unhidden, world, 'alice', { hideSponsored: false })
    expect(await cacheRows(unhidden)).toEqual(await cacheRows(first))

    const before = await cacheRows(first)
    const bobAfterAlice = await scanAs(first, world, 'bob')
    expect(people(bobAfterAlice.ranking)).toEqual(people(bob.ranking))
    expect(await cacheRows(first)).toEqual(before)
  })

  it('matches on account ID, so a renamed account is still left out', async () => {
    const db = await createPgliteDatabase()
    const world = createWorld()
    await scanAs(db, world, 'bob')
    world.accounts.find(a => a.id === 2002)!.login = 'maintainer-2'
    world.sponsorships.alice!.find(s => s.to === 'maintainer-two')!.to = 'maintainer-2'
    const alice = await scanAs(db, world, 'alice')
    expect(mentioned(alice.events).ids.has(2002)).toBe(false)
    expect(alice.events.some(e => e.type === 'repo' && e.repo.contributors.some(c => c.login === 'maintainer-two'))).toBe(false)
  })

  it.each([
    ['fails', () => new Response('{"message":"Server Error"}', { status: 502 })],
    ['responds with an error', () => new Response('{"errors":[{"type":"FORBIDDEN","message":"No"}],"data":null}', { status: 200 })],
    ['throws', () => {
      throw new TypeError('fetch failed')
    }],
    ['never responds', () => new Promise<Response>(() => {})],
  ] as const)('shows everyone and finishes the scan when the sponsorship lookup %s', async (_, response) => {
    const db = await createPgliteDatabase()
    const alice = await scanAs(db, createWorld(), 'alice', { sponsoredWaitMs: 200, wrap: failSponsorships(response) })
    expect(people(alice.ranking)).toEqual(['busy-script', 'helper', 'maintainer-one', 'maintainer-two', 'patchy-dev', 'tiny-org'])
    expect(alice.events.some(e => e.type === 'stopped')).toBe(false)
    expect(alice.events.at(-1)).toEqual({ type: 'done' })
  })

  it('ends a scan for a user with a low rate limit as it would without the lookup', async () => {
    const { events } = await scanAs(await createPgliteDatabase(), createWorld(), 'carol')
    expect(events.filter(e => e.type === 'stopped')).toEqual([{ type: 'stopped', reason: 'rate-limit', resetAt: expect.any(String) }])
    expect(events.slice(-2).map(e => e.type)).toEqual(['ranked', 'done'])
  })

  it('shows everyone rather than hiding anyone after people were sent', async () => {
    const db = await createPgliteDatabase()
    let release: () => void = () => {}
    const late = new Promise<void>((resolve) => {
      release = resolve
    })
    const world = createWorld()
    const events: DiscoverEvent[] = []
    const fake = createFakeFetch(world)
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const request = new Request(input, init)
      if (request.url.endsWith('/graphql') && (await request.clone().text()).includes('sponsorshipsAsSponsor')) {
        await abortable(late, init?.signal)
      }
      return await fake(request)
    }
    for await (const event of discover(PACKAGES, { db, github: createGitHubClient('gho_alice', { fetch }), fetch, now: () => NOW, sleep: async () => {}, hideSponsored: true, sponsoredWaitMs: 100 })) {
      events.push(event)
      if (event.type === 'repo') {
        release()
      }
    }
    const ranking = (events.find(e => e.type === 'ranked') as { ranking: DiscoveryRanking }).ranking
    expect(people(ranking)).toContain('maintainer-two')
  })
})
