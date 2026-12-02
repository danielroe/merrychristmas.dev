import { sql } from 'drizzle-orm'
import { useRuntimeConfig } from 'nuxt/server'
import type { SponsorshipTotals, TotalsBucket } from '../../shared/utils/account/types'
import { sponsorshipTotals } from '../database/schema'
import type { Database } from './database'
import { createTotalsHash, presentSourceKey } from './gift-id'
import type { ViewerSponsorship } from './sponsorships'
import { NEW_THIS_CHRISTMAS } from './sponsorships'

export class TotalsError extends Error {
  constructor() {
    super('A sponsorship could not be added to the totals.')
    this.name = 'TotalsError'
  }
}

/**
 * Adds each sponsorship's price to the running totals, once. The counted hashes and the totals
 * change in one statement, so a sponsorship placed twice at once, or removed and placed again, is
 * counted once, and placing many costs one round trip. Rows are written in key order, so two
 * placements that share hashes or buckets cannot deadlock. A failure names nothing about the
 * sponsorships.
 */
export async function addToTotals(db: Database, secret: string, sponsorships: Pick<ViewerSponsorship, 'nodeId' | 'createdAt' | 'isOneTimePayment' | 'priceInCents'>[]): Promise<void> {
  const unique = [...new Map(sponsorships.map(s => [s.nodeId, s])).values()]
  if (unique.length === 0) {
    return
  }
  const rows = (await Promise.all(unique.map(async (sponsorship) => {
    const hash = await createTotalsHash(secret, presentSourceKey(sponsorship.nodeId))
    const plan = sponsorship.isOneTimePayment ? 'one-time' : 'monthly'
    const buckets = [`all:${plan}`, ...(sponsorship.createdAt >= NEW_THIS_CHRISTMAS ? [`christmas:${plan}`] : [])]
    const price = sponsorship.priceInCents
    const cents = typeof price === 'number' ? price : 0
    const unpriced = typeof price === 'number' ? 0 : 1
    return buckets.map(bucket => sql`(${hash}, ${bucket}, ${cents}::bigint, ${unpriced}::bigint)`)
  }))).flat()
  try {
    await db.execute(sql`
      with incoming (hash, bucket, cents, unpriced) as (values ${sql.join(rows, sql`, `)}),
      counted as (
        insert into counted_sponsorships (hash) select distinct hash from incoming order by hash on conflict do nothing returning hash
      )
      insert into sponsorship_totals (bucket, count, cents, unpriced)
      select bucket, count(*), sum(cents), sum(unpriced) from incoming
      where hash in (select hash from counted)
      group by bucket
      order by bucket
      on conflict (bucket) do update set
        count = sponsorship_totals.count + excluded.count,
        cents = sponsorship_totals.cents + excluded.cents,
        unpriced = sponsorship_totals.unpriced + excluded.unpriced
    `)
  }
  catch {
    throw new TotalsError()
  }
}

function bucket(rows: Map<string, TotalsBucket>, key: string): TotalsBucket {
  return rows.get(key) ?? { count: 0, cents: 0, unpriced: 0 }
}

/** The running totals, new this Christmas and in all, each split into monthly and one-time. */
export async function readTotals(db: Database): Promise<SponsorshipTotals> {
  const rows = new Map((await db.select().from(sponsorshipTotals)).map(row => [row.bucket, { count: row.count, cents: row.cents, unpriced: row.unpriced }]))
  return {
    christmas: { monthly: bucket(rows, 'christmas:monthly'), oneTime: bucket(rows, 'christmas:one-time') },
    all: { monthly: bucket(rows, 'all:monthly'), oneTime: bucket(rows, 'all:one-time') },
  }
}

/** The GitHub account IDs allowed to read the totals, from `NUXT_TOTALS_ACCOUNT_IDS`. */
export function parseTotalsAllowlist(value: unknown): Set<number> {
  const ids = typeof value === 'string' ? value.split(/[\s,]+/) : typeof value === 'number' ? [String(value)] : []
  return new Set(ids.filter(id => /^[1-9]\d{0,15}$/.test(id)).map(Number).filter(Number.isSafeInteger))
}

export function canReadTotals(accountId: number): boolean {
  return parseTotalsAllowlist(useRuntimeConfig().totalsAccountIds).has(accountId)
}
