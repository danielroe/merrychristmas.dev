import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import './database-timeout'
import { repoCache } from '../../server/database/schema'
import { createPgliteDatabase } from '../../server/utils/database'
import type { Database } from '../../server/utils/database'
import { AGENT_ACCOUNTS, withoutAgents } from '../../server/utils/discovery/agents'
import { discover } from '../../server/utils/discovery/pipeline'
import { createGitHubClient } from '../../server/utils/github'
import { rankDiscovery } from '../../shared/utils/discovery/rank'
import type { DiscoverEvent, ScannedRepo } from '../../shared/utils/discovery/types'
import { createFakeFetch } from '../fixtures/github/fake-github'
import type { FakeRequest, FakeWorld } from '../fixtures/github/fake-github'
import { createWorld, NOW } from '../fixtures/github/world'
import type { ParsedPackage } from '../../shared/utils/discovery/lockfile/types'

const PACKAGES: ParsedPackage[] = [{ ecosystem: 'npm', name: 'agent-lib', direct: true }]

function agentWorld(): FakeWorld {
  const world = createWorld()
  world.accounts.push({ id: 81847, login: 'claude', type: 'User', hasSponsorsListing: true })
  world.packages['agent-lib'] = 'agents/lib'
  world.repos.push({
    owner: 'agents',
    name: 'lib',
    contributors: [
      { login: 'claude', weeklyCommits: [30, 30] },
      { login: 'maintainer-one', weeklyCommits: [10, 0, 10] },
      { login: 'helper', weeklyCommits: [3] },
      { login: 'old-timer', weeklyCommits: [1] },
    ],
  })
  return world
}

async function scan(db: Database, world: FakeWorld) {
  const requests: FakeRequest[] = []
  const fetch = createFakeFetch(world, { onRequest: request => requests.push(request) })
  const events: DiscoverEvent[] = []
  for await (const event of discover(PACKAGES, { db, github: createGitHubClient('gho_bob', { fetch }), fetch, now: () => NOW, sleep: async () => {} })) {
    events.push(event)
  }
  const repos = events.flatMap(e => e.type === 'repo' ? [e.repo] : [])
  const ranking = events.findLast(e => e.type === 'ranked')
  return { events, repos, requests, ranking: ranking?.type === 'ranked' ? ranking.ranking : rankDiscovery(repos, new Map(), new Map()) }
}

function expectNoAgent(repos: ScannedRepo[], events: DiscoverEvent[], ranking: ReturnType<typeof rankDiscovery>) {
  const repo = repos.find(r => r.repo === 'agents/lib')!
  expect(repo.contributors.map(c => [c.login, c.commitShare])).toEqual([
    ['maintainer-one', 20 / 24],
    ['helper', 3 / 24],
    ['old-timer', 1 / 24],
  ])
  expect(ranking.people.map(p => p.login)).not.toContain('claude')
  const project = ranking.projects.find(p => p.repo === 'agents/lib')!
  expect(project.contributors).toEqual(['maintainer-one', 'helper'])
  expect(project.otherContributors).toEqual(['old-timer'])
  expect(JSON.stringify(events)).not.toMatch(/claude|81847/i)
}

describe('AI agent accounts', () => {
  it('lists each account by ID with its login', () => {
    expect([...AGENT_ACCOUNTS.values()]).toContain('claude')
    expect(AGENT_ACCOUNTS.get(81847)).toBe('claude')
  })

  it('leaves agents out and works out the other shares without their commits', () => {
    const contributors = [
      { id: 81847, login: 'claude', avatarUrl: '', commits: 6, activeWeeks: 2, commitShare: 0.6 },
      { id: 1, login: 'a', avatarUrl: '', commits: 3, activeWeeks: 1, commitShare: 0.3 },
      { id: 2, login: 'b', avatarUrl: '', commits: 1, activeWeeks: 1, commitShare: 0.1 },
    ]
    expect(withoutAgents(contributors).map(c => [c.login, c.commitShare])).toEqual([['a', 0.75], ['b', 0.25]])
    expect(withoutAgents(contributors.slice(1))).toEqual(contributors.slice(1))
  })

  it('never shows an agent whose commits lead a repository, in any list or count', async () => {
    const db = await createPgliteDatabase()
    const { repos, events, ranking } = await scan(db, agentWorld())
    expectNoAgent(repos, events, ranking)
    expect(ranking.people.find(p => p.login === 'helper')!.listed).toBe(true)
    expect(ranking.people.find(p => p.login === 'old-timer')!.listed).toBe(false)
  })

  it('leaves an agent out of a repository already in the shared cache', async () => {
    const db = await createPgliteDatabase()
    const world = agentWorld()
    await scan(db, world)
    const [cached] = await db.select().from(repoCache).where(eq(repoCache.repo, 'agents/lib'))
    expect(cached!.contributors!.map(c => c.login)).toContain('claude')

    const again = await scan(db, world)
    expect(again.requests.filter(r => r.url.endsWith('/stats/contributors'))).toEqual([])
    expectNoAgent(again.repos, again.events, again.ranking)
  })

  it('reports a repository with only agent commits as having none', async () => {
    const db = await createPgliteDatabase()
    const world = agentWorld()
    world.repos.find(r => r.name === 'lib' && r.owner === 'agents')!.contributors = [{ login: 'claude', weeklyCommits: [5] }]
    const { repos } = await scan(db, world)
    expect(repos[0]).toMatchObject({ status: 'empty', contributors: [] })
  })
})
