import { classify } from '@unveil/identity'
import { fromGitHub } from '@unveil/identity/providers/github'
import type { GitHubEvent, GitHubUser } from '@unveil/identity/providers/github'
import { and, gt, inArray } from 'drizzle-orm'
import type { RankingAdjustments } from '../../../shared/utils/discovery/rank'
import { accountIdentities } from '../../database/schema'
import { forEachConcurrent } from '../concurrency'
import type { Database } from '../database'
import { GitHubRateLimitError } from '../github'
import type { GitHubClient } from '../github'

export const IDENTITY_CACHE_TTL = 7 * 24 * 60 * 60 * 1000
const IDENTITY_CONCURRENCY = 4

export type IdentityLabel = typeof accountIdentities.$inferSelect['label']

async function classifyAccount(github: GitHubClient, login: string): Promise<IdentityLabel | null> {
  const [userResponse, eventsResponse] = await Promise.all([
    github.rest(['users', login]),
    github.rest(['users', login, 'events'], { query: { per_page: 100 } }),
  ])
  if (!userResponse.ok || !eventsResponse.ok) {
    return null
  }
  const user = await userResponse.json() as GitHubUser
  const events = await eventsResponse.json() as GitHubEvent[]
  if (!Array.isArray(events)) {
    return null
  }
  return classify(fromGitHub({ user, events })).classification
}

export interface IdentityCheckOptions {
  now: Date
  /** Checked before each account; once false, the rest are skipped. */
  canContinue: () => boolean
  /** The most accounts read from GitHub, in the order given; any beyond it are left unread. Defaults to every one of them. */
  limit?: number
}

/**
 * Checks accounts for automation, in the order given, with a shared cache. Accounts that cannot
 * be checked, because a call fails, the rate limit is low or the given limit is reached, are left
 * out of the result.
 */
async function classifyLogins(db: Database, github: GitHubClient, logins: string[], { now, canContinue, limit }: IdentityCheckOptions): Promise<{ automation: Set<string>, mixed: Set<string> }> {
  const automation = new Set<string>()
  const mixed = new Set<string>()
  const keys = [...new Set(logins.map(login => login.toLowerCase()))]
  if (keys.length === 0) {
    return { automation, mixed }
  }

  function apply(login: string, label: IdentityLabel) {
    if (label === 'automation') {
      automation.add(login)
    }
    else if (label === 'mixed') {
      mixed.add(login)
    }
  }

  const cached = await db.select().from(accountIdentities)
    .where(and(inArray(accountIdentities.login, keys), gt(accountIdentities.fetchedAt, new Date(now.getTime() - IDENTITY_CACHE_TTL))))
  const known = new Set<string>()
  for (const row of cached) {
    known.add(row.login)
    apply(row.login, row.label)
  }

  const unknown = keys.filter(login => !known.has(login))
  let rateLimited = false
  await forEachConcurrent(limit === undefined ? unknown : unknown.slice(0, limit), IDENTITY_CONCURRENCY, async (login) => {
    if (rateLimited || !canContinue()) {
      return
    }
    try {
      const label = await classifyAccount(github, login)
      if (!label) {
        return
      }
      apply(login, label)
      await db.insert(accountIdentities).values({ login, label, fetchedAt: now })
        .onConflictDoUpdate({ target: accountIdentities.login, set: { label, fetchedAt: now } })
    }
    catch (error) {
      if (error instanceof GitHubRateLimitError) {
        rateLimited = true
      }
    }
  })
  return { automation, mixed }
}

/** The logins among these whose activity reads as automation, in lowercase. */
export async function automationAmong(db: Database, github: GitHubClient, logins: string[], options: IdentityCheckOptions): Promise<ReadonlySet<string>> {
  return (await classifyLogins(db, github, logins, options)).automation
}

/** The ranking adjustments for a scan: automation is unlisted, and an account of both kinds loses its breadth. */
export async function checkIdentities(db: Database, github: GitHubClient, logins: string[], options: IdentityCheckOptions): Promise<RankingAdjustments> {
  const { automation, mixed } = await classifyLogins(db, github, logins, options)
  return { unlisted: automation, noBreadth: mixed }
}
