import { githubFundingLogin } from '../../../shared/utils/discovery/rank'
import type { DiscoverEvent, FundingLink } from '../../../shared/utils/discovery/types'
import type { GitHubClient } from '../github'
import { fetchViewerSponsorships } from '../sponsorships'

/** The accounts a scan leaves out: the scanning account itself, and the ones it sponsors. */
export interface HiddenAccounts {
  ids: ReadonlySet<number>
  /**
   * The same accounts by their lowercased login, as GitHub reported it with the sponsorships, for
   * funding links that name an account before its ID is known.
   */
  logins: ReadonlySet<string>
}

/** The union of the sets of accounts a scan leaves out, ignoring the ones it could not read. */
export function mergeHidden(...sets: (HiddenAccounts | null)[]): HiddenAccounts | null {
  const known = sets.filter((set): set is HiddenAccounts => set !== null)
  if (known.length === 0) {
    return null
  }
  return {
    ids: new Set(known.flatMap(set => [...set.ids])),
    logins: new Set(known.flatMap(set => [...set.logins])),
  }
}

/** How long a scan waits for the sponsorships before showing everyone. */
export const SPONSORED_WAIT_MS = 5000

/**
 * The viewer's active sponsorships, public and private, of users and organisations. Resolves to
 * null when they cannot be read in `waitMs`, so a scan never fails or waits on them.
 */
export async function readSponsoredAccounts(github: GitHubClient, waitMs = SPONSORED_WAIT_MS): Promise<HiddenAccounts | null> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      controller.abort()
      resolve(null)
    }, waitMs)
  })
  const client: GitHubClient = {
    get limits() {
      return github.limits
    },
    rest: github.rest,
    search: github.search,
    graphql: (query, variables, options = {}) => github.graphql(query, variables, { ...options, signal: controller.signal }),
  }
  const lookup = fetchViewerSponsorships(client)
    .then(({ sponsorships }) => ({
      ids: new Set(sponsorships.map(s => s.to.id)),
      logins: new Set(sponsorships.map(s => s.to.login.toLowerCase())),
    }))
    .catch(() => null)
  try {
    return await Promise.race([lookup, timeout])
  }
  finally {
    clearTimeout(timer)
  }
}

function keepLink(link: FundingLink, hidden: HiddenAccounts): boolean {
  const login = githubFundingLogin(link)
  return login === null || !hidden.logins.has(login.toLowerCase())
}

/** The event with every account in `hidden` left out, or null when nothing of it is left to send. */
export function withoutHiddenAccounts(event: DiscoverEvent, hidden: HiddenAccounts): DiscoverEvent | null {
  switch (event.type) {
    case 'repo':
      return {
        type: 'repo',
        repo: {
          ...event.repo,
          funding: event.repo.funding.filter(link => keepLink(link, hidden)),
          contributors: event.repo.contributors.filter(c => !hidden.ids.has(c.id)),
        },
      }
    case 'funding':
      return { type: 'funding', repo: event.repo, funding: event.funding.filter(link => keepLink(link, hidden)) }
    case 'accounts': {
      const accounts = event.accounts.filter(a => !hidden.ids.has(a.id))
      return accounts.length > 0 ? { type: 'accounts', accounts } : null
    }
    case 'sponsors': {
      const profiles = event.profiles.filter(p => !hidden.ids.has(p.id))
      return profiles.length > 0 ? { type: 'sponsors', profiles } : null
    }
    case 'ranked':
      return {
        type: 'ranked',
        ranking: {
          projects: event.ranking.projects,
          people: event.ranking.people.filter(p => p.id === null || !hidden.ids.has(p.id)),
        },
      }
    default:
      return event
  }
}
