import type { DiscoveryRanking, RankedProject } from './types'

/**
 * A scan kept for visitors who have not signed in, as `pnpm examples` writes it. It is the scan's
 * final ranking and the counts around it, without the raw repositories it was ranked from.
 */
export interface DiscoverExample {
  /** The URL segment that names it, such as `nuxt`. */
  slug: string
  /** The repository whose dependencies were scanned, such as `nuxt/nuxt`. */
  source: string
  /** A sentence about what the scan read. */
  description: string
  /** When the scan ran, as an ISO timestamp. */
  scannedAt: string
  packages: { total: number, direct: number }
  /** How many repositories the packages resolved to. */
  repoTotal: number
  /** Packages that have no GitHub repository, so they are not ranked. */
  unresolved: string[]
  ranking: DiscoveryRanking
  /** The whole sample's counts, when `ranking.people` carries only its first page. */
  totals?: { listed: number, sponsorable: number }
}

/** What the picker needs to offer an example, without its ranking. */
export interface DiscoverExampleSummary {
  slug: string
  source: string
  description: string
  scannedAt: string
  people: number
}

const EXAMPLE_SLUG = /^[a-z0-9][a-z0-9-]{0,60}$/

/** Whether a URL segment names an example scan. */
export function isExampleSlug(value: unknown): value is string {
  return typeof value === 'string' && EXAMPLE_SLUG.test(value)
}

export function summariseExample(example: DiscoverExample): DiscoverExampleSummary {
  return {
    slug: example.slug,
    source: example.source,
    description: example.description,
    scannedAt: example.scannedAt,
    people: example.ranking.people.filter(person => person.listed).length,
  }
}

/**
 * The example as a first paint needs it: the people its list shows at first, with the projects they
 * belong to, and the counts of the whole sample. The rest of the sample is read once the page is up.
 */
export function firstPageOf(example: DiscoverExample, size: number): DiscoverExample {
  const listed = example.ranking.people.filter(person => person.listed)
  return {
    ...example,
    ranking: { projects: example.ranking.projects, people: listed.slice(0, size) },
    totals: { listed: listed.length, sponsorable: listed.filter(person => person.hasSponsorsListing).length },
  }
}

/**
 * The example without the accounts that take no gifts. Their rows go, and their logins come out of
 * every project's lists, so an example never names someone who has turned gifts off since it was
 * generated.
 */
export function withoutOptedOut(example: DiscoverExample, optedOut: ReadonlySet<number>): DiscoverExample {
  if (optedOut.size === 0) {
    return example
  }
  const gone = new Set(
    example.ranking.people
      .filter(person => person.id !== null && optedOut.has(person.id))
      .map(person => person.login.toLowerCase()),
  )
  if (gone.size === 0) {
    return example
  }
  const keep = (logins: string[]) => logins.filter(login => !gone.has(login.toLowerCase()))
  const projects: RankedProject[] = example.ranking.projects.map(project => ({
    ...project,
    sponsorLogins: keep(project.sponsorLogins),
    contributors: keep(project.contributors),
    otherContributors: keep(project.otherContributors),
  }))
  return {
    ...example,
    ranking: { projects, people: example.ranking.people.filter(person => !gone.has(person.login.toLowerCase())) },
  }
}
