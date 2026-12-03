import type { RepoContributor, RepoStatus } from '../../../shared/utils/discovery/types'
import type { GitHubClient } from '../github'
import type { GitHubRepoRef } from './repository'

export const ACTIVE_WEEKS = 52
/** Waits between retries while GitHub computes statistics and responds with `202`. */
export const STATS_RETRY_DELAYS = [1000, 2000, 4000, 8000]
/** `stats/contributors` lists at most this many contributors for some repositories. */
export const STATS_CONTRIBUTOR_CAP = 100

const KNOWN_BOTS = new Set([
  'allcontributors',
  'autofix-ci',
  'codecov-io',
  'deepsource-autofix',
  'dependabot-preview',
  'ghost',
  'github-actions',
  'greenkeeperio-bot',
  'imgbot',
  'mergify',
  'pre-commit-ci',
  'renovate-bot',
  'semantic-release-bot',
  'snyk-bot',
  'web-flow',
  'whitesource-bolt-for-github',
])

interface StatsAuthor {
  id: number
  node_id: string
  login: string
  avatar_url: string
  type: string
}

export interface StatsEntry {
  total: number
  weeks: { w: number, a: number, d: number, c: number }[]
  author: StatsAuthor | null
}

/** A contributor as cached, with the node ID the Sponsors lookup needs. */
export interface CachedContributor extends RepoContributor {
  nodeId: string
}

export interface ContributorsResult {
  status: RepoStatus
  contributors: CachedContributor[]
  truncated: boolean
}

/** Whether a login belongs to a bot, whatever the account behind it. */
export function isBotLogin(login: string): boolean {
  return /\[bot\]$/i.test(login) || KNOWN_BOTS.has(login.toLowerCase())
}

export function isBot(author: StatsAuthor): boolean {
  return author.type === 'Bot' || isBotLogin(author.login)
}

/**
 * Contributors with commits in the last 52 weeks, without bots, most commits first, with the
 * weeks they were active in and their share of the repository's non-bot commits.
 */
export function activeContributors(entries: StatsEntry[], now: Date): CachedContributor[] {
  const since = now.getTime() / 1000 - ACTIVE_WEEKS * 7 * 24 * 60 * 60
  const active: Omit<CachedContributor, 'commitShare'>[] = []
  let total = 0
  for (const entry of entries) {
    if (entry.author && isBot(entry.author)) {
      continue
    }
    const recent = entry.weeks.filter(week => week.w >= since && week.c > 0)
    const commits = recent.reduce((sum, week) => sum + week.c, 0)
    total += commits
    if (entry.author && commits > 0) {
      active.push({
        id: entry.author.id,
        nodeId: entry.author.node_id,
        login: entry.author.login,
        avatarUrl: entry.author.avatar_url,
        commits,
        activeWeeks: recent.length,
      })
    }
  }
  return active
    .map(contributor => ({ ...contributor, commitShare: contributor.commits / total }))
    .sort((a, b) => b.commits - a.commits || a.login.localeCompare(b.login))
}

export interface FetchContributorsOptions {
  now: Date
  sleep: (ms: number) => Promise<void>
  /** Checked before each retry; once false, the repository is left pending. */
  canRetry?: () => boolean
}

/**
 * Reads `stats/contributors`, retrying with bounded backoff while GitHub responds with `202`.
 * Only a `404` is reported as missing: any other failure is an `error`, which is never cached.
 */
export async function fetchContributors(github: GitHubClient, repo: GitHubRepoRef, { now, sleep, canRetry = () => true }: FetchContributorsOptions): Promise<ContributorsResult> {
  for (let attempt = 0; ; attempt++) {
    const response = await github.rest(['repos', repo.owner, repo.name, 'stats', 'contributors'])
    if (response.status === 202) {
      const delay = STATS_RETRY_DELAYS[attempt]
      if (delay === undefined || !canRetry()) {
        return { status: 'pending', contributors: [], truncated: false }
      }
      await sleep(delay)
      if (!canRetry()) {
        return { status: 'pending', contributors: [], truncated: false }
      }
      continue
    }
    if (response.status === 204) {
      return { status: 'empty', contributors: [], truncated: false }
    }
    if (response.status === 404) {
      return { status: 'not-found', contributors: [], truncated: false }
    }
    if (!response.ok) {
      return { status: 'error', contributors: [], truncated: false }
    }
    const entries = await response.json() as StatsEntry[]
    if (!Array.isArray(entries)) {
      return { status: 'error', contributors: [], truncated: false }
    }
    const contributors = activeContributors(entries, now)
    return {
      status: contributors.length > 0 ? 'ok' : 'empty',
      contributors,
      truncated: entries.length >= STATS_CONTRIBUTOR_CAP,
    }
  }
}
