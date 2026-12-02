import { sql } from 'drizzle-orm'
import { discoverGate } from '../../database/schema'
import type { Database } from '../database'

/** How long a slot counts after its scan starts: the longest the scan's function can run. */
export const SCAN_SLOT_MS = 300_000
export const DEFAULT_MAX_SCANS = 20
/** Seconds a visitor is asked to wait when every slot is taken. */
export const BUSY_RETRY_AFTER = 30

/** The most scans the site runs at once, from `DISCOVER_MAX_SCANS`. */
export function maxScans(value = process.env.DISCOVER_MAX_SCANS): number {
  const parsed = Number(value)
  return value && Number.isSafeInteger(parsed) && parsed > 0 ? parsed : DEFAULT_MAX_SCANS
}

/** The running scans of every other account, as a SQL expression over `discover_gate.scans`. */
function othersRunning(accountId: number, now: number) {
  return sql`(select count(*) from jsonb_each(${discoverGate.scans}) where key <> ${String(accountId)} and (value->>'expiresAt')::bigint > ${now})`
}

/**
 * Takes the account's slot for `scanId`, replacing any scan the account already runs, unless
 * `cap` other accounts already run one. Expired slots are dropped in the same update, so a scan
 * that died without releasing its slot stops counting at its deadline.
 */
export async function claimScanSlot(db: Database, accountId: number, scanId: string, { now = Date.now(), cap = maxScans() } = {}): Promise<boolean> {
  const account = String(accountId)
  const entry = JSON.stringify({ scan: scanId, expiresAt: now + SCAN_SLOT_MS })
  const rows = await db.update(discoverGate)
    .set({
      scans: sql`(select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from jsonb_each(${discoverGate.scans}) where key <> ${account} and (value->>'expiresAt')::bigint > ${now}) || jsonb_build_object(${account}::text, ${entry}::jsonb)`,
    })
    .where(sql`${discoverGate.id} = 1 and ${othersRunning(accountId, now)} < ${cap}`)
    .returning({ id: discoverGate.id })
  return rows.length > 0
}

/** Whether `cap` other accounts already run a scan, read without taking anything. */
export async function scansAreFull(db: Database, accountId: number, { now = Date.now(), cap = maxScans() } = {}): Promise<boolean> {
  const [row] = await db.select({ running: othersRunning(accountId, now).mapWith(Number) }).from(discoverGate).where(sql`${discoverGate.id} = 1`)
  return !row || row.running >= cap
}

/** Whether `scanId` still holds the account's slot. */
export async function holdsScanSlot(db: Database, accountId: number, scanId: string, now = Date.now()): Promise<boolean> {
  const account = String(accountId)
  const [row] = await db.select({
    holds: sql<boolean>`coalesce(${discoverGate.scans}->${account}->>'scan' = ${scanId} and (${discoverGate.scans}->${account}->>'expiresAt')::bigint > ${now}, false)`,
  }).from(discoverGate).where(sql`${discoverGate.id} = 1`)
  return row?.holds === true
}

/** Gives up the account's slot, if `scanId` still holds it. */
export async function releaseScanSlot(db: Database, accountId: number, scanId: string): Promise<void> {
  const account = String(accountId)
  await db.update(discoverGate)
    .set({ scans: sql`${discoverGate.scans} - ${account}::text` })
    .where(sql`${discoverGate.id} = 1 and ${discoverGate.scans}->${account}->>'scan' = ${scanId}`)
}
