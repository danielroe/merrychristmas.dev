import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import './database-timeout'
import { sponsorProfiles } from '../../server/database/schema'
import type { DiscoverEvent, ScannedRepo } from '../../shared/utils/discovery/types'
import type { Database } from '../../server/utils/database'
import { discover } from '../../server/utils/discovery/pipeline'
import { lookupState } from '../../server/utils/discovery/graphql'
import { createGitHubClient } from '../../server/utils/github'
import type { GraphQLError } from '../../server/utils/github'
import { createTestDatabase } from '../fixtures/database'
import { createFakeFetch } from '../fixtures/github/fake-github'
import type { FakeRequest, FakeWorld } from '../fixtures/github/fake-github'
import { createWorld, NOW } from '../fixtures/github/world'
import type { ParsedPackage } from '../../shared/utils/discovery/lockfile/types'

const DAY = 24 * 60 * 60 * 1000
const PACKAGES: ParsedPackage[] = [{ ecosystem: 'npm', name: 'two-utils', direct: true }, { ecosystem: 'npm', name: 'four-lib', direct: true }]

async function scanAs(db: Database, world: FakeWorld, login: string, now = NOW) {
  const requests: FakeRequest[] = []
  const fetch = createFakeFetch(world, { onRequest: request => requests.push(request) })
  const events: DiscoverEvent[] = []
  for await (const event of discover(PACKAGES, { db, github: createGitHubClient(`gho_${login}`, { fetch }), fetch, now: () => now, sleep: async () => {} })) {
    events.push(event)
  }
  const repos = new Map<string, ScannedRepo>()
  for (const event of events) {
    if (event.type === 'repo') {
      repos.set(event.repo.repo, event.repo)
    }
    else if (event.type === 'funding') {
      repos.set(event.repo, { ...repos.get(event.repo)!, funding: event.funding })
    }
  }
  return { events, repos, requests }
}

describe('the shared discovery cache', () => {
  it.each(['FORBIDDEN', 'NULL'] as const)('shows the contributors of a repository whose name lookup GitHub failed with %s, and shares nothing about it', async (failure) => {
    const db = await createTestDatabase()
    const world = createWorld()
    world.repos.find(r => r.name === 'utils')!.failFor = { alice: { name: failure } }

    const alice = await scanAs(db, world, 'alice')
    expect(alice.repos.get('two/utils')).toMatchObject({ status: 'ok' })
    expect(alice.repos.get('two/utils')!.contributors.map(c => c.login)).toEqual(['maintainer-two', 'helper'])
    expect(alice.repos.get('four/lib')).toMatchObject({ status: 'ok', funding: [{ platform: 'GITHUB', url: 'https://github.com/tiny-org' }] })

    const bob = await scanAs(db, world, 'bob')
    expect(bob.repos.get('two-org/utils')).toMatchObject({ status: 'ok', funding: [{ platform: 'OPEN_COLLECTIVE', url: 'https://opencollective.com/two' }] })
    expect(bob.requests.some(r => r.url === 'https://api.github.com/graphql')).toBe(true)
    expect(bob.requests.filter(r => r.url.endsWith('/stats/contributors'))).toHaveLength(1)
    expect(bob.requests.filter(r => r.url.includes('/repos/two-org/utils/contents/'))).toHaveLength(1)
  })

  it.each([401, 403, 500, 502, 'throw'] as const)('shows contributors when every funding lookup fails with %s, and does not share the failure', async (failure) => {
    const db = await createTestDatabase()
    const world = createWorld()
    for (const r of world.repos) {
      r.failFor = { alice: { funding: failure } }
    }
    const alice = await scanAs(db, world, 'alice')
    for (const name of ['four/lib', 'two-org/utils']) {
      expect(alice.repos.get(name)).toMatchObject({ status: 'ok', funding: [] })
      expect(alice.repos.get(name)!.contributors.map(c => c.login).sort()).toEqual(['helper', 'maintainer-two'])
    }
    expect(alice.events.some(e => e.type === 'stopped')).toBe(false)

    const bob = await scanAs(db, world, 'bob')
    expect(bob.repos.get('four/lib')).toMatchObject({ status: 'ok', funding: [{ platform: 'GITHUB', url: 'https://github.com/tiny-org' }] })
    expect(bob.repos.get('two-org/utils')).toMatchObject({ status: 'ok', funding: [{ platform: 'OPEN_COLLECTIVE', url: 'https://opencollective.com/two' }] })
    expect(bob.requests.filter(r => r.url.endsWith('/stats/contributors'))).toEqual([])
  })

  it('shows contributors already read when the scan runs out of time during the funding lookups', async () => {
    const db = await createTestDatabase()
    const fake = createFakeFetch(createWorld())
    const outOfTime = new AbortController()
    let lookingUp = 0
    const hanging: typeof globalThis.fetch = (input, init) => new Request(input, init).url.includes('/contents')
      ? new Promise((_, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal!.reason))
          if (++lookingUp === 2) outOfTime.abort()
        })
      : fake(input, init)
    const events: DiscoverEvent[] = []
    for await (const event of discover(PACKAGES, { db, github: createGitHubClient('gho_alice', { fetch: hanging }), fetch: hanging, now: () => NOW, sleep: async () => {}, signal: outOfTime.signal })) {
      events.push(event)
    }
    expect(events).toContainEqual({ type: 'stopped', reason: 'time-limit', resetAt: null })
    const shown = events.flatMap(e => e.type === 'repo' ? [e.repo] : [])
    expect(shown.map(r => [r.repo, r.status]).sort()).toEqual([['four/lib', 'ok'], ['two-org/utils', 'ok']])
    expect(events.some(e => e.type === 'ranked')).toBe(true)
  })

  it('shows contributors when GitHub refuses the funding file as rate limited', async () => {
    const db = await createTestDatabase()
    const fake = createFakeFetch(createWorld())
    const limited: typeof globalThis.fetch = (input, init) => new Request(input, init).url.includes('/contents')
      ? Promise.resolve(new Response('{"message":"API rate limit exceeded"}', { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(NOW.getTime() / 1000 + 3600) } }))
      : fake(input, init)
    const events: DiscoverEvent[] = []
    for await (const event of discover(PACKAGES, { db, github: createGitHubClient('gho_alice', { fetch: limited }), fetch: limited, now: () => NOW, sleep: async () => {} })) {
      events.push(event)
    }
    expect(events.some(e => e.type === 'stopped' && e.reason === 'rate-limit')).toBe(true)
    const shown = events.flatMap(e => e.type === 'repo' ? [e.repo] : [])
    expect(shown.every(r => r.status === 'ok' && r.contributors.length > 0)).toBe(true)
  })

  it.each([403, 500, 502, 'throw'] as const)('does not share contributors GitHub failed with %s', async (failure) => {
    const db = await createTestDatabase()
    const world = createWorld()
    world.repos.find(r => r.name === 'lib')!.failFor = { alice: { stats: failure } }

    const alice = await scanAs(db, world, 'alice')
    expect(alice.repos.get('four/lib')).toMatchObject({ status: 'error' })
    expect(alice.repos.get('two-org/utils')).toMatchObject({ status: 'ok' })

    const bob = await scanAs(db, world, 'bob')
    expect(bob.repos.get('four/lib')).toMatchObject({ status: 'ok' })
    expect(bob.repos.get('four/lib')!.contributors.map(c => c.login)).toEqual(['helper', 'maintainer-two'])
    expect(bob.requests.filter(r => r.url.endsWith('/repos/four/lib/stats/contributors'))).toHaveLength(1)
  })

  it('keeps a genuine missing repository for one day at most', async () => {
    const db = await createTestDatabase()
    const world = createWorld()
    world.repos = world.repos.filter(r => r.name !== 'lib')

    const first = await scanAs(db, world, 'alice')
    expect(first.repos.get('four/lib')).toMatchObject({ status: 'not-found' })

    const sameDay = await scanAs(db, world, 'bob', new Date(NOW.getTime() + 12 * 60 * 60 * 1000))
    expect(sameDay.repos.get('four/lib')).toMatchObject({ status: 'not-found' })
    expect(sameDay.requests.some(r => r.url === 'https://api.github.com/graphql')).toBe(false)

    world.repos.push({ owner: 'four', name: 'lib', contributors: [{ login: 'helper', weeklyCommits: [4] }] })
    const nextDay = await scanAs(db, world, 'bob', new Date(NOW.getTime() + DAY + 60_000))
    expect(nextDay.repos.get('four/lib')).toMatchObject({ status: 'ok' })
  })

  it('keeps a repository whose statistics GitHub reports as missing for one day at most', async () => {
    const db = await createTestDatabase()
    const world = createWorld()
    world.repos.find(r => r.name === 'lib')!.failFor = { alice: { stats: 404 } }
    expect((await scanAs(db, world, 'alice')).repos.get('four/lib')).toMatchObject({ status: 'not-found' })

    const sameDay = await scanAs(db, world, 'bob', new Date(NOW.getTime() + 60_000))
    expect(sameDay.repos.get('four/lib')).toMatchObject({ status: 'not-found' })
    expect(sameDay.requests.some(r => r.url.endsWith('/repos/four/lib/stats/contributors'))).toBe(false)

    const nextDay = await scanAs(db, world, 'bob', new Date(NOW.getTime() + DAY + 60_000))
    expect(nextDay.repos.get('four/lib')).toMatchObject({ status: 'ok' })
  })

  it('keeps a missing funding file for one day at most, and a found one for the season', async () => {
    const db = await createTestDatabase()
    const world = createWorld()
    const lib = world.repos.find(r => r.owner === 'four' && r.name === 'lib')!
    const ownerRepo = world.repos.find(r => r.owner === 'two-org' && r.name === '.github')!
    const libFunding = lib.files!['.github/funding.yml']!
    const ownerFunding = ownerRepo.files!['.github/funding.yml']!
    delete lib.files!['.github/funding.yml']
    delete ownerRepo.files!['.github/funding.yml']

    const first = await scanAs(db, world, 'alice')
    expect(first.repos.get('four/lib')).toMatchObject({ status: 'ok', funding: [] })
    expect(first.repos.get('two-org/utils')).toMatchObject({ status: 'ok', funding: [] })

    const sameDay = await scanAs(db, world, 'bob', new Date(NOW.getTime() + 12 * 60 * 60 * 1000))
    expect(sameDay.requests.filter(r => r.url.includes('/contents'))).toEqual([])

    lib.files!['.github/funding.yml'] = libFunding
    ownerRepo.files!['.github/funding.yml'] = ownerFunding
    const nextDay = await scanAs(db, world, 'bob', new Date(NOW.getTime() + DAY + 60_000))
    expect(nextDay.repos.get('four/lib')).toMatchObject({ status: 'ok', funding: [{ platform: 'GITHUB', url: 'https://github.com/tiny-org' }] })
    expect(nextDay.repos.get('two-org/utils')).toMatchObject({ status: 'ok', funding: [{ platform: 'OPEN_COLLECTIVE', url: 'https://opencollective.com/two' }] })

    const later = await scanAs(db, world, 'bob', new Date(NOW.getTime() + 3 * DAY))
    expect(later.requests.filter(r => r.url.includes('/repos/four/lib/contents') || r.url.includes('/repos/two-org/.github/contents'))).toEqual([])
    expect(later.repos.get('four/lib')).toMatchObject({ funding: [{ platform: 'GITHUB', url: 'https://github.com/tiny-org' }] })
    expect(later.repos.get('two-org/utils')).toMatchObject({ funding: [{ platform: 'OPEN_COLLECTIVE', url: 'https://opencollective.com/two' }] })
  })

  it('does not overwrite cached contributors with a later failure', async () => {
    const db = await createTestDatabase()
    const world = createWorld()
    await scanAs(db, world, 'alice')
    world.repos.find(r => r.name === 'lib')!.failFor = { bob: { stats: 500 } }
    const later = await scanAs(db, world, 'bob', new Date(NOW.getTime() + 15 * DAY))
    expect(later.repos.get('four/lib')).toMatchObject({ status: 'ok' })
    expect(later.repos.get('four/lib')!.contributors.map(c => c.login)).toEqual(['helper', 'maintainer-two'])
  })
})

describe('the shared profile and named account cache', () => {
  function failingAccounts(errorType: string) {
    const world = createWorld()
    const fake = createFakeFetch(world)
    const state = { failing: true, requests: [] as string[] }
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const request = new Request(input, init)
      if (request.url === 'https://api.github.com/graphql') {
        const { query, variables } = await request.clone().json() as { query: string, variables: Record<string, unknown> }
        if (query.includes('nodes(ids') || query.includes('repositoryOwner(')) {
          state.requests.push(query.includes('nodes(ids') ? 'nodes' : 'owners')
          if (state.failing) {
            const nodes = query.includes('nodes(ids')
            const count = nodes ? (variables.ids as string[]).length : Object.keys(variables).length
            const errors = Array.from({ length: count }, (_, i) => ({ type: errorType, path: nodes ? ['nodes', i] : [`a${i}`], message: errorType }))
            const data = nodes ? { nodes: Array.from({ length: count }, () => null) } : Object.fromEntries(Array.from({ length: count }, (_, i) => [`a${i}`, null]))
            return new Response(JSON.stringify({ data, errors }), { headers: { 'content-type': 'application/json', 'x-ratelimit-remaining': '4000' } })
          }
        }
      }
      return fake(input, init)
    }
    return { fetch, state }
  }

  async function scan(db: Database, login: string, fetch: typeof globalThis.fetch) {
    const events: DiscoverEvent[] = []
    for await (const event of discover([{ ecosystem: 'npm', name: 'four-lib', direct: true }], { db, github: createGitHubClient(`gho_${login}`, { fetch }), fetch, now: () => NOW, sleep: async () => {} })) {
      events.push(event)
    }
    return events
  }

  it('does not share a profile or account lookup that failed for another reason', async () => {
    const db = await createTestDatabase()
    const { fetch, state } = failingAccounts('INTERNAL')
    const first = await scan(db, 'alice', fetch)
    expect(first.some(e => e.type === 'sponsors' || e.type === 'accounts')).toBe(false)

    state.failing = false
    state.requests = []
    const second = await scan(db, 'bob', fetch)
    expect(state.requests.sort()).toEqual(['nodes', 'owners'])
    expect(second).toContainEqual({ type: 'accounts', accounts: [expect.objectContaining({ login: 'tiny-org' })] })
    expect(second.some(e => e.type === 'sponsors' && e.profiles.some(p => p.id === 2002 && p.hasSponsorsListing))).toBe(true)
  })

  it('shares a profile or account GitHub reports as NOT_FOUND', async () => {
    const db = await createTestDatabase()
    const { fetch, state } = failingAccounts('NOT_FOUND')
    const first = await scan(db, 'alice', fetch)
    expect(first.some(e => e.type === 'sponsors' && e.profiles.every(p => !p.hasSponsorsListing))).toBe(true)

    state.requests = []
    await scan(db, 'bob', fetch)
    expect(state.requests).toEqual([])
  })
})

describe('the scanning account', () => {
  async function scanAs(db: Database, world: FakeWorld, login: string, id: number) {
    const fetch = createFakeFetch(world)
    const events: DiscoverEvent[] = []
    for await (const event of discover([{ ecosystem: 'npm', name: 'four-lib', direct: true }], { db, github: createGitHubClient(`gho_${login}`, { fetch }), fetch, now: () => NOW, sleep: async () => {}, viewer: { id, login } })) {
      events.push(event)
    }
    return events
  }

  const profilesOf = (events: DiscoverEvent[], id: number) => events.flatMap(e => e.type === 'sponsors' ? e.profiles.filter(p => p.id === id) : [])
  const rankedAs = (events: DiscoverEvent[], login: string) => events.flatMap(e => e.type === 'ranked' ? e.ranking.people.filter(p => p.login === login) : [])[0]

  it.each([
    ['a contributor', 'maintainer-two', 2002, 250, undefined],
    ['named in a funding file', 'maintainer-one', 2001, 3, 'github: [tiny-org, maintainer-one]\n'],
  ])('is left out of its own scan, and nothing read about it is shared, when the scanning account is %s', async (_, login, id, count, funding) => {
    const db = await createTestDatabase()
    const world = createWorld()
    world.codes[login] = login
    if (funding) {
      world.repos.find(r => r.owner === 'four' && r.name === 'lib')!.files!['.github/funding.yml'] = funding
    }

    const own = await scanAs(db, world, login, id)
    expect(JSON.stringify(own)).not.toContain(login)
    expect(await db.select().from(sponsorProfiles).where(eq(sponsorProfiles.accountId, id))).toEqual([])

    const other = await scanAs(db, world, 'bob', 1002)
    expect(profilesOf(other, id).map(p => p.sponsorsCount)).toContain(count)
    expect(rankedAs(other, login)).toMatchObject({ sponsorsCount: count })
  })
})

describe('field errors inside a profile or account', () => {
  function partialFailures() {
    const fake = createFakeFetch(createWorld())
    const state = { failing: true, requests: [] as string[] }
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const request = new Request(input, init)
      if (request.url !== 'https://api.github.com/graphql') {
        return fake(input, init)
      }
      const { query } = await request.clone().json() as { query: string }
      const kind = query.includes('nodes(ids') ? 'nodes' : query.includes('repositoryOwner(') ? 'owners' : null
      const response = await fake(input, init)
      if (!kind) {
        return response
      }
      state.requests.push(kind)
      if (!state.failing) {
        return response
      }
      const body = await response.json() as { data: Record<string, unknown> }
      const errors: unknown[] = []
      if (kind === 'nodes') {
        const nodes = body.data.nodes as ({ sponsors: unknown } | null)[]
        nodes.forEach((node, i) => {
          if (node) {
            node.sponsors = null
            errors.push({ type: 'INTERNAL', path: ['nodes', i, 'sponsors'], message: 'Something went wrong.' })
          }
        })
      }
      else {
        for (const [alias, owner] of Object.entries(body.data)) {
          if (owner) {
            (owner as { sponsors: unknown }).sponsors = null
            errors.push({ type: 'INTERNAL', path: [alias, 'sponsors'], message: 'Something went wrong.' })
          }
        }
      }
      return new Response(JSON.stringify({ ...body, errors }), { headers: { 'content-type': 'application/json', 'x-ratelimit-remaining': '4000' } })
    }
    return { fetch, state }
  }

  it('treats a node with a field error as a failed lookup and retries it on the next scan', async () => {
    const db = await createTestDatabase()
    const { fetch, state } = partialFailures()
    const events: DiscoverEvent[] = []
    for await (const event of discover([{ ecosystem: 'npm', name: 'four-lib', direct: true }], { db, github: createGitHubClient('gho_alice', { fetch }), fetch, now: () => NOW, sleep: async () => {} })) {
      events.push(event)
    }
    expect(events.some(e => e.type === 'sponsors' || e.type === 'accounts')).toBe(false)

    state.failing = false
    state.requests = []
    const second: DiscoverEvent[] = []
    for await (const event of discover([{ ecosystem: 'npm', name: 'four-lib', direct: true }], { db, github: createGitHubClient('gho_bob', { fetch }), fetch, now: () => NOW, sleep: async () => {} })) {
      second.push(event)
    }
    expect(state.requests.sort()).toEqual(['nodes', 'owners'])
    expect(second.some(e => e.type === 'sponsors' && e.profiles.some(p => p.id === 2002 && p.hasSponsorsListing && p.sponsorsCount === 250))).toBe(true)
  })
})

describe('lookupState', () => {
  it.each([
    [[], { a: 1 }, 'ok'],
    [[], null, 'failed'],
    [[{ type: 'NOT_FOUND', path: ['nodes', 0], message: '' }], null, 'missing'],
    [[{ type: 'NOT_FOUND', path: ['nodes', 0], message: '' }], { a: 1 }, 'failed'],
    [[{ type: 'INTERNAL', path: ['nodes', 0, 'sponsors'], message: '' }], { a: 1 }, 'failed'],
    [[{ type: 'INTERNAL', path: ['nodes'], message: '' }], { a: 1 }, 'failed'],
    [[{ type: 'INTERNAL', message: '' }], { a: 1 }, 'failed'],
    [[{ type: 'NOT_FOUND', path: ['nodes', 1], message: '' }], { a: 1 }, 'ok'],
    [[{ type: 'FORBIDDEN', path: ['nodes', 0], message: '' }], null, 'failed'],
  ] as const)('reads %j with %j as %s', (errors, value, expected) => {
    expect(lookupState([...errors] as GraphQLError[], ['nodes', 0], value)).toBe(expected)
  })
})

describe('the shared package cache', () => {
  async function scanPackages(db: Database, world: FakeWorld, now: Date) {
    const requests: FakeRequest[] = []
    const fetch = createFakeFetch(world, { onRequest: request => requests.push(request) })
    const events: DiscoverEvent[] = []
    for await (const event of discover([{ ecosystem: 'npm', name: 'not-on-npm', direct: true }, { ecosystem: 'npm', name: 'no-repo', direct: true }], { db, github: createGitHubClient('gho_alice', { fetch }), fetch, now: () => now, sleep: async () => {} })) {
      events.push(event)
    }
    const registry = requests.filter(r => r.url.startsWith('https://registry.npmjs.org/')).map(r => new URL(r.url).pathname)
    return { events, registry }
  }

  it('keeps a package missing from the registry for one day, and one without a repository for a week', async () => {
    const db = await createTestDatabase()
    const world = createWorld()
    const first = await scanPackages(db, world, NOW)
    expect(first.events[0]).toEqual({ type: 'resolved', repos: 0, unresolved: ['not-on-npm', 'no-repo'], lookupFailed: [] })

    world.packages['not-on-npm'] = 'four/lib'
    const sameDay = await scanPackages(db, world, new Date(NOW.getTime() + 12 * 60 * 60 * 1000))
    expect(sameDay.registry).toEqual([])
    expect(sameDay.events[0]).toMatchObject({ unresolved: ['not-on-npm', 'no-repo'] })

    const nextDay = await scanPackages(db, world, new Date(NOW.getTime() + DAY + 60_000))
    expect(nextDay.registry).toEqual(['/not-on-npm/latest'])
    expect(nextDay.events[0]).toEqual({ type: 'resolved', repos: 1, unresolved: ['no-repo'], lookupFailed: [] })
  })

  it('keeps packages of the same name in different ecosystems apart', async () => {
    const db = await createTestDatabase()
    const world = createWorld()
    world.ecosystemPackages = { 'pypi:no-repo': 'https://github.com/four/lib' }
    async function scan() {
      const requests: FakeRequest[] = []
      const fetch = createFakeFetch(world, { onRequest: request => requests.push(request) })
      const events: DiscoverEvent[] = []
      const packages = [{ ecosystem: 'npm' as const, name: 'no-repo', direct: true }, { ecosystem: 'pypi' as const, name: 'no-repo', direct: true }]
      for await (const event of discover(packages, { db, github: createGitHubClient('gho_alice', { fetch }), fetch, now: () => NOW, sleep: async () => {} })) {
        events.push(event)
      }
      return { events, lookups: requests.filter(r => !r.url.startsWith('https://api.github.com')).map(r => r.url) }
    }

    const first = await scan()
    expect(first.events[0]).toEqual({ type: 'resolved', repos: 1, unresolved: ['no-repo'], lookupFailed: [] })
    expect(first.lookups.sort()).toEqual(['https://packages.ecosyste.ms/api/v1/registries/pypi.org/packages/no-repo/codemeta', 'https://registry.npmjs.org/no-repo/latest'])

    const second = await scan()
    expect(second.lookups).toEqual([])
    expect(second.events[0]).toEqual({ type: 'resolved', repos: 1, unresolved: ['no-repo'], lookupFailed: [] })
    expect(second.events).toContainEqual({ type: 'repo', repo: expect.objectContaining({ repo: 'four/lib', packages: ['no-repo'] }) })
  })
})
