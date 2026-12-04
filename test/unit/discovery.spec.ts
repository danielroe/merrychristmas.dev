import { describe, expect, it, onTestFinished, vi } from 'vitest'
import './database-timeout'
import type { ParsedPackage } from '../../shared/utils/discovery/lockfile/types'
import type { DiscoverEvent, ScannedRepo } from '../../shared/utils/discovery/types'
import { activeContributors, isBot } from '../../server/utils/discovery/contributors'
import { discover } from '../../server/utils/discovery/pipeline'
import { rankDiscovery } from '../../shared/utils/discovery/rank'
import { parseGitHubRepository } from '../../server/utils/discovery/repository'
import { createGitHubClient, GitHubError, GitHubRateLimitError } from '../../server/utils/github'
import { createTestDatabase } from '../fixtures/database'
import { createFakeFetch } from '../fixtures/github/fake-github'
import type { FakeRequest } from '../fixtures/github/fake-github'
import { createWorld, NOW } from '../fixtures/github/world'

describe('parseGitHubRepository', () => {
  it.each([
    ['git+https://github.com/unjs/ufo.git', 'unjs/ufo'],
    [{ type: 'git', url: 'https://github.com/babel/babel.git', directory: 'packages/babel-code-frame' }, 'babel/babel'],
    ['github:vuejs/core', 'vuejs/core'],
    ['vuejs/core', 'vuejs/core'],
    ['git@github.com:nuxt/nuxt.git', 'nuxt/nuxt'],
    ['git://github.com/isaacs/node-glob.git', 'isaacs/node-glob'],
    ['https://www.github.com/owner/repo/tree/main/packages/x', 'owner/repo'],
    ['git+ssh://git@github.com/owner/repo.git', 'owner/repo'],
  ])('reads %j', (input, expected) => {
    const ref = parseGitHubRepository(input)
    expect(ref && `${ref.owner}/${ref.name}`).toBe(expected)
  })

  it.each([
    'gitlab:owner/repo',
    'https://gitlab.com/owner/repo',
    'https://github.com/owner',
    'https://github.com/-bad/repo',
    'https://github.com/owner/..',
    'https://evil.example/github.com/owner/repo',
    '',
    null,
    42,
  ])('rejects %j', (input) => {
    expect(parseGitHubRepository(input)).toBeNull()
  })
})

describe('activeContributors', () => {
  const week = 7 * 24 * 60 * 60
  const now = NOW.getTime() / 1000
  const author = (login: string, type = 'User') => ({ id: login.length, node_id: `U_${login}`, login, avatar_url: '', type })

  it('counts only commits from the last 52 weeks and drops bots', () => {
    const result = activeContributors([
      { total: 10, author: author('recent'), weeks: [{ w: now - 2 * week, a: 0, d: 0, c: 4 }, { w: now - 60 * week, a: 0, d: 0, c: 6 }] },
      { total: 6, author: author('lapsed'), weeks: [{ w: now - 53 * week, a: 0, d: 0, c: 6 }] },
      { total: 99, author: author('dependabot[bot]', 'Bot'), weeks: [{ w: now, a: 0, d: 0, c: 99 }] },
      { total: 3, author: null, weeks: [{ w: now, a: 0, d: 0, c: 3 }] },
    ], NOW)
    expect(result).toEqual([{ id: 6, nodeId: 'U_recent', login: 'recent', avatarUrl: '', commits: 4, activeWeeks: 1, commitShare: 4 / 7 }])
  })

  it('counts active weeks and each share of the non-bot commits', () => {
    const weeks = (counts: number[]) => counts.map((c, i) => ({ w: now - (counts.length - 1 - i) * week, a: 0, d: 0, c }))
    const result = activeContributors([
      { total: 9, author: author('steady'), weeks: weeks([3, 0, 3, 3]) },
      { total: 1, author: author('once'), weeks: weeks([1]) },
      { total: 90, author: author('renovate[bot]', 'Bot'), weeks: weeks([90]) },
    ], NOW)
    expect(result.map(c => [c.login, c.commits, c.activeWeeks, c.commitShare])).toEqual([
      ['steady', 9, 3, 0.9],
      ['once', 1, 1, 0.1],
    ])
  })

  it.each([
    ['renovate[bot]', 'Bot', true],
    ['some-app[bot]', 'User', true],
    ['renovate-bot', 'User', true],
    ['Greenkeeperio-Bot', 'User', true],
    ['robot', 'User', false],
  ])('treats %s (%s) as a bot: %s', (login, type, expected) => {
    expect(isBot(author(login, type))).toBe(expected)
  })
})

async function collect(events: AsyncIterable<DiscoverEvent>) {
  const all: DiscoverEvent[] = []
  for await (const event of events) {
    all.push(event)
  }
  return all
}

function setup(login = 'alice') {
  const world = createWorld()
  const requests: FakeRequest[] = []
  const fetch = createFakeFetch(world, { onRequest: request => requests.push(request) })
  const sleeps: number[] = []
  return {
    world,
    requests,
    sleeps,
    async run(db: Awaited<ReturnType<typeof createTestDatabase>>, packages: ParsedPackage[]) {
      const github = createGitHubClient(`gho_${login}`, { fetch })
      return await collect(discover(packages, {
        db,
        github,
        fetch,
        now: () => NOW,
        sleep: async (ms) => {
          sleeps.push(ms)
        },
      }))
    },
  }
}

const PACKAGES: ParsedPackage[] = [
  { ecosystem: 'npm', name: 'one-core', direct: true },
  { ecosystem: 'npm', name: 'one-core-helpers', direct: false },
  { ecosystem: 'npm', name: 'two-utils', direct: false },
  { ecosystem: 'npm', name: 'two-utils-renamed', direct: false },
  { ecosystem: 'npm', name: 'three-empty', direct: false },
  { ecosystem: 'npm', name: 'four-lib', direct: false },
  { ecosystem: 'npm', name: 'secret-thing', direct: false },
  { ecosystem: 'npm', name: 'gitlab-thing', direct: false },
  { ecosystem: 'npm', name: 'no-repo', direct: false },
  { ecosystem: 'npm', name: 'not-on-npm', direct: false },
]

function repos(events: DiscoverEvent[]): Map<string, ScannedRepo> {
  const byName = new Map<string, ScannedRepo>()
  for (const event of events) {
    if (event.type === 'repo') {
      byName.set(event.repo.repo, event.repo)
    }
    else if (event.type === 'funding') {
      byName.set(event.repo, { ...byName.get(event.repo)!, funding: event.funding })
    }
  }
  return byName
}

describe('discover', () => {
  it('resolves packages to repositories, contributors and Sponsors listings', async () => {
    const db = await createTestDatabase()
    const { run, requests, sleeps } = setup()
    const events = await run(db, PACKAGES)

    expect(events[0]).toEqual({ type: 'resolved', repos: 5, unresolved: ['gitlab-thing', 'no-repo', 'not-on-npm'], lookupFailed: [] })
    expect(events.at(-1)).toEqual({ type: 'done' })
    expect(events.some(e => e.type === 'stopped')).toBe(false)

    const byName = repos(events)
    expect([...byName.keys()].sort()).toEqual(['four/lib', 'one/core', 'secret/repo', 'three/empty', 'two-org/utils'])
    expect(events).toContainEqual({
      type: 'accounts',
      accounts: expect.arrayContaining([
        { id: 2001, login: 'maintainer-one', type: 'User', avatarUrl: 'https://avatars.githubusercontent.com/u/2001?v=4' },
        { id: 3001, login: 'tiny-org', type: 'Organization', avatarUrl: 'https://avatars.githubusercontent.com/u/3001?v=4' },
      ]),
    })

    const core = byName.get('one/core')!
    expect(core).toMatchObject({ status: 'ok', direct: true, packages: ['one-core', 'one-core-helpers'], truncated: false })
    expect(core.funding).toEqual([
      { platform: 'GITHUB', url: 'https://github.com/maintainer-one' },
      { platform: 'GITHUB', url: 'https://github.com/tiny-org' },
      { platform: 'OPEN_COLLECTIVE', url: 'https://opencollective.com/one' },
    ])
    expect(core.contributors.map(c => [c.login, c.commits, c.activeWeeks])).toEqual([
      ['maintainer-one', 20, 4],
      ['busy-script', 9, 3],
      ['patchy-dev', 4, 2],
      ['helper', 1, 1],
    ])

    expect(byName.get('two-org/utils')).toMatchObject({ status: 'ok', direct: false, packages: ['two-utils', 'two-utils-renamed'] })
    expect(events.filter(e => e.type === 'repo' && e.repo.repo === 'two-org/utils')).toHaveLength(1)
    expect(requests.filter(r => r.url.endsWith('/stats/contributors') && r.url.includes('utils'))).toHaveLength(1)
    expect(byName.get('three/empty')).toMatchObject({ status: 'empty', contributors: [] })
    expect(byName.get('secret/repo')).toMatchObject({ status: 'not-found', contributors: [] })

    expect(sleeps).toEqual([1000, 2000])
    expect(requests.filter(r => r.url.includes('/secret/repo/'))).toEqual([])

    const profiles = new Map(events.flatMap(e => e.type === 'sponsors' ? e.profiles.map(p => [p.id, p] as const) : []))
    expect(profiles.get(2001)).toEqual({ id: 2001, hasSponsorsListing: true, sponsorsCount: 3 })
    expect(profiles.get(2003)).toEqual({ id: 2003, hasSponsorsListing: false, sponsorsCount: 0 })

    for (const request of requests) {
      expect(['https://api.github.com', 'https://registry.npmjs.org']).toContain(new URL(request.url).origin)
      if (request.url.startsWith('https://registry.npmjs.org')) {
        expect(request.authorization).toBeNull()
      }
    }
  })

  it('resolves packages from other ecosystems through ecosyste.ms, and Go modules on GitHub from their path', async () => {
    const db = await createTestDatabase()
    const { world, run, requests } = setup()
    world.ecosystemPackages = {
      'pypi:one-core': 'https://github.com/one/core',
      'cargo:four-lib': 'https://github.com/four/lib/tree/main/crates/lib',
      'composer:someone/no-repo': null,
      'gem:on-gitlab': 'https://gitlab.com/someone/on-gitlab',
    }
    const events = await run(db, [
      { ecosystem: 'pypi', name: 'one-core', direct: true },
      { ecosystem: 'cargo', name: 'four-lib', direct: false },
      { ecosystem: 'golang', name: 'github.com/two-org/utils/v2', direct: false },
      { ecosystem: 'composer', name: 'someone/no-repo', direct: false },
      { ecosystem: 'gem', name: 'on-gitlab', direct: false },
      { ecosystem: 'gem', name: 'not-indexed', direct: false },
    ])

    expect(events[0]).toEqual({ type: 'resolved', repos: 3, unresolved: ['someone/no-repo', 'on-gitlab', 'not-indexed'], lookupFailed: [] })
    const byName = repos(events)
    expect(byName.get('one/core')).toMatchObject({ status: 'ok', direct: true, packages: ['one-core'] })
    expect(byName.get('four/lib')).toMatchObject({ status: 'ok', packages: ['four-lib'] })
    expect(byName.get('two-org/utils')).toMatchObject({ status: 'ok', packages: ['github.com/two-org/utils/v2'] })

    const lookups = requests.filter(r => r.url.startsWith('https://packages.ecosyste.ms/'))
    expect(lookups.map(r => new URL(r.url).pathname).sort()).toEqual([
      '/api/v1/registries/crates.io/packages/four-lib/codemeta',
      '/api/v1/registries/packagist.org/packages/someone%2Fno-repo/codemeta',
      '/api/v1/registries/pypi.org/packages/one-core/codemeta',
      '/api/v1/registries/rubygems.org/packages/not-indexed/codemeta',
      '/api/v1/registries/rubygems.org/packages/on-gitlab/codemeta',
    ])
    expect(lookups.every(r => r.authorization === null)).toBe(true)
    expect(requests.some(r => r.url.startsWith('https://registry.npmjs.org/'))).toBe(false)
  })

  it('returns every active contributor whatever the funding configuration names', async () => {
    const db = await createTestDatabase()
    const events = await setup().run(db, [{ ecosystem: 'npm', name: 'two-utils', direct: true }, { ecosystem: 'npm', name: 'four-lib', direct: false }])
    const byName = repos(events)
    expect(byName.get('two-org/utils')!.funding).toEqual([{ platform: 'OPEN_COLLECTIVE', url: 'https://opencollective.com/two' }])
    expect(byName.get('two-org/utils')!.contributors.map(c => c.login)).toEqual(['maintainer-two', 'helper'])
    expect(byName.get('four/lib')!.funding).toEqual([{ platform: 'GITHUB', url: 'https://github.com/tiny-org' }])
    expect(byName.get('four/lib')!.contributors.map(c => c.login)).toEqual(['helper', 'maintainer-two'])

    const profiles = new Map(events.flatMap(e => e.type === 'sponsors' ? e.profiles.map(p => [p.id, p] as const) : []))
    const accounts = new Map(events.flatMap(e => e.type === 'accounts' ? e.accounts.map(a => [a.login.toLowerCase(), a] as const) : []))
    const { people, projects } = rankDiscovery(byName.values(), profiles, accounts)
    expect(people.map(p => p.login).sort()).toEqual(['helper', 'maintainer-two', 'tiny-org'])
    expect(people.find(p => p.login === 'tiny-org')).toMatchObject({ namedBy: ['four/lib'], type: 'Organization', commits: 0 })
    expect(projects.find(p => p.repo === 'two-org/utils')).toMatchObject({ sponsorLogins: [], contributors: ['maintainer-two', 'helper'] })
  })

  it('sends every repository with its contributors before any funding, and finds each funding file in any case', async () => {
    const db = await createTestDatabase()
    const { run, requests } = setup()
    const events = await run(db, PACKAGES)
    const lastRepo = events.findLastIndex(e => e.type === 'repo')
    const firstFunding = events.findIndex(e => e.type === 'funding')
    expect(firstFunding).toBeGreaterThan(lastRepo)
    expect(events.filter(e => e.type === 'funding').map(e => e.type === 'funding' && e.repo).sort()).toEqual(['four/lib', 'one/core', 'three/empty', 'two-org/utils'])
    expect(repos(events).get('three/empty')!.funding).toEqual([{ platform: 'LIBERAPAY', url: 'https://liberapay.com/three' }])

    const paths = requests.filter(r => r.url.startsWith('https://api.github.com/repos/')).map(r => new URL(r.url).pathname)
    expect(paths.filter(p => p.includes('/contents')).sort()).toEqual([
      '/repos/four/lib/contents/.github',
      '/repos/four/lib/contents/.github/funding.yml',
      '/repos/one/core/contents/.github',
      '/repos/one/core/contents/.github/FUNDING.yml',
      '/repos/three/.github/contents',
      '/repos/three/.github/contents/funding.yml',
      '/repos/three/empty/contents/.github',
      '/repos/two-org/.github/contents',
      '/repos/two-org/.github/contents/.github',
      '/repos/two-org/.github/contents/.github/funding.yml',
      '/repos/two-org/utils/contents/.github',
    ])
  })

  it('reads the owner\'s default funding file once for all of its repositories', async () => {
    const db = await createTestDatabase()
    const { world, run, requests } = setup()
    world.repos.push(
      { owner: 'two-org', name: 'more', contributors: [{ login: 'helper', weeklyCommits: [1, 1] }] },
      { owner: 'two-org', name: 'extra', contributors: [{ login: 'helper', weeklyCommits: [1, 1] }] },
    )
    world.packages['two-more'] = 'two-org/more'
    world.packages['two-extra'] = 'two-org/extra'
    const byName = repos(await run(db, [{ ecosystem: 'npm', name: 'two-utils', direct: true }, { ecosystem: 'npm', name: 'two-more', direct: true }, { ecosystem: 'npm', name: 'two-extra', direct: true }]))
    for (const name of ['two-org/utils', 'two-org/more', 'two-org/extra']) {
      expect(byName.get(name)!.funding).toEqual([{ platform: 'OPEN_COLLECTIVE', url: 'https://opencollective.com/two' }])
    }
    expect(requests.filter(r => r.url.includes('/repos/two-org/.github/'))).toHaveLength(3)
  })

  it('serves a second scan from the shared cache without calling GitHub or npm', async () => {
    const db = await createTestDatabase()
    await setup('alice').run(db, PACKAGES)
    const second = setup('bob')
    const events = await second.run(db, PACKAGES)
    expect(second.requests).toEqual([])
    expect(repos(events).get('one/core')?.contributors.map(c => c.login)).toEqual(['maintainer-one', 'busy-script', 'patchy-dev', 'helper'])
    expect(events.filter(e => e.type === 'sponsors').flatMap(e => e.type === 'sponsors' ? e.profiles : []).length).toBeGreaterThan(0)
  })

  it('stops and says so when the rate limit is low, without retrying', async () => {
    const db = await createTestDatabase()
    const { run, requests } = setup('carol')
    const events = await run(db, PACKAGES)
    expect(events).toContainEqual({ type: 'stopped', reason: 'rate-limit', resetAt: new Date((NOW.getTime() / 1000 + 3600) * 1000).toISOString() })
    expect(requests.filter(r => r.url.startsWith('https://api.github.com')).map(r => new URL(r.url).pathname)).toEqual(['/graphql', '/repos/one/core/stats/contributors'])
    expect(events.at(-1)).toEqual({ type: 'done' })
  })

  it('starts no request at all once the deadline has passed', async () => {
    const db = await createTestDatabase()
    const requests: FakeRequest[] = []
    const fetch = createFakeFetch(createWorld(), { onRequest: request => requests.push(request) })
    const events = await collect(discover(PACKAGES, {
      db,
      github: createGitHubClient('gho_alice', { fetch }),
      fetch,
      now: () => NOW,
      deadline: 0,
    }))
    expect(events).toContainEqual({ type: 'stopped', reason: 'time-limit', resetAt: null })
    expect(requests).toEqual([])
  })

  it('makes no retry once the deadline passes during the statistics backoff', async () => {
    const db = await createTestDatabase()
    let clock = 0
    const requestTimes: number[] = []
    const fetch = createFakeFetch(createWorld(), { onRequest: () => requestTimes.push(clock) })
    const events = await collect(discover([{ ecosystem: 'npm', name: 'one-core', direct: true }], {
      db,
      github: createGitHubClient('gho_alice', { fetch }),
      fetch,
      now: () => NOW,
      clock: () => clock,
      deadline: 1500,
      sleep: async (ms) => {
        clock += ms
      },
    }))
    expect(requestTimes.every(time => time < 1500)).toBe(true)
    expect(events).toContainEqual({ type: 'stopped', reason: 'time-limit', resetAt: null })
    expect(events.find(e => e.type === 'repo' && e.repo.repo === 'one/core')).toMatchObject({ repo: { status: 'pending' } })
  })

  it.each(['registry.npmjs.org', '/stats/contributors'])('aborts a request to %s still in flight at the deadline', async (hangOn) => {
    const db = await createTestDatabase()
    const fake = createFakeFetch(createWorld())
    const hanging: typeof globalThis.fetch = (input, init) => new Request(input, init).url.includes(hangOn)
      ? new Promise((_, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal!.reason))
        })
      : fake(input, init)
    const started = Date.now()
    const events = await collect(discover([{ ecosystem: 'npm', name: 'four-lib', direct: true }], {
      db,
      github: createGitHubClient('gho_alice', { fetch: hanging }),
      fetch: hanging,
      now: () => NOW,
      deadline: Date.now() + 300,
    }))
    expect(Date.now() - started).toBeLessThan(5000)
    expect(events).toContainEqual({ type: 'stopped', reason: 'time-limit', resetAt: null })
    expect(events.at(-1)).toEqual({ type: 'done' })
  })

  it('cuts a statistics backoff short at the deadline', async () => {
    const db = await createTestDatabase()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const fake = createFakeFetch(createWorld())
    let computing: () => void
    const statsComputing = new Promise<void>((resolve) => {
      computing = resolve
    })
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const response = await fake(input, init)
      if (response.status === 202) computing()
      return response
    }
    const started = Date.now()
    let finishedAt = Infinity
    const done = collect(discover([{ ecosystem: 'npm', name: 'one-core', direct: true }], {
      db,
      github: createGitHubClient('gho_alice', { fetch }),
      fetch,
      now: () => NOW,
      deadline: started + 300,
    })).finally(() => {
      finishedAt = Date.now()
    })
    await statsComputing
    await new Promise(resolve => setImmediate(resolve))
    await vi.advanceTimersByTimeAsync(15_000)
    const events = await done
    expect(finishedAt - started).toBe(300)
    expect(events).toContainEqual({ type: 'stopped', reason: 'time-limit', resetAt: null })
  })
})

describe('createGitHubClient', () => {
  it('refuses path segments that could leave the intended route', async () => {
    const client = createGitHubClient('gho_alice', { fetch: createFakeFetch(createWorld()) })
    for (const segment of ['..', '.', 'a/b', 'a?b', '', '%2e%2e']) {
      await expect(client.rest(['repos', segment, 'x'])).rejects.toBeInstanceOf(GitHubError)
    }
  })

  it('does not follow a redirect off api.github.com', async () => {
    const client = createGitHubClient('gho_alice', {
      fetch: async () => new Response(null, { status: 301, headers: { location: 'https://evil.example/steal' } }),
    })
    await expect(client.rest(['repos', 'a', 'b'])).rejects.toMatchObject({ status: 502 })
  })

  it('keeps the search rate limit apart from the core limit', async () => {
    const urls: string[] = []
    const client = createGitHubClient('gho_alice', {
      fetch: async (input) => {
        const url = String(input)
        urls.push(url)
        const search = url.includes('/search/')
        return new Response(JSON.stringify(search ? { items: [] } : []), {
          status: 200,
          headers: {
            'x-ratelimit-remaining': search ? '2' : '500',
            'x-ratelimit-reset': '1700000000',
            'x-ratelimit-resource': search ? 'search' : 'core',
          },
        })
      },
    })
    await client.rest(['user', 'repos'])
    await client.search(['repositories'], { query: { q: 'nuxt in:name is:public' } })
    expect(urls).toEqual([
      'https://api.github.com/user/repos',
      'https://api.github.com/search/repositories?q=nuxt+in%3Aname+is%3Apublic',
    ])
    expect(client.limits.core?.remaining).toBe(500)
    expect(client.limits.search?.remaining).toBe(2)
    await expect(client.search(['repositories'])).rejects.toBeInstanceOf(GitHubRateLimitError)
  })

  it('follows a redirect for a renamed repository on api.github.com', async () => {
    const urls: string[] = []
    const client = createGitHubClient('gho_alice', {
      fetch: async (input) => {
        const url = String(input)
        urls.push(url)
        return url.includes('/repositories/')
          ? new Response('[]', { status: 200 })
          : new Response(null, { status: 301, headers: { location: 'https://api.github.com/repositories/1/stats/contributors' } })
      },
    })
    expect((await client.rest(['repos', 'old', 'name', 'stats', 'contributors'])).status).toBe(200)
    expect(urls).toEqual(['https://api.github.com/repos/old/name/stats/contributors', 'https://api.github.com/repositories/1/stats/contributors'])
  })
})
