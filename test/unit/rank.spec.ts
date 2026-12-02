import { describe, expect, it } from 'vitest'
import { githubFundingLogin, rankDiscovery } from '../../shared/utils/discovery/rank'
import type { NamedAccount, RepoContributor, ScannedRepo, SponsorProfile } from '../../shared/utils/discovery/types'

type Contribution = [login: string, id: number, commits: number, activeWeeks?: number]

/** Active weeks default to one per commit; shares come from the repository's total. */
function repo(name: string, direct: boolean, contributors: Contribution[], funding: ScannedRepo['funding'] = []): ScannedRepo {
  const total = contributors.reduce((sum, [, , commits]) => sum + commits, 0)
  return {
    repo: name,
    packages: [name.split('/')[1]!],
    direct,
    status: 'ok',
    funding,
    truncated: false,
    contributors: contributors.map(([login, id, commits, activeWeeks]): RepoContributor => ({
      id,
      login,
      avatarUrl: '',
      commits,
      activeWeeks: activeWeeks ?? Math.min(commits, 52),
      commitShare: commits / total,
    })),
  }
}

function profiles(entries: [id: number, listing: boolean, count: number | null][]): Map<number, SponsorProfile> {
  return new Map(entries.map(([id, hasSponsorsListing, sponsorsCount]) => [id, { id, hasSponsorsListing, sponsorsCount }]))
}

function accounts(entries: NamedAccount[]): Map<string, NamedAccount> {
  return new Map(entries.map(account => [account.login.toLowerCase(), account]))
}

const openCollective = { platform: 'OPEN_COLLECTIVE', url: 'https://opencollective.com/project' }

describe('rankDiscovery', () => {
  it('ranks people with a Sponsors listing first', () => {
    const { people } = rankDiscovery(
      [repo('a/a', true, [['busy', 1, 500], ['listed', 2, 3]])],
      profiles([[2, true, 100]]),
    )
    expect(people.map(p => p.login)).toEqual(['listed', 'busy'])
  })

  it('ranks people on direct dependencies above people on transitive ones', () => {
    const { people } = rankDiscovery(
      [repo('a/direct', true, [['direct-dev', 1, 2], ['other', 3, 18]]), repo('a/deep', false, [['deep-dev', 2, 900]])],
      new Map(),
    )
    expect(people.filter(p => p.login !== 'other').map(p => p.login)).toEqual(['direct-dev', 'deep-dev'])
  })

  it('sums commits across the scanned tree, then breaks ties by breadth', () => {
    const { people } = rankDiscovery(
      [
        repo('a/one', true, [['wide', 1, 5], ['deep', 2, 10], ['narrow', 3, 10]]),
        repo('a/two', true, [['wide', 1, 5], ['other', 4, 20]]),
      ],
      new Map(),
    )
    expect(people.filter(p => p.login !== 'other').map(p => [p.login, p.commits, p.repos.length])).toEqual([
      ['wide', 10, 2],
      ['deep', 10, 1],
      ['narrow', 10, 1],
    ])
  })

  it('boosts people with few sponsors', () => {
    const { people } = rankDiscovery(
      [repo('a/a', true, [['popular', 1, 12], ['overlooked', 2, 10]])],
      profiles([[1, true, 400], [2, true, 2]]),
    )
    expect(people.map(p => p.login)).toEqual(['overlooked', 'popular'])
  })

  it('keeps every active contributor of a repository that names only Open Collective', () => {
    const { people, projects } = rankDiscovery(
      [repo('a/funded', true, [['one', 1, 3], ['two', 2, 2], ['three', 3, 1]], [openCollective])],
      new Map(),
    )
    expect(people.map(p => p.login)).toEqual(['one', 'two', 'three'])
    expect(projects).toEqual([expect.objectContaining({ repo: 'a/funded', sponsorLogins: [], otherFunding: [openCollective], contributors: ['one', 'two', 'three'] })])
  })

  it('keeps every active contributor of a repository that names only one organisation, and adds the organisation', () => {
    const { people } = rankDiscovery(
      [repo('a/org-funded', true, [['one', 1, 3], ['two', 2, 2]], [{ platform: 'GITHUB', url: 'https://github.com/the-org' }])],
      new Map(),
      accounts([{ id: 9, login: 'the-org', type: 'Organization', avatarUrl: 'https://avatars.example/9' }]),
    )
    expect(people.map(p => p.login).sort()).toEqual(['one', 'the-org', 'two'])
    expect(people.find(p => p.login === 'the-org')).toMatchObject({ id: 9, type: 'Organization', namedBy: ['a/org-funded'], commits: 0 })
  })

  it('boosts accounts named by a project without putting them above listed contributors with more activity', () => {
    const { people } = rankDiscovery(
      [repo('a/a', true, [['prolific', 1, 400], ['peer', 3, 6], ['named-dev', 2, 5]], [{ platform: 'GITHUB', url: 'https://github.com/named-dev' }])],
      profiles([[1, true, 500], [3, true, 500]]),
    )
    expect(people.map(p => [p.login, p.namedBy])).toEqual([['prolific', []], ['named-dev', ['a/a']], ['peer', []]])
  })

  it('ranks an account named by a project with the people who have a Sponsors listing', () => {
    const { people } = rankDiscovery(
      [repo('a/a', true, [['unlisted', 1, 50], ['named-dev', 2, 1]], [{ platform: 'GITHUB', url: 'https://github.com/named-dev' }])],
      new Map(),
    )
    expect(people.map(p => p.login)).toEqual(['named-dev', 'unlisted'])
  })

  it('lists every repository as a project with its GitHub accounts and other funding links', () => {
    const { projects } = rankDiscovery(
      [
        repo('a/deep', false, [], [openCollective]),
        repo('a/none', true, []),
        repo('a/direct', true, [], [
          { platform: 'GITHUB', url: 'https://github.com/direct-org' },
          { platform: 'GITHUB', url: 'https://github.com/sponsors/second' },
          { platform: 'TIDELIFT', url: 'https://tidelift.com/funding/github/npm/direct' },
        ]),
      ],
      new Map(),
    )
    expect(projects.map(p => [p.repo, p.sponsorLogins, p.otherFunding.map(link => link.platform)])).toEqual([
      ['a/direct', ['direct-org', 'second'], ['TIDELIFT']],
      ['a/none', [], []],
      ['a/deep', [], ['OPEN_COLLECTIVE']],
    ])
  })
})

describe('sustained contribution', () => {
  it('lists nobody for one commit in each of 40 repositories, and gives them no breadth', () => {
    const repos = Array.from({ length: 40 }, (_, i) => repo(`r/${i}`, i < 5, [[`owner-${i}`, 100 + i, 99, 30], ['drive-by', 1, 1, 1]]))
    const { people, projects } = rankDiscovery(repos, profiles([[1, true, 0]]))
    const driveBy = people.find(p => p.login === 'drive-by')!
    expect(driveBy).toMatchObject({ listed: false, listedRepos: [] })
    expect(driveBy.repos).toHaveLength(40)
    expect(people.at(-1)!.login).toBe('drive-by')
    expect(projects.every(p => p.otherContributors.includes('drive-by') && !p.contributors.includes('drive-by'))).toBe(true)
  })

  it('counts breadth only over the repositories a person is listed for', () => {
    const { people } = rankDiscovery([
      repo('r/one', false, [['focused', 3, 22, 7], ['wanderer', 2, 20, 6], ['owner', 4, 58, 12]]),
      repo('r/two', false, [['wanderer', 2, 1, 1], ['owner-two', 5, 99, 12]]),
    ], new Map())
    expect(people.find(p => p.login === 'wanderer')!.listedRepos).toEqual(['r/one'])
    expect(people.map(p => p.login)).toEqual(['owner-two', 'owner', 'focused', 'wanderer'])
  })

  it('lists a sole maintainer with one commit in the year', () => {
    const { people } = rankDiscovery([repo('r/solo', false, [['solo', 1, 1, 1]])], new Map())
    expect(people[0]).toMatchObject({ login: 'solo', listed: true, listedRepos: ['r/solo'] })
  })

  it.each([
    ['a 5% share', 1, 19, true],
    ['just under a 5% share', 1, 20, false],
  ])('lists one commit in one week with %s: %s', (_, commits, others, listed) => {
    const { people } = rankDiscovery([repo('r/a', false, [['other', 2, others, 40], ['edge', 1, commits, 1]])], new Map())
    expect(people.find(p => p.login === 'edge')!.listed).toBe(listed)
  })

  it('lists commits in two separate weeks whatever the share', () => {
    const { people } = rankDiscovery([repo('r/a', false, [['other', 2, 998, 52], ['edge', 1, 2, 2]])], new Map())
    expect(people.find(p => p.login === 'edge')!.listed).toBe(true)
  })

  it('counts sustained activity up to 12 weeks and no further', () => {
    const { people } = rankDiscovery([repo('r/a', false, [['b-forty', 2, 50, 40], ['a-twelve', 1, 50, 12], ['a-six', 3, 50, 6]])], new Map())
    expect(people.map(p => p.login)).toEqual(['a-twelve', 'b-forty', 'a-six'])
  })

  it('counts contributions to direct dependencies double', () => {
    const { people } = rankDiscovery([
      repo('r/direct', true, [['focused', 1, 50, 6], ['other', 3, 50, 6]]),
      repo('r/direct-two', true, [['spread', 2, 1, 2], ['big', 4, 49, 40]]),
      repo('r/deep', false, [['spread', 2, 50, 6], ['other-deep', 5, 50, 6]]),
    ], new Map())
    const order = people.map(p => p.login)
    expect(order.indexOf('focused')).toBeLessThan(order.indexOf('spread'))
  })
})

describe('ranking adjustments', () => {
  it('moves an unlisted account to the end of the ranking but keeps it', () => {
    const repos = [repo('r/a', true, [['script', 1, 80, 40], ['person', 2, 20, 10]])]
    const { people, projects } = rankDiscovery(repos, new Map(), new Map(), { unlisted: new Set(['script']), noBreadth: new Set() })
    expect(people.map(p => [p.login, p.listed])).toEqual([['person', true], ['script', false]])
    expect(projects[0]).toMatchObject({ contributors: ['person'], otherContributors: ['script'] })
  })

  it('never unlists an account a funding configuration names', () => {
    const repos = [repo('r/a', true, [['named', 1, 80, 40]], [{ platform: 'GITHUB', url: 'https://github.com/named' }])]
    const { people } = rankDiscovery(repos, new Map(), new Map(), { unlisted: new Set(['named']), noBreadth: new Set(['named']) })
    expect(people[0]).toMatchObject({ login: 'named', listed: true, listedRepos: ['r/a'] })
  })

  it('ranks a mixed account without its breadth', () => {
    const repos = [
      repo('r/a', true, [['filler-a', 3, 60, 40], ['narrow', 2, 30, 10], ['wide', 1, 10, 5]]),
      repo('r/b', true, [['filler-b', 4, 85, 40], ['wide', 1, 15, 5]]),
    ]
    const order = (ranking: ReturnType<typeof rankDiscovery>) => ranking.people.map(p => p.login).filter(login => login === 'wide' || login === 'narrow')
    expect(order(rankDiscovery(repos, new Map()))).toEqual(['wide', 'narrow'])
    expect(order(rankDiscovery(repos, new Map(), new Map(), { unlisted: new Set(), noBreadth: new Set(['wide']) }))).toEqual(['narrow', 'wide'])
  })
})

describe('githubFundingLogin', () => {
  it.each([
    [{ platform: 'GITHUB', url: 'https://github.com/pi0' }, 'pi0'],
    [{ platform: 'GITHUB', url: 'https://github.com/sponsors/h3js' }, 'h3js'],
    [{ platform: 'CUSTOM', url: 'https://github.com/pi0' }, null],
    [{ platform: 'GITHUB', url: 'https://evil.example/pi0' }, null],
    [{ platform: 'GITHUB', url: 'not a url' }, null],
  ])('reads %j', (link, expected) => {
    expect(githubFundingLogin(link)).toBe(expected)
  })
})
