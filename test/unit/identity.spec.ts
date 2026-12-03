import { describe, expect, it } from 'vitest'
import './database-timeout'
import type { DiscoverEvent } from '../../shared/utils/discovery/types'
import { rankDiscovery } from '../../shared/utils/discovery/rank'
import { createPgliteDatabase } from '../../server/utils/database'
import { checkIdentities } from '../../server/utils/discovery/identity'
import { discover } from '../../server/utils/discovery/pipeline'
import { createGitHubClient } from '../../server/utils/github'
import { createFakeFetch } from '../fixtures/github/fake-github'
import type { FakeRequest } from '../fixtures/github/fake-github'
import { createWorld, NOW } from '../fixtures/github/world'

const options = { now: NOW, canContinue: () => true }

function client(login = 'alice', fetch = createFakeFetch(createWorld())) {
  return createGitHubClient(`gho_${login}`, { fetch })
}

async function collect(events: AsyncIterable<DiscoverEvent>) {
  const all: DiscoverEvent[] = []
  for await (const event of events) {
    all.push(event)
  }
  return all
}

describe('checkIdentities', () => {
  it('unlists automation, drops breadth for mixed, and leaves organic and insufficient data alone', async () => {
    const db = await createPgliteDatabase()
    const adjustments = await checkIdentities(db, client(), ['maintainer-two', 'helper', 'patchy-dev', 'busy-script'], options)
    expect([...adjustments.unlisted]).toEqual(['busy-script'])
    expect([...adjustments.noBreadth]).toEqual(['patchy-dev'])
  })

  it('caches each classification for every user', async () => {
    const db = await createPgliteDatabase()
    await checkIdentities(db, client('alice'), ['patchy-dev', 'busy-script'], options)
    const requests: FakeRequest[] = []
    const adjustments = await checkIdentities(db, client('bob', createFakeFetch(createWorld(), { onRequest: r => requests.push(r) })), ['patchy-dev', 'busy-script'], options)
    expect(requests).toEqual([])
    expect([...adjustments.unlisted]).toEqual(['busy-script'])
  })

  it('skips an account whose activity cannot be read', async () => {
    const db = await createPgliteDatabase()
    const world = createWorld()
    world.accounts.find(a => a.login === 'busy-script')!.activity = 'error'
    const adjustments = await checkIdentities(db, client('alice', createFakeFetch(world)), ['busy-script', 'patchy-dev'], options)
    expect([...adjustments.unlisted]).toEqual([])
    expect([...adjustments.noBreadth]).toEqual(['patchy-dev'])
  })

  it('skips the check when the rate limit is low', async () => {
    const db = await createPgliteDatabase()
    const requests: FakeRequest[] = []
    const adjustments = await checkIdentities(db, client('carol', createFakeFetch(createWorld(), { onRequest: r => requests.push(r) })), ['busy-script', 'patchy-dev', 'helper', 'maintainer-two', 'maintainer-one'], options)
    expect(adjustments.unlisted.size + adjustments.noBreadth.size).toBeLessThanOrEqual(1)
    expect(requests.length).toBeLessThanOrEqual(2)
  })
})

describe('discover with the automation check', () => {
  const packages = [{ ecosystem: 'npm', name: 'one-core', direct: true }, { ecosystem: 'npm', name: 'four-lib', direct: false }]

  it('ranks automated accounts as unlisted without telling the client why', async () => {
    const db = await createPgliteDatabase()
    const requests: FakeRequest[] = []
    const fetch = createFakeFetch(createWorld(), { onRequest: r => requests.push(r) })
    const events = await collect(discover(packages, { db, github: createGitHubClient('gho_alice', { fetch }), fetch, now: () => NOW, sleep: async () => {} }))

    const ranked = events.find(e => e.type === 'ranked')
    expect(ranked).toBeDefined()
    const { people, projects } = ranked!.type === 'ranked' ? ranked!.ranking : { people: [], projects: [] }
    expect(people.find(p => p.login === 'busy-script')).toMatchObject({ listed: false, listedRepos: [] })
    expect(people.find(p => p.login === 'patchy-dev')).toMatchObject({ listed: true })
    expect(projects.find(p => p.repo === 'one/core')).toMatchObject({
      contributors: ['maintainer-one', 'patchy-dev'],
      otherContributors: ['busy-script', 'helper'],
    })
    expect(people.filter(p => !p.listed).map(p => p.login)).toEqual(['busy-script'])

    expect(JSON.stringify(events)).not.toMatch(/automation|organic|insufficient|classification|"score"|"mixed"/)
    const checked = requests.filter(r => r.url.endsWith('/events?per_page=100')).map(r => new URL(r.url).pathname.split('/')[2])
    expect(checked).not.toContain('maintainer-one')
    expect(checked).not.toContain('tiny-org')
    expect(checked).toEqual(expect.arrayContaining(['busy-script', 'patchy-dev', 'helper']))
    expect(people.find(p => p.login === 'helper')).toMatchObject({ listed: true, listedRepos: ['four/lib'] })
  })

  it('ranks without the check when it fails', async () => {
    const db = await createPgliteDatabase()
    const world = createWorld()
    const fake = createFakeFetch(world)
    const failing: typeof globalThis.fetch = async (input, init) => {
      if (new URL(new Request(input, init).url).pathname.endsWith('/events')) {
        throw new TypeError('network down')
      }
      return fake(input, init)
    }
    const events = await collect(discover(packages, { db, github: createGitHubClient('gho_alice', { fetch: failing }), fetch: failing, now: () => NOW, sleep: async () => {} }))
    const ranked = events.find(e => e.type === 'ranked')
    expect(events.at(-1)).toEqual({ type: 'done' })
    expect(events.some(e => e.type === 'stopped')).toBe(false)

    const funding = new Map(events.flatMap(e => e.type === 'funding' ? [[e.repo, e.funding] as const] : []))
    const repos = events.flatMap(e => e.type === 'repo' ? [{ ...e.repo, funding: funding.get(e.repo.repo) ?? e.repo.funding }] : [])
    const profiles = new Map(events.flatMap(e => e.type === 'sponsors' ? e.profiles.map(p => [p.id, p] as const) : []))
    const accounts = new Map(events.flatMap(e => e.type === 'accounts' ? e.accounts.map(a => [a.login.toLowerCase(), a] as const) : []))
    expect(ranked).toEqual({ type: 'ranked', ranking: rankDiscovery(repos, profiles, accounts) })
    expect(ranked!.type === 'ranked' && ranked!.ranking.people.find(p => p.login === 'busy-script')).toMatchObject({ listed: true })
  })
})
