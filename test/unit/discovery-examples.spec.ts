import { describe, expect, it } from 'vitest'
import data from '../../server/utils/discovery/example-scans.json'
import { firstPageOf, isExampleSlug, summariseExample, withoutOptedOut } from '../../shared/utils/discovery/examples'
import type { DiscoverExample } from '../../shared/utils/discovery/examples'
import type { RankedPerson } from '../../shared/utils/discovery/types'

function person(login: string, id: number | null, extra: Partial<RankedPerson> = {}): RankedPerson {
  return {
    id,
    login,
    type: 'User',
    avatarUrl: '/a.png',
    commits: 1,
    repos: ['a/b'],
    listedRepos: ['a/b'],
    listed: true,
    namedBy: [],
    direct: true,
    hasSponsorsListing: true,
    sponsorsCount: null,
    ...extra,
  }
}

const example: DiscoverExample = {
  slug: 'example',
  source: 'a/b',
  description: 'A project.',
  scannedAt: '2026-12-01T00:00:00.000Z',
  packages: { total: 2, direct: 1 },
  repoTotal: 1,
  unresolved: [],
  ranking: {
    people: [person('alice', 1), person('bob', 2), person('carol', 3, { listed: false })],
    projects: [{
      repo: 'a/b',
      packages: ['a'],
      direct: true,
      status: 'ok',
      sponsorLogins: ['alice', 'bob'],
      otherFunding: [],
      contributors: ['alice', 'bob', 'carol'],
      otherContributors: ['carol'],
      truncated: false,
    }],
  },
}

describe('an example scan without the accounts that take no gifts', () => {
  it('is served as it is when no one opted out', () => {
    expect(withoutOptedOut(example, new Set())).toBe(example)
  })

  it('is served as it is when none of its own people opted out', () => {
    expect(withoutOptedOut(example, new Set([99]))).toBe(example)
  })

  it('leaves out the person, and their login in every list a project shows', () => {
    const served = withoutOptedOut(example, new Set([2]))
    expect(served.ranking.people.map(who => who.login)).toEqual(['alice', 'carol'])
    expect(served.ranking.projects[0]).toMatchObject({
      sponsorLogins: ['alice'],
      contributors: ['alice', 'carol'],
      otherContributors: ['carol'],
    })
    expect(example.ranking.people).toHaveLength(3)
  })

  it('matches a login whatever its case', () => {
    const mixed: DiscoverExample = { ...example, ranking: { ...example.ranking, people: [person('Alice', 1)] } }
    expect(withoutOptedOut(mixed, new Set([1])).ranking.projects[0]!.sponsorLogins).toEqual(['bob'])
  })
})

describe('the summary a picker shows', () => {
  it('counts the people the results list, and every project', () => {
    expect(summariseExample(example)).toEqual({
      slug: 'example',
      source: 'a/b',
      description: 'A project.',
      scannedAt: '2026-12-01T00:00:00.000Z',
      people: 2,
    })
  })
})

describe('the first page of a sample', () => {
  it('keeps the people its list shows first, and the counts of them all', () => {
    const page = firstPageOf(example, 2)
    expect(page.ranking.people.map(who => who.login)).toEqual(['alice', 'bob'])
    expect(page.totals).toEqual({ listed: 2, sponsorable: 2 })
    expect(page.ranking.projects).toBe(example.ranking.projects)
  })

  it('leaves out the people past the page, and the ones the list does not show', () => {
    expect(firstPageOf(example, 1).ranking.people.map(who => who.login)).toEqual(['alice'])
  })
})

describe('an example slug', () => {
  it('is a short segment of lowercase letters, digits and dashes', () => {
    for (const slug of ['nuxt', 'vue-3', 'a', 'x'.repeat(61), 'uv']) {
      expect(isExampleSlug(slug), slug).toBe(true)
    }
  })

  it('is nothing else', () => {
    for (const slug of [undefined, null, 7, '', 'Nuxt', '../nuxt', 'nuxt ', 'nuxt?x=1', 'x'.repeat(62), '-nuxt']) {
      expect(isExampleSlug(slug), JSON.stringify(slug)).toBe(false)
    }
  })
})

describe('the example scans committed for /discover', () => {
  const examples = (data as unknown as { examples: DiscoverExample[] }).examples

  it('are named once each, and reach people and projects', () => {
    expect(examples.map(scan => scan.slug)).toEqual([...new Set(examples.map(scan => scan.slug))])
    expect(examples.length).toBeGreaterThan(0)
    for (const scan of examples) {
      expect(scan.ranking.people.filter(who => who.listed).length, scan.slug).toBeGreaterThan(0)
      expect(scan.ranking.projects.length, scan.slug).toBeGreaterThan(0)
      expect(Number.isNaN(new Date(scan.scannedAt).getTime()), scan.slug).toBe(false)
    }
  })

  it('carry no sponsor count, so no number about anyone\'s money is served', () => {
    const withCount = examples.flatMap(scan => scan.ranking.people).filter(who => who.sponsorsCount !== null)
    expect(withCount).toEqual([])
  })

  it('name each person once, with the person behind every login a project shows', () => {
    for (const scan of examples) {
      const logins = scan.ranking.people.map(who => who.login.toLowerCase())
      expect(new Set(logins).size, scan.slug).toBe(logins.length)
      const known = new Set(logins)
      for (const project of scan.ranking.projects) {
        const named = [...project.sponsorLogins, ...project.contributors, ...project.otherContributors]
        expect(named.filter(login => !known.has(login.toLowerCase())), `${scan.slug}: ${project.repo}`).toEqual([])
      }
    }
  })
})
