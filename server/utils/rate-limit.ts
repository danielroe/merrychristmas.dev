import { sql } from 'drizzle-orm'
import { createError } from 'nuxt/server'
import { rateLimits } from '../database/schema'
import type { Database } from './database'

export const RATE_LIMITS = {
  /** Placing, changing and removing gifts. */
  mutation: { limit: 30, windowSeconds: 60 },
  /** Dependency scans, each up to several hundred GitHub calls. */
  discover: { limit: 10, windowSeconds: 600 },
  /** Reads that call GitHub with the user's token. */
  github: { limit: 60, windowSeconds: 60 },
  /** GitHub repository searches, which GitHub limits to 30 a minute. */
  search: { limit: 20, windowSeconds: 60 },
  /**
   * GitHub username searches, counted against the same 30 a minute at GitHub as a repository
   * search, and dearer each time: one search call, one GraphQL call, and two calls for each of the
   * first four accounts whose activity is not cached yet. Together the two buckets stay at
   * GitHub's ceiling.
   */
  peopleSearch: { limit: 10, windowSeconds: 60 },
  /** Reads of the signed-in user's own data. */
  read: { limit: 60, windowSeconds: 60 },
  /** Messages of a sender's own sent to the decision model, each a paid call. */
  decision: { limit: 10, windowSeconds: 3600 },
} as const

export type RateLimitBucket = keyof typeof RATE_LIMITS

/** Counts `cost` requests in a fixed window, and returns whether it is within the limit. */
async function countInWindow(db: Database, bucket: RateLimitBucket, userId: number, cost: number, now: Date): Promise<{ allowed: boolean, retryAfter: number }> {
  const { limit, windowSeconds } = RATE_LIMITS[bucket]
  const windowEnd = new Date(now.getTime() - windowSeconds * 1000).toISOString()
  const expired = sql`${rateLimits.windowStart} <= ${windowEnd}::timestamptz`
  const [row] = await db.insert(rateLimits)
    .values({ key: `${bucket}:${userId}`, windowStart: now, count: cost })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${expired} then ${cost} else ${rateLimits.count} + ${cost} end`,
        windowStart: sql`case when ${expired} then ${now.toISOString()}::timestamptz else ${rateLimits.windowStart} end`,
      },
    })
    .returning()
  const retryAfter = Math.max(1, Math.ceil((row!.windowStart.getTime() + windowSeconds * 1000 - now.getTime()) / 1000))
  return { allowed: row!.count <= limit, retryAfter }
}

/** The `429` message a bucket gives unless it says otherwise. */
export const TOO_MANY_REQUESTS = 'Too many requests. Wait a moment and try again.'

/** Counts one request in a fixed window, and returns whether it is within the limit. */
export async function consumeRateLimit(db: Database, bucket: RateLimitBucket, userId: number, now = new Date()): Promise<{ allowed: boolean, retryAfter: number }> {
  return await countInWindow(db, bucket, userId, 1, now)
}

/** @throws a `429` with `Retry-After` when the user is over the limit, `cost` requests counting as that many. */
export async function enforceRateLimit(db: Database, bucket: RateLimitBucket, userId: number, message = TOO_MANY_REQUESTS, cost = 1): Promise<void> {
  const { allowed, retryAfter } = await countInWindow(db, bucket, userId, cost, new Date())
  if (!allowed) {
    throw createError({
      status: 429,
      message,
      headers: { 'retry-after': String(retryAfter) },
    })
  }
}
