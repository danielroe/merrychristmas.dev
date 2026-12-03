import { inArray } from 'drizzle-orm'
import { createError } from 'nuxt/server'
import type { AccountSponsorship, PlacePresentsResult } from '../../shared/utils/account/types'
import { gifts } from '../database/schema'
import { forEachConcurrent } from './concurrency'
import type { Database } from './database'
import { createGiftId, createSourceHash, presentSourceKey } from './gift-id'
import type { GitHubClient } from './github'
import { byKey } from './order'
import { anonymousNonce, defaultPublishContext, publishAt } from './publish'
import type { PublishContext } from './publish'
import { fetchViewerSponsorship, fetchViewerSponsorships, NEW_THIS_CHRISTMAS } from './sponsorships'
import type { Account, Sponsorable, ViewerSponsorship } from './sponsorships'
import { refreshRecipientHandles } from './handles'
import { declinedAmong, optedOutAmong, withdrawRefused } from './recipients'
import { enforceRateLimit, TOO_MANY_REQUESTS } from './rate-limit'
import { recordSenderLogin } from './sender-logins'
import { addToTotals } from './totals'

/** Lookups of single sponsorships running at once while placing. */
const LOOKUP_CONCURRENCY = 4
/** The most single-sponsorship lookups one placement makes before it reads the list once instead. */
const MAX_DIRECT_LOOKUPS = 10

export interface SessionAccount {
  id: number
}

interface IdentifiedSponsorship extends ViewerSponsorship {
  sourceHash: string
  /** The sponsorship's reference in the account API: the ID its present has when public. */
  ref: string
}

/** The source hash of a sponsorship's present, and its reference in the account API. */
async function identify(secret: string, nodeId: string): Promise<{ sourceHash: string, ref: string }> {
  const sourceHash = await createSourceHash(secret, 'present', presentSourceKey(nodeId))
  return { sourceHash, ref: await createGiftId(secret, 'present', sourceHash, null) }
}

function assertViewer(viewer: Account, account: SessionAccount) {
  if (viewer.id !== account.id) {
    throw createError({ status: 401, message: 'Your session no longer matches your GitHub account. Sign in again.' })
  }
}

async function identifiedSponsorships(github: GitHubClient, secret: string, account: SessionAccount, { withPrice = false } = {}): Promise<{ viewer: Account, sponsorships: IdentifiedSponsorship[] }> {
  const { viewer, sponsorships } = await fetchViewerSponsorships(github, { withPrice })
  assertViewer(viewer, account)
  return {
    viewer,
    sponsorships: await Promise.all(sponsorships.map(async s => ({ ...s, ...await identify(secret, s.nodeId) }))),
  }
}

/** The signed-in user's sponsorships as the account API gives them, each with the current ID of its present once it is placed and public. */
async function toAccountSponsorships(db: Database, secret: string, sponsorships: IdentifiedSponsorship[], now: Date): Promise<AccountSponsorship[]> {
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

/** The signed-in user's active sponsorships, each with the current ID of its present once it is placed and public. */
export async function listAccountSponsorships(db: Database, github: GitHubClient, secret: string, account: SessionAccount, now = new Date()): Promise<AccountSponsorship[]> {
  const { sponsorships } = await identifiedSponsorships(github, secret, account)
  return await toAccountSponsorships(db, secret, sponsorships, now)
}

/**
 * The signed-in user's active sponsorship of one account, in the shape `listAccountSponsorships`
 * gives, or null when GitHub has no active sponsorship of it by them.
 *
 * @throws a `404` when GitHub has no account by that login, so the browser can read the list instead.
 */
export async function findAccountSponsorship(db: Database, github: GitHubClient, secret: string, account: SessionAccount, recipient: Sponsorable, now = new Date()): Promise<AccountSponsorship | null> {
  const { viewer, state, sponsorship } = await fetchViewerSponsorship(github, recipient)
  assertViewer(viewer, account)
  if (state === 'missing') {
    throw createError({ status: 404, message: 'GitHub has no account by that login.' })
  }
  if (!sponsorship?.sponsorship) {
    return null
  }
  const [row] = await toAccountSponsorships(db, secret, [{ ...sponsorship.sponsorship, ...await identify(secret, sponsorship.sponsorship.nodeId) }], now)
  return row ?? null
}

/** A sponsorship's recipient, as the row that offered it shows it. */
export interface PlacePresentRecipient extends Sponsorable {
  /** The recipient's GitHub account ID. */
  id: number
}

export interface PlacePresentRequest {
  /** The sponsorship's reference, as `listAccountSponsorships` gives it. */
  id: string
  /** The sponsorship's recipient. With it, only this one sponsorship is read from GitHub. */
  to?: PlacePresentRecipient
  anonymous: boolean
}

interface Verified {
  request: PlacePresentRequest
  sponsorship: IdentifiedSponsorship
}

/**
 * Verifies requests that name their recipient, one GitHub lookup per recipient, each charged to the
 * `github` bucket. A request is refused when GitHub has no such account, when the sponsorship found
 * is not the one its reference names, or when it is not for the account the request names.
 */
async function verifyEach(db: Database, github: GitHubClient, secret: string, account: SessionAccount, requests: (PlacePresentRequest & { to: PlacePresentRecipient })[]): Promise<{ viewer: Account | null, verified: Verified[], notFound: string[] }> {
  const recipients = new Map(requests.map(request => [`${request.to.type}:${request.to.login.toLowerCase()}`, request.to]))
  await enforceRateLimit(db, 'github', account.id, TOO_MANY_REQUESTS, recipients.size)
  const lookups = new Map<string, Awaited<ReturnType<typeof fetchViewerSponsorship>>>()
  await forEachConcurrent(recipients, LOOKUP_CONCURRENCY, async ([key, to]) => {
    lookups.set(key, await fetchViewerSponsorship(github, to, { withPrice: true }))
  })
  let viewer: Account | null = null
  const verified: Verified[] = []
  const notFound: string[] = []
  for (const request of requests) {
    const lookup = lookups.get(`${request.to.type}:${request.to.login.toLowerCase()}`)!
    assertViewer(lookup.viewer, account)
    viewer = lookup.viewer
    if (lookup.state === 'missing') {
      notFound.push(request.id)
      continue
    }
    const checked = lookup.sponsorship
    const identity = checked?.nodeId ? await identify(secret, checked.nodeId) : null
    if (!identity || identity.ref !== request.id) {
      notFound.push(request.id)
      continue
    }
    const sponsorship = checked!.sponsorship
    if (!sponsorship || sponsorship.to.id !== request.to.id || sponsorship.to.type !== request.to.type) {
      notFound.push(request.id)
      continue
    }
    verified.push({ request, sponsorship: { ...sponsorship, ...identity } })
  }
  return { viewer, verified, notFound }
}

/** Verifies requests against the viewer's whole list of active sponsorships, in one read. */
async function verifyListed(github: GitHubClient, secret: string, account: SessionAccount, requests: PlacePresentRequest[]): Promise<{ viewer: Account, verified: Verified[], notFound: string[] }> {
  const { viewer, sponsorships } = await identifiedSponsorships(github, secret, account, { withPrice: true })
  const byRef = new Map(sponsorships.map(s => [s.ref, s]))
  const verified: Verified[] = []
  const notFound: string[] = []
  for (const request of requests) {
    const sponsorship = byRef.get(request.id)
    const to = request.to
    const named = !to || (sponsorship?.to.id === to.id && sponsorship.to.type === to.type)
    if (sponsorship && named) verified.push({ request, sponsorship })
    else notFound.push(request.id)
  }
  return { viewer, verified, notFound }
}

/**
 * Places presents for verified sponsorships, unless the recipient removed the present before or
 * has turned gifts off. A private sponsorship is always placed anonymously.
 */
async function placeVerified(db: Database, github: GitHubClient, secret: string, viewer: Account, verified: Verified[], context: PublishContext): Promise<Omit<PlacePresentsResult, 'notFound'>> {
  const now = context.now()
  const values: (typeof gifts.$inferInsert & { sponsorship: IdentifiedSponsorship })[] = []
  for (const { request, sponsorship } of verified) {
    const anonymous = sponsorship.isPrivate || request.anonymous
    const nonce = anonymous ? anonymousNonce(context) : null
    values.push({
      sponsorship,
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
    ? await db.insert(gifts).values(byKey(candidates, v => v.sourceHash).map(({ sponsorship: _sponsorship, ...value }) => value)).onConflictDoNothing().returning({ sourceHash: gifts.sourceHash, recipientId: gifts.recipientId })
    : []
  for (const [hash, reason] of await withdrawRefused(db, secret, inserted)) {
    refused.set(hash, reason)
  }
  const placed = new Set(inserted.map(row => row.sourceHash).filter(hash => !refused.has(hash)))
  try {
    // Rows already under the tree are included so a count that failed is retried. The dedupe keeps it once.
    await addToTotals(db, secret, candidates.filter(v => !refused.has(v.sourceHash)).map(v => v.sponsorship))
  }
  catch {
    console.warn('[totals] Placed sponsorships could not be added to the totals.')
  }
  await refreshRecipientHandles(db, github, values.filter(v => placed.has(v.sourceHash)).map(v => ({ id: v.recipientId, login: v.recipientLogin })), now)
  if (values.some(v => placed.has(v.sourceHash) && !v.anonymous)) {
    await recordSenderLogin(db, viewer, now)
  }
  return {
    placed: values.filter(v => placed.has(v.sourceHash)).map(v => v.sponsorship.ref),
    alreadyPlaced: values.filter(v => !placed.has(v.sourceHash) && !refused.has(v.sourceHash)).map(v => v.sponsorship.ref),
    declined: values.filter(v => refused.get(v.sourceHash) === 'declined').map(v => v.sponsorship.ref),
    optedOut: values.filter(v => refused.get(v.sourceHash) === 'opted-out').map(v => v.sponsorship.ref),
  }
}

/**
 * Places presents for sponsorships GitHub confirms belong to the signed-in user. A request that
 * names its recipient is checked against that one sponsorship, and the rest against the whole
 * list. A batch naming more recipients than `MAX_DIRECT_LOOKUPS` reads the list once instead of
 * one lookup each. A private sponsorship is always placed anonymously, whatever was requested, and
 * an anonymous present becomes public after a random delay. Each sponsorship's price is added to
 * the totals once, and kept nowhere else.
 */
export async function placePresents(
  db: Database,
  github: GitHubClient,
  secret: string,
  account: SessionAccount,
  requests: PlacePresentRequest[],
  context: PublishContext = defaultPublishContext,
): Promise<PlacePresentsResult> {
  const named = requests.filter((request): request is PlacePresentRequest & { to: PlacePresentRecipient } => !!request.to)
  const listed = requests.filter(request => !request.to)
  const distinct = new Set(named.map(request => `${request.to.type}:${request.to.login.toLowerCase()}`)).size
  const throughList = distinct > MAX_DIRECT_LOOKUPS
  const direct = throughList ? [] : named
  const readList = throughList ? requests : listed
  if (readList.length > 0) {
    await enforceRateLimit(db, 'github', account.id)
  }
  const [each, list] = await Promise.all([
    direct.length > 0 ? verifyEach(db, github, secret, account, direct) : null,
    readList.length > 0 ? verifyListed(github, secret, account, readList) : null,
  ])
  const viewer = list?.viewer ?? each?.viewer ?? null
  const verified = [...each?.verified ?? [], ...list?.verified ?? []]
  const notFound = [...each?.notFound ?? [], ...list?.notFound ?? []]
  const result = viewer && verified.length > 0
    ? await placeVerified(db, github, secret, viewer, verified, context)
    : { placed: [], alreadyPlaced: [], declined: [], optedOut: [] }
  return { ...result, notFound }
}
