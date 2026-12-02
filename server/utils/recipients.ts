import { and, eq, inArray } from 'drizzle-orm'
import type { DeclinedGift } from '../../shared/utils/account/types'
import { declinedSources, giftOptOuts, gifts } from '../database/schema'
import type { Database } from './database'
import { createDeclinedHash, createDeclinedSenderHash } from './gift-id'

/**
 * Removes a public gift addressed to the signed-in account, matched on its GitHub account ID, and
 * keeps a keyed hash of its source so the same sender cannot place it again. Nothing about the
 * sender is returned. A pending gift is not addressable here, so it reads as not found. The gift
 * is removed by its source, so a mode switch racing the removal cannot leave it behind under
 * its new ID.
 */
export async function removeReceivedGift(db: Database, secret: string, recipientId: number, id: string, now = new Date()): Promise<boolean> {
  const [row] = await db.select().from(gifts).where(and(eq(gifts.id, id), eq(gifts.recipientId, recipientId))).limit(1)
  if (!row || row.publishAt > now) {
    return false
  }
  await db.insert(declinedSources).values({
    hash: await createDeclinedHash(secret, row.sourceHash),
    kind: row.kind,
    senderHash: await createDeclinedSenderHash(secret, row.senderId),
    recipientLogin: row.kind === 'ornament' ? row.recipientLogin : null,
  }).onConflictDoNothing()
  const removed = await db.delete(gifts).where(and(eq(gifts.sourceHash, row.sourceHash), eq(gifts.recipientId, recipientId))).returning({ id: gifts.id })
  return removed.length > 0
}

/**
 * Turns "No gifts for me" on or off. Turning it on refuses new gifts first, then removes every gift
 * addressed to the account, pending ones included. Removed gifts may be placed again once it is off.
 */
export async function setGiftOptOut(db: Database, accountId: number, optedOut: boolean): Promise<void> {
  if (optedOut) {
    await db.insert(giftOptOuts).values({ accountId }).onConflictDoNothing()
    await db.delete(gifts).where(eq(gifts.recipientId, accountId))
  }
  else {
    await db.delete(giftOptOuts).where(eq(giftOptOuts.accountId, accountId))
  }
}

export async function isOptedOut(db: Database, accountId: number): Promise<boolean> {
  const [row] = await db.select().from(giftOptOuts).where(eq(giftOptOuts.accountId, accountId)).limit(1)
  return !!row
}

/** Of these accounts, the ones that refuse every gift. */
export async function optedOutAmong(db: Database, accountIds: number[]): Promise<Set<number>> {
  if (accountIds.length === 0) {
    return new Set()
  }
  const rows = await db.select().from(giftOptOuts).where(inArray(giftOptOuts.accountId, [...new Set(accountIds)]))
  return new Set(rows.map(row => row.accountId))
}

/** Every account that has turned gifts off. */
export async function readOptedOutAccounts(db: Database): Promise<Set<number>> {
  const rows = await db.select({ accountId: giftOptOuts.accountId }).from(giftOptOuts)
  return new Set(rows.map(row => row.accountId))
}

/** Of these source hashes, the ones whose gift a recipient removed. */
export async function declinedAmong(db: Database, secret: string, sourceHashes: string[]): Promise<Set<string>> {
  if (sourceHashes.length === 0) {
    return new Set()
  }
  const byDeclined = new Map(await Promise.all(sourceHashes.map(async hash => [await createDeclinedHash(secret, hash), hash] as const)))
  const rows = await db.select({ hash: declinedSources.hash }).from(declinedSources).where(inArray(declinedSources.hash, [...byDeclined.keys()]))
  return new Set(rows.map(row => byDeclined.get(row.hash)!))
}

/** The ornaments the sender hung that their recipients removed. */
export async function listDeclinedOrnaments(db: Database, secret: string, senderId: number): Promise<DeclinedGift[]> {
  const rows = await db.select({ recipientLogin: declinedSources.recipientLogin }).from(declinedSources)
    .where(and(eq(declinedSources.senderHash, await createDeclinedSenderHash(secret, senderId)), eq(declinedSources.kind, 'ornament')))
  return rows.flatMap(row => row.recipientLogin ? [{ kind: 'ornament' as const, to: { login: row.recipientLogin } }] : [])
}

/**
 * Removes gifts just inserted whose recipient has since turned gifts off or removed the same
 * source, so a placement that races either one leaves no gift behind. Returns the removed source
 * hashes with the reason.
 */
export async function withdrawRefused(db: Database, secret: string, inserted: { sourceHash: string, recipientId: number }[]): Promise<Map<string, 'declined' | 'opted-out'>> {
  const refused = new Map<string, 'declined' | 'opted-out'>()
  if (inserted.length === 0) {
    return refused
  }
  const optedOut = await optedOutAmong(db, inserted.map(g => g.recipientId))
  const declined = await declinedAmong(db, secret, inserted.map(g => g.sourceHash))
  for (const gift of inserted) {
    if (declined.has(gift.sourceHash)) refused.set(gift.sourceHash, 'declined')
    else if (optedOut.has(gift.recipientId)) refused.set(gift.sourceHash, 'opted-out')
  }
  if (refused.size > 0) {
    await db.delete(gifts).where(inArray(gifts.sourceHash, [...refused.keys()]))
  }
  return refused
}
