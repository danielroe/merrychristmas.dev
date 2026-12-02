import { inArray } from 'drizzle-orm'
import { createError } from 'nuxt/server'
import type { AccountSponsorship, PlacePresentsResult } from '../../shared/utils/account/types'
import { gifts } from '../database/schema'
import type { Database } from './database'
import { createGiftId, createSourceHash, presentSourceKey } from './gift-id'
import type { GitHubClient } from './github'
import { byKey } from './order'
import { anonymousNonce, defaultPublishContext, publishAt } from './publish'
import type { PublishContext } from './publish'
import { fetchViewerSponsorships, NEW_THIS_CHRISTMAS } from './sponsorships'
import type { Account, ViewerSponsorship } from './sponsorships'
import { refreshRecipientHandles } from './handles'
import { declinedAmong, optedOutAmong, withdrawRefused } from './recipients'
import { addToTotals } from './totals'

export interface SessionAccount {
  id: number
}

interface IdentifiedSponsorship extends ViewerSponsorship {
  sourceHash: string
  /** The sponsorship's reference in the account API: the ID its present has when open. */
  ref: string
}

async function identifiedSponsorships(github: GitHubClient, secret: string, account: SessionAccount, { withPrice = false } = {}): Promise<{ viewer: Account, sponsorships: IdentifiedSponsorship[] }> {
  const { viewer, sponsorships } = await fetchViewerSponsorships(github, { withPrice })
  if (viewer.id !== account.id) {
    throw createError({ status: 401, message: 'Your session no longer matches your GitHub account. Sign in again.' })
  }
  return {
    viewer,
    sponsorships: await Promise.all(sponsorships.map(async (s) => {
      const sourceHash = await createSourceHash(secret, 'present', presentSourceKey(s.nodeId))
      return { ...s, sourceHash, ref: await createGiftId(secret, 'present', sourceHash, null) }
    })),
  }
}

/** The signed-in user's active sponsorships, each with the current ID of its present once it is placed and public. */
export async function listAccountSponsorships(db: Database, github: GitHubClient, secret: string, account: SessionAccount, now = new Date()): Promise<AccountSponsorship[]> {
  const { sponsorships } = await identifiedSponsorships(github, secret, account)
  const hashes = sponsorships.map(s => s.sourceHash)
  const placed = new Map(hashes.length > 0
    ? (await db.select({ id: gifts.id, sourceHash: gifts.sourceHash, anonymous: gifts.anonymous, publishAt: gifts.publishAt }).from(gifts).where(inArray(gifts.sourceHash, hashes))).map(row => [row.sourceHash, row])
    : [])
  const declined = await declinedAmong(db, secret, hashes)
  return sponsorships.map((s) => {
    const gift = placed.get(s.sourceHash)
    const pending = !!gift && gift.publishAt > now
    return {
      id: s.ref,
      to: { login: s.to.login, type: s.to.type, avatarUrl: s.to.avatarUrl },
      recipientId: s.to.id,
      since: s.createdAt.getUTCFullYear(),
      isNew: s.createdAt >= NEW_THIS_CHRISTMAS,
      isOneTimePayment: s.isOneTimePayment,
      isPrivate: s.isPrivate,
      placed: !!gift,
      giftId: pending ? null : gift?.id ?? null,
      anonymous: gift?.anonymous ?? false,
      pending,
      declined: declined.has(s.sourceHash) && !gift,
    }
  })
}

export interface PlacePresentRequest {
  /** The sponsorship's reference, as `listAccountSponsorships` gives it. */
  id: string
  anonymous: boolean
}

/**
 * Places presents for sponsorships GitHub confirms belong to the signed-in user. A private
 * sponsorship is always placed anonymously, whatever was requested, and an anonymous present
 * becomes public after a random delay. Each placed sponsorship's price is added to the totals
 * once, and kept nowhere else.
 */
export async function placePresents(
  db: Database,
  github: GitHubClient,
  secret: string,
  account: SessionAccount,
  requests: PlacePresentRequest[],
  context: PublishContext = defaultPublishContext,
): Promise<PlacePresentsResult> {
  const { viewer, sponsorships } = await identifiedSponsorships(github, secret, account, { withPrice: true })
  const byRef = new Map(sponsorships.map(s => [s.ref, s]))
  const notFound: string[] = []
  const values: (typeof gifts.$inferInsert & { ref: string })[] = []
  const now = context.now()
  for (const request of requests) {
    const sponsorship = byRef.get(request.id)
    if (!sponsorship) {
      notFound.push(request.id)
      continue
    }
    const anonymous = sponsorship.isPrivate || request.anonymous
    const nonce = anonymous ? anonymousNonce(context) : null
    values.push({
      ref: sponsorship.ref,
      id: nonce === null ? sponsorship.ref : await createGiftId(secret, 'present', sponsorship.sourceHash, nonce),
      anonymousNonce: nonce,
      sourceHash: sponsorship.sourceHash,
      kind: 'present',
      senderId: viewer.id,
      senderLogin: viewer.login,
      senderType: viewer.type,
      senderAvatarUrl: viewer.avatarUrl,
      recipientId: sponsorship.to.id,
      recipientLogin: sponsorship.to.login,
      recipientType: sponsorship.to.type,
      recipientAvatarUrl: sponsorship.to.avatarUrl,
      anonymous,
      lockedAnonymous: sponsorship.isPrivate,
      sinceYear: sponsorship.createdAt.getUTCFullYear(),
      isNew: sponsorship.createdAt >= NEW_THIS_CHRISTMAS,
      placedAt: now,
      publishAt: publishAt(anonymous, context),
    })
  }
  const refused = new Map<string, 'declined' | 'opted-out'>()
  const declinedHashes = await declinedAmong(db, secret, values.map(v => v.sourceHash))
  const optedOut = await optedOutAmong(db, values.map(v => v.recipientId))
  for (const value of values) {
    if (declinedHashes.has(value.sourceHash)) refused.set(value.sourceHash, 'declined')
    else if (optedOut.has(value.recipientId)) refused.set(value.sourceHash, 'opted-out')
  }
  const candidates = values.filter(v => !refused.has(v.sourceHash))
  const inserted = candidates.length > 0
    ? await db.insert(gifts).values(byKey(candidates, v => v.sourceHash).map(({ ref: _ref, ...value }) => value)).onConflictDoNothing().returning({ sourceHash: gifts.sourceHash, recipientId: gifts.recipientId })
    : []
  for (const [hash, reason] of await withdrawRefused(db, secret, inserted)) {
    refused.set(hash, reason)
  }
  const placed = new Set(inserted.map(row => row.sourceHash).filter(hash => !refused.has(hash)))
  try {
    await addToTotals(db, secret, candidates.filter(v => !refused.has(v.sourceHash)).map(v => byRef.get(v.ref)!))
  }
  catch {
    console.warn('[totals] Placed sponsorships could not be added to the totals.')
  }
  await refreshRecipientHandles(db, github, values.filter(v => placed.has(v.sourceHash)).map(v => ({ id: v.recipientId, login: v.recipientLogin })), now)
  return {
    placed: values.filter(v => placed.has(v.sourceHash)).map(v => v.ref),
    alreadyPlaced: values.filter(v => !placed.has(v.sourceHash) && !refused.has(v.sourceHash)).map(v => v.ref),
    notFound,
    declined: values.filter(v => refused.get(v.sourceHash) === 'declined').map(v => v.ref),
    optedOut: values.filter(v => refused.get(v.sourceHash) === 'opted-out').map(v => v.ref),
  }
}
