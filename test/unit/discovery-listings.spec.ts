import { describe, expect, it } from 'vitest'
import './database-timeout'
import type { ParsedPackage } from '../../shared/utils/discovery/lockfile/types'
import type { DiscoverEvent } from '../../shared/utils/discovery/types'
import { createPgliteDatabase } from '../../server/utils/database'
import { discover, MAX_PARTIAL_PROFILE_BATCHES } from '../../server/utils/discovery/pipeline'
import { createGitHubClient } from '../../server/utils/github'
import { createFakeFetch } from '../fixtures/github/fake-github'
import type { FakeWorld } from '../fixtures/github/fake-github'
import { createWorld, NOW } from '../fixtures/github/world'

/** `count` repositories of five people each, the `n`th answered after `n * delayMs`. */
function slowWorld(count: number, delayMs: number): { world: FakeWorld, packages: ParsedPackage[] } {
  const world = createWorld()
  const packages: ParsedPackage[] = []
  for (let r = 1; r <= count; r++) {
    const name = `slow-${r}`
    const contributors = Array.from({ length: 5 }, (_, j) => {
      const login = `${name}-p${j}`
      world.accounts.push({ id: 700_000 + r * 10 + j, login, type: 'User', hasSponsorsListing: j === 0, sponsorsCount: 4 })
      return { login, weeklyCommits: [3, 3] }
    })
    world.packages[name] = `slow/${name}`
    world.repos.push({ owner: 'slow', name, delayMs: r * delayMs, contributors })
    packages.push({ ecosystem: 'npm', name, direct: true })
  }
  return { world, packages }
}

async function scan(count: number, delayMs: number, profileIdleMs: number) {
  const { world, packages } = slowWorld(count, delayMs)
  const fake = createFakeFetch(world)
  let profileCalls = 0
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init)
    if (request.url.endsWith('/graphql') && (await request.clone().text()).includes('nodes(ids:')) profileCalls++
    return await fake(request)
  }
  const events: { at: number, event: DiscoverEvent }[] = []
  const started = performance.now()
  const db = await createPgliteDatabase()
  for await (const event of discover(packages, { db, github: createGitHubClient('gho_dave', { fetch }), fetch, now: () => NOW, sleep: async () => {}, profileIdleMs })) {
    events.push({ at: performance.now() - started, event })
  }
  return { events, profileCalls }
}

describe('Sponsors listings while a scan streams', () => {
  it('sends a partial batch a short while after its first contributor, while more keep coming', async () => {
    const { events, profileCalls } = await scan(6, 100, 250)
    const firstSponsors = events.find(({ event }) => event.type === 'sponsors' && event.profiles.some(p => p.id === 700_010))
    const lastRepo = events.findLast(({ event }) => event.type === 'repo')
    expect(firstSponsors).toBeDefined()
    expect(firstSponsors!.at).toBeLessThan(lastRepo!.at)
    expect(profileCalls).toBeGreaterThan(1)
    expect(profileCalls).toBeLessThanOrEqual(1 + MAX_PARTIAL_PROFILE_BATCHES)
  })

  it('sends at most a few partial batches, however slowly contributors arrive', async () => {
    const { events, profileCalls } = await scan(MAX_PARTIAL_PROFILE_BATCHES + 3, 60, 20)
    expect(profileCalls).toBeLessThanOrEqual(1 + MAX_PARTIAL_PROFILE_BATCHES)
    const listed = new Set(events.flatMap(({ event }) => event.type === 'sponsors' ? event.profiles.map(p => p.id) : []))
    expect(listed.size).toBe((MAX_PARTIAL_PROFILE_BATCHES + 3) * 5)
  })

  it('looks every listing up in one batch when the contributors come together', async () => {
    const { profileCalls } = await scan(3, 0, 1000)
    expect(profileCalls).toBe(1)
  })
})
