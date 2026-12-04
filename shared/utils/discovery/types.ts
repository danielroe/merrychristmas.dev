/** The most package names `POST /api/discover` accepts in one scan. */
export const MAX_SCAN_PACKAGES = 500

export interface FundingLink {
  platform: string
  url: string
}

export interface RepoContributor {
  /** GitHub account ID. */
  id: number
  login: string
  avatarUrl: string
  /** Commits in the 52 weeks before the repository was scanned. */
  commits: number
  /** Weeks in those 52 with at least one commit. */
  activeWeeks: number
  /** Share of the repository's non-bot commits in those 52 weeks, from 0 to 1. */
  commitShare: number
  /** False when the account has turned gifts off. Set per scan, never cached. */
  acceptsGifts?: false
}

/**
 * - `ok`: contributors were read.
 * - `empty`: the repository has no commit activity to report.
 * - `not-found`: the repository does not exist or is not public.
 * - `pending`: GitHub was still computing the statistics; scanning again later may fill it in.
 * - `error`: GitHub responded with an error for this repository.
 */
export type RepoStatus = 'ok' | 'empty' | 'not-found' | 'pending' | 'error'

export interface ScannedRepo {
  /** `owner/name` as GitHub reports it. */
  repo: string
  packages: string[]
  direct: boolean
  status: RepoStatus
  funding: FundingLink[]
  contributors: RepoContributor[]
  /** GitHub listed as many contributors as it lists at most, so some may be missing. */
  truncated: boolean
}

export interface SponsorProfile {
  id: number
  hasSponsorsListing: boolean
  sponsorsCount: number | null
}

/** A GitHub account a repository's funding configuration names. */
export interface NamedAccount {
  id: number
  login: string
  type: 'User' | 'Organization'
  avatarUrl: string
  /** False when the account has turned gifts off. Set per scan, never cached. */
  acceptsGifts?: false
}

/** One line of the NDJSON stream `POST /api/discover` responds with. */
export type DiscoverEvent
  /**
   * `unresolved` packages have no GitHub repository. `lookupFailed` packages could not be looked up,
   * because their registry failed, timed out or is rate limited.
   */
  = | { type: 'resolved', repos: number, unresolved: string[], lookupFailed: string[] }
    | { type: 'repo', repo: ScannedRepo }
    /** Funding links for a repository already sent, read after every repository's contributors. */
    | { type: 'funding', repo: string, funding: FundingLink[] }
    | { type: 'accounts', accounts: NamedAccount[] }
    | { type: 'sponsors', profiles: SponsorProfile[] }
    /** `replaced` when a newer scan from the same account took over. */
    | { type: 'stopped', reason: 'rate-limit' | 'time-limit' | 'replaced' | 'error', resetAt: string | null }
    /** The final ranking, which replaces any the client worked out from the events before it. */
    | { type: 'ranked', ranking: DiscoveryRanking }
    | { type: 'done' }

export interface RankedProject {
  repo: string
  packages: string[]
  direct: boolean
  status: RepoStatus
  /** The GitHub accounts the repository's `GITHUB` funding links point at. */
  sponsorLogins: string[]
  /** Funding links to other platforms, shown as plain links. */
  otherFunding: FundingLink[]
  /** Logins of the listed contributors, most commits first. */
  contributors: string[]
  /** Logins of the other active contributors, shown collapsed. */
  otherContributors: string[]
  truncated: boolean
}

export interface RankedPerson {
  id: number | null
  login: string
  type: 'User' | 'Organization'
  avatarUrl: string
  commits: number
  /** Scanned repositories the person has commits in. */
  repos: string[]
  /** The repositories in `repos` the person is listed for. */
  listedRepos: string[]
  /** Whether the person appears in the default list. */
  listed: boolean
  /** Scanned repositories whose funding configuration names the account. */
  namedBy: string[]
  direct: boolean
  hasSponsorsListing: boolean
  sponsorsCount: number | null
  /** False when the account has turned gifts off. */
  acceptsGifts?: false
}

export interface DiscoveryRanking {
  projects: RankedProject[]
  people: RankedPerson[]
}
