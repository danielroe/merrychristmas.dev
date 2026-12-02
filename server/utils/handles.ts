import { and, gt, inArray, sql } from 'drizzle-orm'
import { isBlueskyHandle, isXHandle, handlesFromProfile } from '../../shared/utils/social'
import type { SocialProfile } from '../../shared/utils/social'
import { recipientHandles } from '../database/schema'
import type { Database } from './database'
import type { GitHubClient } from './github'
import { byKey } from './order'
import { lookupState } from './discovery/graphql'

const DAY = 24 * 60 * 60 * 1000
/** Handles older than this are looked up again when another gift is placed for the account. */
export const HANDLE_REFRESH_AFTER = 7 * DAY
/** Handles older than this are not used in drafts, in case the account has passed to someone else. */
export const HANDLE_MAX_AGE = 30 * DAY
const LOOKUP_BATCH_SIZE = 50
const LOOKUP_TIMEOUT_MS = 5000

export interface Recipient {
  id: number
  login: string
}

export interface Handles {
  bluesky?: string
  x?: string
  hasSponsorsListing?: boolean
}

type Owner = (SocialProfile & { __typename?: string, databaseId?: number, hasSponsorsListing?: unknown }) | null

/**
 * Looks up the Bluesky and X handles on the public GitHub profiles of these recipients, with the
 * signed-in user's token, and stores them. Accounts looked up in the last week are skipped. A
 * failure stores nothing and is not thrown, so it never holds up placing a gift.
 */
export async function refreshRecipientHandles(db: Database, github: GitHubClient, recipients: Recipient[], now = new Date()): Promise<void> {
  await lookUpHandles(db, github, recipients, now).catch(() => undefined)
}

async function lookUpHandles(db: Database, github: GitHubClient, recipients: Recipient[], now: Date): Promise<void> {
  const unique = [...new Map(recipients.map(r => [r.id, r])).values()]
  if (unique.length === 0) {
    return
  }
  const fresh = new Set((await db.select({ id: recipientHandles.accountId }).from(recipientHandles)
    .where(and(inArray(recipientHandles.accountId, unique.map(r => r.id)), gt(recipientHandles.fetchedAt, new Date(now.getTime() - HANDLE_REFRESH_AFTER)))))
    .map(row => row.id))
  const stale = unique.filter(r => !fresh.has(r.id))
  for (let i = 0; i < stale.length; i += LOOKUP_BATCH_SIZE) {
    const batch = stale.slice(i, i + LOOKUP_BATCH_SIZE)
    const variables = Object.fromEntries(batch.map((r, j) => [`l${j}`, r.login]))
    const fields = batch.map((_, j) => `a${j}: repositoryOwner(login: $l${j}) { __typename ... on User { databaseId hasSponsorsListing twitterUsername socialAccounts(first: 20) { nodes { provider url } } } ... on Organization { databaseId hasSponsorsListing twitterUsername } }`)
    const query = `query(${batch.map((_, j) => `$l${j}: String!`).join(', ')}) { ${fields.join(' ')} }`
    const { data, errors } = await github.graphql<Record<string, Owner>>(query, variables, { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) })
    const found = batch.flatMap((recipient, j) => {
      const owner = data?.[`a${j}`]
      if (lookupState(errors, [`a${j}`], owner) !== 'ok' || owner?.databaseId !== recipient.id) {
        return []
      }
      const { bluesky, x } = handlesFromProfile(owner)
      const sponsorsListing = typeof owner.hasSponsorsListing === 'boolean' ? owner.hasSponsorsListing : null
      return [{ accountId: recipient.id, bluesky, x, sponsorsListing, fetchedAt: now }]
    })
    if (found.length > 0) {
      await db.insert(recipientHandles).values(byKey(found, row => row.accountId)).onConflictDoUpdate({
        target: recipientHandles.accountId,
        set: { bluesky: sql`excluded.bluesky`, x: sql`excluded.x`, sponsorsListing: sql`excluded.sponsors_listing`, fetchedAt: sql`excluded.fetched_at` },
      })
    }
  }
}

/** The stored handles of these accounts that are recent enough to mention, validated again. */
export async function handlesFor(db: Database, accountIds: number[], now = new Date()): Promise<Map<number, Handles>> {
  if (accountIds.length === 0) {
    return new Map()
  }
  const rows = await db.select().from(recipientHandles)
    .where(and(inArray(recipientHandles.accountId, accountIds), handlesFresh(now)))
  return new Map(rows.map(row => [row.accountId, handlesOf(row)]))
}

/** Whether a stored row of handles is recent enough to mention. */
export function handlesFresh(now: Date) {
  return gt(recipientHandles.fetchedAt, new Date(now.getTime() - HANDLE_MAX_AGE))
}

/** The handles in a stored row, validated again. */
export function handlesOf(row: typeof recipientHandles.$inferSelect): Handles {
  return {
    ...(isBlueskyHandle(row.bluesky) ? { bluesky: row.bluesky } : {}),
    ...(isXHandle(row.x) ? { x: row.x } : {}),
    ...(typeof row.sponsorsListing === 'boolean' ? { hasSponsorsListing: row.sponsorsListing } : {}),
  }
}
