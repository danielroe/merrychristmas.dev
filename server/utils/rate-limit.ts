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
  /** GitHub repository and username searches, which GitHub limits to 30 a minute. */
  search: { limit: 20, windowSeconds: 60 },
  /** Reads of the signed-in user's own data. */
  read: { limit: 60, windowSeconds: 60 },
  /** Messages of a sender's own sent to the decision model, each a paid call. */
  decision: { limit: 10, windowSeconds: 3600 },
} as const

export type RateLimitBucket = keyof typeof RATE_LIMITS

/** Counts one request in a fixed window, and returns whether it is within the limit. */
export async function consumeRateLimit(db: Database, bucket: RateLimitBucket, userId: number, now = new Date()): Promise<{ allowed: boolean, retryAfter: number }> {
  const { limit, windowSeconds } = RATE_LIMITS[bucket]
  const windowEnd = new Date(now.getTime() - windowSeconds * 1000).toISOString()
  const expired = sql`${rateLimits.windowStart} <= ${windowEnd}::timestamptz`
  const [row] = await db.insert(rateLimits)
    .values({ key: `${bucket}:${userId}`, windowStart: now, count: 1 })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${expired} then 1 else ${rateLimits.count} + 1 end`,
        windowStart: sql`case when ${expired} then ${now.toISOString()}::timestamptz else ${rateLimits.windowStart} end`,
      },
    })
    .returning()
  const retryAfter = Math.max(1, Math.ceil((row!.windowStart.getTime() + windowSeconds * 1000 - now.getTime()) / 1000))
  return { allowed: row!.count <= limit, retryAfter }
}

/** @throws a `429` with `Retry-After` when the user is over the limit. */
export async function enforceRateLimit(db: Database, bucket: RateLimitBucket, userId: number, message = 'Too many requests. Wait a moment and try again.'): Promise<void> {
  const { allowed, retryAfter } = await consumeRateLimit(db, bucket, userId)
  if (!allowed) {
    throw createError({
      status: 429,
      message,
      headers: { 'retry-after': String(retryAfter) },
    })
  }
}
