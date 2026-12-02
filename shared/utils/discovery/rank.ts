import { isGitHubLogin } from '../account/validation'
import type { DiscoveryRanking, FundingLink, NamedAccount, RankedPerson, RankedProject, ScannedRepo, SponsorProfile } from './types'
import { BREADTH_BOOST, contributionWeight, DIRECT_MULTIPLIER, FEW_SPONSORS, FEW_SPONSORS_BOOST, isListedContribution, MAX_BREADTH_BOOST, NAMED_BONUS_WEIGHT, NAMED_BOOST } from './weights'

/** The account a `GITHUB` funding link such as `https://github.com/octocat` points at. */
export function githubFundingLogin(link: FundingLink): string | null {
  if (link.platform !== 'GITHUB') {
    return null
  }
  try {
    const url = new URL(link.url)
    if (url.hostname !== 'github.com') {
      return null
    }
    const segments = url.pathname.split('/').filter(Boolean)
    const login = segments[0] === 'sponsors' ? segments[1] : segments[0]
    return isGitHubLogin(login) ? login : null
  }
  catch {
    return null
  }
}

export function sponsorsUrl(login: string): string {
  return `https://github.com/sponsors/${login}`
}

/** Server-side changes to the ranking, keyed by lowercased login. Never sent to the client. */
export interface RankingAdjustments {
  /** Listed for no repository. */
  unlisted: ReadonlySet<string>
  /** Ranked without their breadth. */
  noBreadth: ReadonlySet<string>
}

const NO_ADJUSTMENTS: RankingAdjustments = { unlisted: new Set(), noBreadth: new Set() }

function compareFlag(a: boolean, b: boolean): number {
  return Number(b) - Number(a)
}

/**
 * Ranks the people and projects behind a scan.
 *
 * Every active contributor is a person, whatever their repository's funding configuration says.
 * A contributor is listed for a repository when their contribution there is sustained or a real
 * share of it; the others are returned unlisted. Accounts a funding configuration names are
 * always listed, marked and boosted.
 *
 * Listed people come first, ordered by whether they are named by a project or have a Sponsors
 * listing, then whether they work on or are named by a direct dependency, then their weight
 * summed over the scanned repositories (direct ones counted double), boosted for being named, for
 * having few sponsors and for being listed in several repositories, then how many scanned
 * repositories they are listed for.
 */
export function rankDiscovery(
  repos: Iterable<ScannedRepo>,
  profiles: ReadonlyMap<number, SponsorProfile>,
  accounts: ReadonlyMap<string, NamedAccount> = new Map(),
  adjustments: RankingAdjustments = NO_ADJUSTMENTS,
): DiscoveryRanking {
  const projects: RankedProject[] = []
  const people = new Map<string, RankedPerson>()
  const weights = new Map<string, number>()

  function person(login: string, seed: Pick<RankedPerson, 'id' | 'login' | 'type' | 'avatarUrl'>): RankedPerson {
    const key = login.toLowerCase()
    let entry = people.get(key)
    if (!entry) {
      entry = { ...seed, commits: 0, repos: [], listedRepos: [], listed: false, namedBy: [], direct: false, hasSponsorsListing: false, sponsorsCount: null }
      people.set(key, entry)
      weights.set(key, 0)
    }
    return entry
  }

  for (const repo of repos) {
    const sponsorLogins = [...new Set(repo.funding.map(githubFundingLogin).filter((login): login is string => login !== null))]
    const named = new Set(sponsorLogins.map(login => login.toLowerCase()))
    const listed: string[] = []
    const others: string[] = []

    for (const contributor of repo.contributors) {
      const key = contributor.login.toLowerCase()
      const entry = person(contributor.login, { id: contributor.id, login: contributor.login, type: 'User', avatarUrl: contributor.avatarUrl })
      entry.id ??= contributor.id
      if (contributor.acceptsGifts === false) {
        entry.acceptsGifts = false
      }
      entry.commits += contributor.commits
      entry.repos.push(repo.repo)
      entry.direct ||= repo.direct
      weights.set(key, weights.get(key)! + contributionWeight(contributor) * (repo.direct ? DIRECT_MULTIPLIER : 1))
      const isListed = named.has(key) || (isListedContribution(contributor) && !adjustments.unlisted.has(key))
      if (isListed) {
        entry.listedRepos.push(repo.repo)
        listed.push(contributor.login)
      }
      else {
        others.push(contributor.login)
      }
    }

    for (const login of sponsorLogins) {
      const account = accounts.get(login.toLowerCase())
      const entry = person(login, account
        ? { id: account.id, login: account.login, type: account.type, avatarUrl: account.avatarUrl }
        : { id: null, login, type: 'User', avatarUrl: `https://github.com/${login}.png` })
      if (account) {
        entry.id = account.id
        entry.type = account.type
        if (account.acceptsGifts === false) {
          entry.acceptsGifts = false
        }
      }
      if (!entry.namedBy.includes(repo.repo)) {
        entry.namedBy.push(repo.repo)
      }
      entry.direct ||= repo.direct
    }

    projects.push({
      repo: repo.repo,
      packages: repo.packages,
      direct: repo.direct,
      status: repo.status,
      sponsorLogins,
      otherFunding: repo.funding.filter(link => githubFundingLogin(link) === null),
      contributors: listed,
      otherContributors: others,
      truncated: repo.truncated,
    })
  }

  const scores = new Map<string, number>()
  const breadths = new Map<string, number>()
  for (const [key, entry] of people) {
    const profile = entry.id === null ? undefined : profiles.get(entry.id)
    entry.hasSponsorsListing = profile?.hasSponsorsListing ?? false
    entry.sponsorsCount = profile?.sponsorsCount ?? null
    entry.listed = entry.namedBy.length > 0 || entry.listedRepos.length > 0

    const isNamed = entry.namedBy.length > 0
    const few = entry.hasSponsorsListing && entry.sponsorsCount !== null && entry.sponsorsCount < FEW_SPONSORS
    const breadth = adjustments.noBreadth.has(key) && !isNamed ? 0 : entry.listedRepos.length
    const breadthBoost = 1 + Math.min(MAX_BREADTH_BOOST, BREADTH_BOOST * Math.max(0, breadth - 1))
    breadths.set(key, breadth)
    scores.set(key, (weights.get(key)! + (isNamed ? NAMED_BONUS_WEIGHT : 0))
    * (isNamed ? NAMED_BOOST : 1)
    * (few ? FEW_SPONSORS_BOOST : 1)
    * breadthBoost)
  }

  projects.sort((a, b) =>
    compareFlag(a.direct, b.direct)
    || b.packages.length - a.packages.length
    || a.repo.localeCompare(b.repo),
  )

  const key = (entry: RankedPerson) => entry.login.toLowerCase()
  const ranked = [...people.values()].sort((a, b) =>
    compareFlag(a.listed, b.listed)
    || compareFlag(a.namedBy.length > 0 || a.hasSponsorsListing, b.namedBy.length > 0 || b.hasSponsorsListing)
    || compareFlag(a.direct, b.direct)
    || scores.get(key(b))! - scores.get(key(a))!
    || breadths.get(key(b))! - breadths.get(key(a))!
    || a.login.localeCompare(b.login),
  )

  return { projects, people: ranked }
}
