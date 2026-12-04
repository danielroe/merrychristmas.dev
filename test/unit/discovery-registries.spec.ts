import { describe, expect, it, onTestFinished, vi } from 'vitest'
import './database-timeout'
import { packageRepos } from '../../server/database/schema'
import type { Database } from '../../server/utils/database'
import { discover, LOOKUP_TIMEOUT_MS } from '../../server/utils/discovery/pipeline'
import { backoffUntil, createRegistryFetch, RegistryHosts } from '../../server/utils/discovery/registry-limits'
import { createGitHubClient } from '../../server/utils/github'
import type { ParsedPackage } from '../../shared/utils/discovery/lockfile/types'
import type { DiscoverEvent } from '../../shared/utils/discovery/types'
import { createTestDatabase } from '../fixtures/database'
import { createFakeFetch } from '../fixtures/github/fake-github'
import type { FakeRequest, FakeWorld } from '../fixtures/github/fake-github'
import { createWorld, NOW } from '../fixtures/github/world'

const T = NOW.getTime()
const DAY = 24 * 60 * 60 * 1000
const ECOSYSTEMS = 'https://packages.ecosyste.ms/'

function resolvedOf(events: DiscoverEvent[]) {
  return events.find(event => event.type === 'resolved')
}

function shownRepos(events: DiscoverEvent[]) {
  return events.flatMap(event => event.type === 'repo' ? [event.repo.repo] : []).sort()
}

/** Scans on one server instance, with a clock that only `sleep` moves on, unless a test sets it. */
function instance(world: FakeWorld) {
  const hosts = new RegistryHosts()
  const requests: FakeRequest[] = []
  const sleeps: number[] = []
  const state = { time: T }
  const fake = createFakeFetch(world, { onRequest: request => requests.push(request) })
  async function scan(db: Database, packages: ParsedPackage[], fetch: typeof globalThis.fetch = fake, deadline?: number) {
    const before = requests.length
    const events: DiscoverEvent[] = []
    for await (const event of discover(packages, {
      db,
      github: createGitHubClient('gho_alice', { fetch: fake }),
      fetch,
      registryHosts: hosts,
      now: () => new Date(state.time),
      clock: () => state.time,
      deadline,
      sleep: async (ms) => {
        sleeps.push(ms)
        state.time += ms
      },
    })) {
      events.push(event)
    }
    return { events, lookups: requests.slice(before).filter(request => !request.url.startsWith('https://api.github.com')).map(request => request.url) }
  }
  return { hosts, requests, sleeps, state, fake, scan }
}

const pypi = (name: string): ParsedPackage => ({ ecosystem: 'pypi', name, direct: true })
const npm = (name: string): ParsedPackage => ({ ecosystem: 'npm', name, direct: true })

describe('backoffUntil', () => {
  const at = (status: number, headers: Record<string, string>) => backoffUntil(new Response(null, { status, headers }), T)

  it.each([
    [429, { 'retry-after': '120' }, T + 120_000],
    [429, { 'retry-after': new Date(T + 30_000).toUTCString() }, T + 30_000],
    [503, { 'retry-after': '5' }, T + 5000],
    [429, { 'x-ratelimit-reset': String(T / 1000 + 900) }, T + 900_000],
    [429, {}, T + 60_000],
    [429, { 'retry-after': '0' }, T + 60_000],
    [429, { 'retry-after': new Date(T - 30_000).toUTCString(), 'x-ratelimit-reset': String(T / 1000 + 900) }, T + 900_000],
    [429, { 'retry-after': '7200' }, T + 3_600_000],
    [200, { 'x-ratelimit-remaining': '99', 'x-ratelimit-reset': String(T / 1000 + 600) }, T + 600_000],
    [429, { 'retry-after': '1', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(T / 1000 + 600) }, T + 600_000],
  ])('reads a %i with %j as closed until %i', (status, headers, expected) => {
    expect(at(status, headers)).toBe(expected)
  })

  it.each([
    [503, {}],
    [500, { 'retry-after': '30' }],
    [200, { 'x-ratelimit-remaining': '100', 'x-ratelimit-reset': String(T / 1000 + 600) }],
    [200, { 'x-ratelimit-remaining': '14999', 'x-ratelimit-reset': String(T / 1000 + 600) }],
    [200, { 'x-ratelimit-remaining': '0' }],
  ])('leaves a host open after a %i with %j', (status, headers) => {
    expect(at(status, headers)).toBeNull()
  })
})

describe('createRegistryFetch', () => {
  it('keeps waiting when another lookup extends a short back-off during the wait, up to the most a lookup waits', async () => {
    const hosts = new RegistryHosts()
    let time = T
    const sleeps: number[] = []
    const refuse = (seconds: number) => hosts.observe('packages.ecosyste.ms', new Response(null, { status: 429, headers: { 'retry-after': String(seconds) } }), time)
    const sent: number[] = []
    const registryFetch = createRegistryFetch(async () => {
      sent.push(time)
      return new Response('{}')
    }, {
      hosts,
      clock: () => time,
      canWait: () => true,
      sleep: async (ms) => {
        sleeps.push(ms)
        if (sleeps.length === 1) refuse(2)
        time += ms
      },
    })

    refuse(1)
    await registryFetch(`${ECOSYSTEMS}a`)
    expect(sleeps).toEqual([1000, 1000])
    expect(sent).toEqual([T + 2000])

    refuse(3)
    await expect(registryFetch(`${ECOSYSTEMS}b`)).rejects.toThrow('Lookups to packages.ecosyste.ms are paused.')
    expect(sleeps).toEqual([1000, 1000])
    expect(sent).toHaveLength(1)
  })
})

describe('registry lookups under rate limiting', () => {
  it('sends nothing more to a host that responds with 429 until Retry-After, in this scan or the next, and reports those packages as not looked up', async () => {
    const db = await createTestDatabase()
    const world = createWorld()
    const names = Array.from({ length: 12 }, (_, i) => `limited-${i}`)
    world.registryFailures = Object.fromEntries(names.map(name => [`pypi:${name}`, { status: 429, headers: { 'retry-after': '120' } }]))
    world.ecosystemPackages = { 'pypi:later': 'https://github.com/four/lib' }
    const { scan, state, fake, sleeps } = instance(world)
    let refused = false
    let sentAfterRefusal = 0
    const watched: typeof globalThis.fetch = async (input, init) => {
      if (refused && new Request(input, init).url.startsWith(ECOSYSTEMS)) {
        sentAfterRefusal++
      }
      const response = await fake(input, init)
      refused ||= response.status === 429
      return response
    }

    const first = await scan(db, names.map(pypi), watched)
    expect(refused).toBe(true)
    expect(sentAfterRefusal).toBe(0)
    expect(first.lookups.length).toBeLessThan(names.length)
    expect(resolvedOf(first.events)).toEqual({ type: 'resolved', repos: 0, unresolved: [], lookupFailed: names })
    expect(first.events.some(event => event.type === 'stopped')).toBe(false)
    expect(sleeps).toEqual([])

    state.time = T + 60_000
    const second = await scan(db, [pypi('later'), npm('two-utils')])
    expect(second.lookups).toEqual(['https://registry.npmjs.org/two-utils/latest'])
    expect(resolvedOf(second.events)).toEqual({ type: 'resolved', repos: 1, unresolved: [], lookupFailed: ['later'] })
    expect(shownRepos(second.events)).toEqual(['two-org/utils'])

    state.time = T + 120_000
    const third = await scan(db, [pypi('later')])
    expect(third.lookups).toEqual([`${ECOSYSTEMS}api/v1/registries/pypi.org/packages/later/codemeta`])
    expect(resolvedOf(third.events)).toEqual({ type: 'resolved', repos: 1, unresolved: [], lookupFailed: [] })
    expect(shownRepos(third.events)).toEqual(['four/lib'])
  })

  it('sends nothing more to ecosyste.ms once fewer than 100 requests are left, until x-ratelimit-reset', async () => {
    const db = await createTestDatabase()
    const world = createWorld()
    world.ecosystemPackages = { 'pypi:first': 'https://github.com/four/lib', 'pypi:second': 'https://github.com/two/utils' }
    const { scan, state, fake } = instance(world)
    const reset = T / 1000 + 600
    const nearlySpent: typeof globalThis.fetch = async (input, init) => {
      const response = await fake(input, init)
      if (!new Request(input, init).url.startsWith(ECOSYSTEMS)) {
        return response
      }
      const headers = new Headers(response.headers)
      headers.set('x-ratelimit-limit', '15000')
      headers.set('x-ratelimit-remaining', '99')
      headers.set('x-ratelimit-reset', String(reset))
      return new Response(response.body, { status: response.status, headers })
    }

    const first = await scan(db, [pypi('first')], nearlySpent)
    expect(resolvedOf(first.events)).toEqual({ type: 'resolved', repos: 1, unresolved: [], lookupFailed: [] })

    state.time = reset * 1000 - 60_000
    const second = await scan(db, [pypi('second')], nearlySpent)
    expect(second.lookups).toEqual([])
    expect(resolvedOf(second.events)).toEqual({ type: 'resolved', repos: 0, unresolved: [], lookupFailed: ['second'] })

    state.time = reset * 1000
    const third = await scan(db, [pypi('second')], nearlySpent)
    expect(third.lookups).toHaveLength(1)
    expect(shownRepos(third.events)).toEqual(['two-org/utils'])
  })

  it('waits out a short Retry-After that fits in the scan, retrying at most once, and fails fast when it does not fit', async () => {
    const db = await createTestDatabase()
    const world = createWorld()
    world.ecosystemPackages = { 'pypi:busy': 'https://github.com/four/lib' }
    const { scan, state, fake, sleeps } = instance(world)
    const refusedFirst = (refusals: number): typeof globalThis.fetch => async (input, init) => {
      if (new Request(input, init).url.startsWith(ECOSYSTEMS) && refusals-- > 0) {
        return new Response(null, { status: 429, headers: { 'retry-after': '1' } })
      }
      return fake(input, init)
    }

    const retried = await scan(db, [pypi('busy')], refusedFirst(1))
    expect(sleeps).toEqual([1000])
    expect(resolvedOf(retried.events)).toEqual({ type: 'resolved', repos: 1, unresolved: [], lookupFailed: [] })

    await db.delete(packageRepos)
    const twice = await scan(db, [pypi('busy')], refusedFirst(2))
    expect(sleeps).toEqual([1000, 1000])
    expect(resolvedOf(twice.events)).toMatchObject({ lookupFailed: ['busy'] })

    const afterBackoff = await scan(db, [pypi('busy')])
    expect(sleeps).toEqual([1000, 1000, 1000])
    expect(afterBackoff.lookups).toHaveLength(1)
    expect(resolvedOf(afterBackoff.events)).toEqual({ type: 'resolved', repos: 1, unresolved: [], lookupFailed: [] })

    await db.delete(packageRepos)
    const late = await scan(db, [pypi('busy')], refusedFirst(1), state.time + 1000)
    expect(sleeps).toEqual([1000, 1000, 1000])
    expect(resolvedOf(late.events)).toMatchObject({ lookupFailed: ['busy'] })
    expect(late.events.some(event => event.type === 'stopped')).toBe(false)
  })
})

describe('registry lookups that hang', () => {
  function useFakeTimers() {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
  }

  async function settle() {
    for (let i = 0; i < 20; i++) {
      await new Promise(resolve => setImmediate(resolve))
    }
  }

  it('gives up on a lookup after the lookup timeout and goes on to the contributors of the packages that resolved', async () => {
    const db = await createTestDatabase()
    useFakeTimers()
    const world = createWorld()
    world.registryFailures = { 'npm:two-utils': 'hang' }
    let hung!: () => void
    const hanging = new Promise<void>((resolve) => {
      hung = resolve
    })
    const fake = createFakeFetch(world, {
      onRequest: (request) => {
        if (request.url.includes('/two-utils/')) hung()
      },
    })
    const events: DiscoverEvent[] = []
    let finished = false
    const done = (async () => {
      for await (const event of discover([npm('two-utils'), npm('four-lib')], {
        db,
        github: createGitHubClient('gho_alice', { fetch: fake }),
        fetch: fake,
        registryHosts: new RegistryHosts(),
        now: () => NOW,
        deadline: Date.now() + 240_000,
        sleep: async () => {},
      })) {
        events.push(event)
      }
      finished = true
    })()

    await hanging
    await settle()
    await vi.advanceTimersByTimeAsync(LOOKUP_TIMEOUT_MS - 1)
    expect(resolvedOf(events)).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    await vi.waitFor(() => expect(finished).toBe(true))
    await done

    expect(resolvedOf(events)).toEqual({ type: 'resolved', repos: 1, unresolved: [], lookupFailed: ['two-utils'] })
    const lib = events.find(event => event.type === 'repo' && event.repo.repo === 'four/lib')
    expect(lib).toMatchObject({ repo: { status: 'ok' } })
    expect(lib?.type === 'repo' && lib.repo.contributors.map(c => c.login)).toEqual(['helper', 'maintainer-two'])
    expect(events.some(event => event.type === 'stopped')).toBe(false)
    expect(events.at(-1)).toEqual({ type: 'done' })
  })

  it('stops sending to a registry once its lookups keep timing out, and still resolves Go modules on GitHub', async () => {
    const db = await createTestDatabase()
    useFakeTimers()
    const world = createWorld()
    const names = Array.from({ length: 20 }, (_, i) => `hung-${i}`)
    world.registryFailures = Object.fromEntries(names.map(name => [`cargo:${name}`, 'hang' as const]))
    const requests: FakeRequest[] = []
    const fake = createFakeFetch(world, { onRequest: request => requests.push(request) })
    const events: DiscoverEvent[] = []
    let finished = false
    const done = (async () => {
      for await (const event of discover([...names.map(name => ({ ecosystem: 'cargo' as const, name, direct: true })), { ecosystem: 'golang', name: 'github.com/four/lib', direct: true }], {
        db,
        github: createGitHubClient('gho_alice', { fetch: fake }),
        fetch: fake,
        registryHosts: new RegistryHosts(),
        now: () => NOW,
        deadline: Date.now() + 240_000,
        sleep: async () => {},
      })) {
        events.push(event)
      }
      finished = true
    })()

    await vi.waitFor(() => expect(requests.length).toBeGreaterThan(0))
    await settle()
    await vi.advanceTimersByTimeAsync(LOOKUP_TIMEOUT_MS)
    await vi.waitFor(() => expect(finished).toBe(true))
    await done

    expect(requests.filter(request => request.url.startsWith(ECOSYSTEMS)).length).toBeLessThan(names.length)
    expect(resolvedOf(events)).toEqual({ type: 'resolved', repos: 1, unresolved: [], lookupFailed: names })
    expect(shownRepos(events)).toEqual(['four/lib'])
    expect(events.some(event => event.type === 'stopped')).toBe(false)
  })
})

describe('registry failures and the package cache', () => {
  it('caches nothing about a package whose lookup failed', async () => {
    const db = await createTestDatabase()
    const world = createWorld()
    world.registryFailures = { 'npm:four-lib': { status: 500 } }
    const { scan } = instance(world)

    const failed = await scan(db, [npm('four-lib')])
    expect(resolvedOf(failed.events)).toEqual({ type: 'resolved', repos: 0, unresolved: [], lookupFailed: ['four-lib'] })
    expect(await db.select().from(packageRepos)).toEqual([])

    delete world.registryFailures
    const healthy = await scan(db, [npm('four-lib')])
    expect(healthy.lookups).toEqual(['https://registry.npmjs.org/four-lib/latest'])
    expect(shownRepos(healthy.events)).toEqual(['four/lib'])
  })

  it('keeps a stale repository when the lookup that would refresh it fails, and shows it meanwhile', async () => {
    const db = await createTestDatabase()
    const world = createWorld()
    const { scan, state } = instance(world)
    const cachedAt = T - 8 * DAY
    state.time = cachedAt
    await scan(db, [npm('four-lib')])

    world.registryFailures = { 'npm:four-lib': { status: 429, headers: { 'retry-after': '3600' } } }
    state.time = T
    const failed = await scan(db, [npm('four-lib')])
    expect(failed.lookups).toEqual(['https://registry.npmjs.org/four-lib/latest'])
    expect(resolvedOf(failed.events)).toEqual({ type: 'resolved', repos: 1, unresolved: [], lookupFailed: [] })
    expect(shownRepos(failed.events)).toEqual(['four/lib'])
    expect(await db.select().from(packageRepos)).toEqual([
      { ecosystem: 'npm', name: 'four-lib', repo: 'four/lib', missing: false, fetchedAt: new Date(cachedAt) },
    ])
  })
})
