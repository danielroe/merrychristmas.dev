import { and, asc, desc, eq, ilike, lt, lte, or, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { SENDER_PRESENTS_PAGE_OVERFLOW, SENDER_PRESENTS_PAGE_SIZE } from '../../shared/types/gift'
import type { Gift, GiftKind, GiftPage, GiftParty, OpenOrnament, OpenPresent, PagePosition, PersonGiftPage, SenderPages, SenderPresents, TreeSnapshot, TreeStats } from '../../shared/types/gift'
import type { AccountGift, ReceivedGift, ReceivedGifts } from '../../shared/utils/account/types'
import { isOrnamentMessageKey } from '../../shared/utils/ornament-messages'
import { getPagePosition } from '../../shared/utils/paging'
import type { PageCursor, PageSize } from '../../shared/utils/paging'
import { getStarDay, pickStar } from '../../shared/utils/star'
import { gifts, recipientHandles } from '../database/schema'
import type { Database } from './database'
import { createGiftId } from './gift-id'
import { handlesFor, handlesFresh, handlesOf } from './handles'
import { isOptedOut, optedOutAmong } from './recipients'
import { anonymousNonce, defaultPublishContext, publishAt } from './publish'
import type { PublishContext } from './publish'
import { resolveSenderAccount } from './sender-logins'

type GiftRow = typeof gifts.$inferSelect

export function recipientOf(row: GiftRow): GiftParty {
  return { login: row.recipientLogin, type: row.recipientType, avatarUrl: row.recipientAvatarUrl }
}

export function senderOf(row: GiftRow): GiftParty {
  return { login: row.senderLogin, type: row.senderType, avatarUrl: row.senderAvatarUrl }
}

/** What the views of gifts may show. */
export interface GiftView {
  /** Whether an open ornament shows its sender's own message, unless an admin hid it. */
  customMessages: boolean
}

const PRESETS_ONLY: GiftView = { customMessages: false }

function shownCustomMessage(row: GiftRow, view: GiftView): string | null {
  return view.customMessages && !row.customMessageHidden ? row.customMessage : null
}

/** The start of the UTC day, so public times cannot link gifts that appeared together. */
function placementDay(time: Date): string {
  return `${time.toISOString().slice(0, 10)}T00:00:00.000Z`
}

function isPublic(now: Date) {
  return lte(gifts.publishAt, now)
}

/**
 * The public view of a gift. An anonymous gift names its recipient and never its sender, the year
 * its sponsorship started or whether it is new, and carries the day it became public. An ornament
 * whose stored message is not a known one is not shown.
 */
function toPublicGift(row: GiftRow, view: GiftView = PRESETS_ONLY): Gift | null {
  const placedAt = placementDay(row.anonymous ? row.publishAt : row.placedAt)
  if (row.kind === 'present') {
    return row.anonymous
      ? { id: row.id, kind: 'present', placedAt, anonymous: true, to: recipientOf(row) }
      : { id: row.id, kind: 'present', placedAt, anonymous: false, to: recipientOf(row), from: senderOf(row), since: row.sinceYear!, isNew: row.isNew }
  }
  const message = row.message ?? ''
  if (!isOrnamentMessageKey(message)) {
    return null
  }
  if (row.anonymous) {
    return { id: row.id, kind: 'ornament', placedAt, anonymous: true, to: recipientOf(row), message }
  }
  const customMessage = shownCustomMessage(row, view)
  return { id: row.id, kind: 'ornament', placedAt, anonymous: false, to: recipientOf(row), from: senderOf(row), message, ...(customMessage ? { customMessage } : {}) }
}

function publicGifts(rows: GiftRow[], view: GiftView): Gift[] {
  return rows.map(row => toPublicGift(row, view)).filter((gift): gift is Gift => gift !== null)
}

function toAccountGift(row: GiftRow, now: Date, view: GiftView = PRESETS_ONLY): AccountGift {
  const message = row.message ?? ''
  const pending = row.publishAt > now
  return {
    id: row.id,
    kind: row.kind,
    to: recipientOf(row),
    from: senderOf(row),
    anonymous: row.anonymous,
    lockedAnonymous: row.lockedAnonymous,
    placedAt: row.placedAt.toISOString(),
    since: row.sinceYear,
    message: isOrnamentMessageKey(message) ? message : null,
    customMessage: shownCustomMessage(row, view),
    pending,
    publishAt: pending ? row.publishAt.toISOString() : null,
  }
}

/** The gifts the tree's stats count as presents, and as new this Christmas, among its public gifts. Everything else is an ornament. */
const countsAsPresent = eq(gifts.kind, 'present')
const countsAsNew = sql`(${gifts.kind} = 'present' and ${gifts.isNew})`

export async function getTreeSnapshot(db: Database, now = new Date()): Promise<TreeSnapshot> {
  const rows = await db.select({ id: gifts.id, present: sql<boolean>`${countsAsPresent}`.mapWith(Boolean), isNew: sql<boolean>`${countsAsNew}`.mapWith(Boolean) }).from(gifts)
    .where(isPublic(now))
    .orderBy(asc(gifts.id))
  const presents = rows.filter(row => row.present)
  return {
    stats: {
      presents: presents.length,
      ornaments: rows.length - presents.length,
      newThisChristmas: rows.filter(row => row.isNew).length,
    },
    presents: presents.map(row => row.id),
    ornaments: rows.filter(row => !row.present).map(row => row.id),
  }
}

/**
 * The recipient the tree's star shines for today, drawn from everyone with a gift that was public
 * before the day began. A recipient who refuses gifts is left out.
 */
export async function getTreeStar(db: Database, now = new Date()): Promise<GiftParty | null> {
  const day = getStarDay(now)
  const rows = await db.select({
    id: gifts.recipientId,
    login: sql<string>`max(${gifts.recipientLogin})`,
    type: sql<GiftParty['type']>`max(${gifts.recipientType})`,
    avatarUrl: sql<string>`max(${gifts.recipientAvatarUrl})`,
    firstAt: sql<Date>`min(${gifts.publishAt})`.mapWith(value => new Date(value)),
  }).from(gifts).where(lt(gifts.publishAt, day)).groupBy(gifts.recipientId)
  const refused = await optedOutAmong(db, rows.map(row => row.id))
  const candidates = rows.filter(row => !refused.has(row.id)).map(row => ({
    key: String(row.id),
    party: { login: row.login, type: row.type, avatarUrl: row.avatarUrl },
    firstAt: row.firstAt,
  }))
  return pickStar(candidates, day)
}

/** The tree snapshot's stats alone, counted in the database. */
export async function getTreeStats(db: Database, now = new Date()): Promise<TreeStats> {
  const [row] = await db.select({
    presents: sql<number>`count(*) filter (where ${countsAsPresent})`.mapWith(Number),
    ornaments: sql<number>`count(*) filter (where not ${countsAsPresent})`.mapWith(Number),
    newThisChristmas: sql<number>`count(*) filter (where ${countsAsNew})`.mapWith(Number),
  }).from(gifts).where(isPublic(now))
  return { presents: row?.presents ?? 0, ornaments: row?.ornaments ?? 0, newThisChristmas: row?.newThisChristmas ?? 0 }
}

/** A public gift, with the recipient's Bluesky and X handles for share drafts when they are known. */
export async function getGift(db: Database, id: string, now = new Date(), view = PRESETS_ONLY): Promise<Gift | null> {
  const [row] = await db.select({ gift: gifts, handles: recipientHandles }).from(gifts)
    .leftJoin(recipientHandles, and(eq(recipientHandles.accountId, gifts.recipientId), handlesFresh(now)))
    .where(and(eq(gifts.id, id), isPublic(now)))
    .limit(1)
  const gift = row ? toPublicGift(row.gift, view) : null
  if (!row || !gift) {
    return null
  }
  return row.handles ? { ...gift, to: { ...gift.to, ...handlesOf(row.handles) } } : gift
}

export interface GiftQuery {
  kind?: GiftKind
  /** Lowercase login fragment, matched against open gifts only. */
  q?: string
  /** Lowercase recipient login, matched exactly. */
  recipient?: string
  /** Which page to show. */
  cursor?: PageCursor
  limit: number
  /** Newest published first instead of by ID. */
  recent?: boolean
}

export interface PersonGiftQuery {
  /** Which page to show. */
  cursor?: PageCursor
  limit: number
}

/** Public gifts ordered by ID, or with `recent` by when they went public, newest first. */
export async function listGifts(db: Database, query: GiftQuery, now = new Date(), view = PRESETS_ONLY): Promise<GiftPage> {
  const conditions = [
    isPublic(now),
    query.kind ? eq(gifts.kind, query.kind) : undefined,
    query.q
      ? or(ilike(gifts.recipientLogin, `%${query.q}%`), and(eq(gifts.anonymous, false), ilike(gifts.senderLogin, `%${query.q}%`)))
      : undefined,
    query.recipient ? eq(sql`lower(${gifts.recipientLogin})`, query.recipient) : undefined,
  ]
  const { rows, position } = await getGiftPage(db, and(...conditions), query.cursor ?? {}, { size: query.limit }, query.recent)
  return { items: publicGifts(rows, view), position }
}

/**
 * One page of the gifts `where` selects, found by cursor: the gifts just after one, just before
 * one, or the first. Gifts are in ID order, or newest published first with `newestFirst`. A cursor
 * past either end, or naming a gift that is gone, gives the page at that end.
 */
async function getGiftPage(db: Database, where: SQL | undefined, cursor: PageCursor, sizing: PageSize, newestFirst = false): Promise<{ rows: GiftRow[], position: PagePosition }> {
  const key = newestFirst ? sql`(${gifts.publishAt}, ${gifts.id})` : sql`${gifts.id}`
  const keyOf = (id: string) => newestFirst ? sql`(select ${gifts.publishAt}, ${gifts.id} from ${gifts} where ${gifts.id} = ${id})` : sql`${id}`
  const later = (id: string) => newestFirst ? sql`${key} < ${keyOf(id)}` : sql`${key} > ${keyOf(id)}`
  const earlier = (id: string) => newestFirst ? sql`${key} > ${keyOf(id)}` : sql`${key} < ${keyOf(id)}`
  const forward = newestFirst ? [desc(gifts.publishAt), desc(gifts.id)] : [asc(gifts.id)]
  const backward = newestFirst ? [asc(gifts.publishAt), asc(gifts.id)] : [desc(gifts.id)]
  const most = sizing.size + (sizing.overflow ?? 0)
  const take = (rows: GiftRow[]) => rows.length > most ? rows.slice(0, sizing.size) : rows
  const fromStart = async () => take(await db.select().from(gifts).where(where).orderBy(...forward).limit(most + 1))
  const fromEnd = async () => take(await db.select().from(gifts).where(where).orderBy(...backward).limit(most + 1)).reverse()

  let rows: GiftRow[]
  if (cursor.before !== undefined) {
    rows = take(await db.select().from(gifts).where(and(where, earlier(cursor.before))).orderBy(...backward).limit(most + 1)).reverse()
    if (rows.length === 0) rows = await fromStart()
  }
  else if (cursor.after !== undefined) {
    rows = take(await db.select().from(gifts).where(and(where, later(cursor.after))).orderBy(...forward).limit(most + 1))
    if (rows.length === 0) rows = await fromEnd()
  }
  else {
    rows = await fromStart()
  }

  const first = rows[0]
  const [counts] = await db.select({
    total: sql<number>`count(*)`.mapWith(Number),
    before: first ? sql<number>`count(*) filter (where ${earlier(first.id)})`.mapWith(Number) : sql<number>`0`.mapWith(Number),
  }).from(gifts).where(where)
  const before = counts?.before ?? 0
  const after = (counts?.total ?? 0) - before - rows.length
  return { rows, position: getPagePosition(before, after, first?.id, rows.at(-1)?.id, sizing) }
}

function isOpenPresent(now: Date) {
  return and(eq(gifts.kind, 'present'), eq(gifts.anonymous, false), isPublic(now))
}

/** Every open, public ornament one account has hung on the tree. */
function openOrnamentsOf(senderId: number, now: Date) {
  return and(eq(gifts.senderId, senderId), eq(gifts.kind, 'ornament'), eq(gifts.anonymous, false), isPublic(now))
}

/** Every open present one account has put under the tree. */
function openPresentsOf(senderId: number, now: Date) {
  return and(eq(gifts.senderId, senderId), isOpenPresent(now))
}

/**
 * A page of the open, public presents of the account that recorded `login`, and a page of its open
 * ornaments, each numbered on its own. Anonymous gifts are never counted, so an account with only those has
 * nothing to show, and neither does one whose gifts are all still pending. Null when the account
 * has no open present or ornament at all.
 */
export async function getSenderPresents(db: Database, login: string, now = new Date(), pages: SenderPages = {}): Promise<SenderPresents | null> {
  const sender = await resolveSenderAccount(db, login)
  if (!sender) {
    return null
  }
  const openPresents = openPresentsOf(sender.id, now)
  const openOrnaments = openOrnamentsOf(sender.id, now)
  const [counts] = await db.select({
    presents: sql<number>`count(*) filter (where ${gifts.kind} = 'present')`.mapWith(Number),
    ornaments: sql<number>`count(*) filter (where ${gifts.kind} = 'ornament')`.mapWith(Number),
  }).from(gifts).where(or(openPresents, openOrnaments))
  const total = counts?.presents ?? 0
  const ornamentTotal = counts?.ornaments ?? 0
  if (total === 0 && ornamentTotal === 0) {
    return null
  }
  const sizing = { size: SENDER_PRESENTS_PAGE_SIZE, overflow: SENDER_PRESENTS_PAGE_OVERFLOW }
  const [presentPage, ornamentPage] = await Promise.all([
    getGiftPage(db, openPresents, pages.presents ?? {}, sizing),
    getGiftPage(db, openOrnaments, pages.ornaments ?? {}, sizing),
  ])
  return {
    sender: { login: sender.login, type: sender.type, avatarUrl: sender.avatarUrl },
    total,
    presents: presentPage.rows.map(row => toPublicGift(row)).filter((gift): gift is OpenPresent => gift?.kind === 'present' && !gift.anonymous),
    presentPosition: presentPage.position,
    ornamentTotal,
    ornaments: ornamentPage.rows.map(row => toPublicGift(row)).filter((gift): gift is OpenOrnament => gift?.kind === 'ornament' && !gift.anonymous),
    ornamentPosition: ornamentPage.position,
  }
}

/** A digest of the gifts `where` selects, or null when it selects none. */
async function giftDigest(db: Database, where: SQL | undefined): Promise<string | null> {
  const [row] = await db.select({
    total: sql<number>`count(*)`.mapWith(Number),
    ids: sql<string>`coalesce(md5(string_agg(${gifts.id}, ',' order by ${gifts.id})), '')`,
  }).from(gifts).where(where)
  return row && row.total > 0 ? `${row.total}:${row.ids}` : null
}

/**
 * A digest of the open presents and ornaments an account has given, or null when it has none. The
 * sender's share image is cached under it, so placing, publishing, removing or hiding one gives an
 * image drawn again.
 */
export function senderPresentsDigest(db: Database, senderId: number, now = new Date()): Promise<string | null> {
  return giftDigest(db, and(eq(gifts.senderId, senderId), eq(gifts.anonymous, false), isPublic(now)))
}

/**
 * A digest of the public gifts a recipient's page shows, or null when it shows none. The person
 * share image is cached under it, so a gift placed for them, removed or hidden gives an image
 * drawn again.
 */
export function personGiftsDigest(db: Database, login: string, now = new Date()): Promise<string | null> {
  return giftDigest(db, and(isPublic(now), eq(sql`lower(${gifts.recipientLogin})`, login.toLowerCase())))
}

/**
 * A recipient's public gifts, their counts and the page's canonical login. Matches the login
 * case-insensitively. Returns null when the recipient has no public gifts or has turned gifts off,
 * so a page exists for neither an unknown login nor an opted-out account.
 */
export async function listPersonGifts(db: Database, login: string, query: PersonGiftQuery, now = new Date(), view = PRESETS_ONLY): Promise<PersonGiftPage | null> {
  const conditions = [isPublic(now), eq(sql`lower(${gifts.recipientLogin})`, login.toLowerCase())]
  const [first] = await db.select().from(gifts).where(and(...conditions)).orderBy(asc(gifts.id)).limit(1)
  if (!first || await isOptedOut(db, first.recipientId)) {
    return null
  }
  const [counts] = await db.select({
    presents: sql<number>`count(*) filter (where ${countsAsPresent})`.mapWith(Number),
    ornaments: sql<number>`count(*) filter (where not ${countsAsPresent})`.mapWith(Number),
  }).from(gifts).where(and(...conditions))
  const handles = (await handlesFor(db, [first.recipientId], now)).get(first.recipientId)
  const page = await listGifts(db, { recipient: first.recipientLogin.toLowerCase(), cursor: query.cursor, limit: query.limit }, now, view)
  return {
    login: first.recipientLogin,
    person: { ...recipientOf(first), ...handles },
    summary: { presents: counts?.presents ?? 0, ornaments: counts?.ornaments ?? 0 },
    items: page.items,
    position: page.position,
  }
}

export async function listAccountGifts(db: Database, senderId: number, now = new Date(), view = PRESETS_ONLY): Promise<AccountGift[]> {
  const rows = await db.select().from(gifts).where(eq(gifts.senderId, senderId)).orderBy(asc(gifts.seq))
  return rows.map(row => toAccountGift(row, now, view))
}

/**
 * The logins among `candidates` that this sender has a public gift to now, sorted. An anonymous
 * gift is left out, so a share card can never name the person one was for, and a gift its recipient
 * removed, declined or opted out of is no longer in the table to be found.
 */
export async function publicGiftLogins(db: Database, senderId: number, candidates: readonly string[], now = new Date()): Promise<string[]> {
  if (candidates.length === 0) {
    return []
  }
  const wanted = new Set(candidates.map(login => login.toLowerCase()))
  const rows = await db.select({ login: gifts.recipientLogin }).from(gifts)
    .where(and(eq(gifts.senderId, senderId), eq(gifts.anonymous, false), isPublic(now)))
  const found = new Map<string, string>()
  for (const row of rows) {
    const key = row.login.toLowerCase()
    if (wanted.has(key)) {
      found.set(key, row.login)
    }
  }
  return [...found.values()].sort((a, b) => a.localeCompare(b))
}

type ChangeResult = { ok: true, gift: AccountGift, changed: boolean } | { ok: false, reason: 'not-found' | 'locked' }

/**
 * Switches one of the sender's own gifts between open and anonymous. The switch gives it a new
 * ID, so the old ID stops resolving at once. Becoming anonymous draws a fresh nonce, so the ID is
 * new every time, and the gift waits for a new random delay before it is public. An ornament that
 * becomes anonymous drops its sender's own message for its preset.
 */
export async function setGiftAnonymous(
  db: Database,
  secret: string,
  senderId: number,
  id: string,
  anonymous: boolean,
  context: PublishContext = defaultPublishContext,
  view = PRESETS_ONLY,
): Promise<ChangeResult> {
  const [row] = await db.select().from(gifts).where(and(eq(gifts.id, id), eq(gifts.senderId, senderId))).limit(1)
  if (!row) {
    return { ok: false, reason: 'not-found' }
  }
  if (row.lockedAnonymous && !anonymous) {
    return { ok: false, reason: 'locked' }
  }
  if (row.anonymous === anonymous) {
    return { ok: true, gift: toAccountGift(row, context.now(), view), changed: false }
  }
  const nonce = anonymous ? anonymousNonce(context) : null
  const newId = await createGiftId(secret, row.kind, row.sourceHash, nonce)
  const dropCustomMessage = anonymous ? { customMessage: null, customMessageScore: null, customMessageHidden: false } : {}
  const [updated] = await db.update(gifts).set({ id: newId, anonymous, anonymousNonce: nonce, publishAt: publishAt(anonymous, context), ...dropCustomMessage })
    .where(and(eq(gifts.id, id), eq(gifts.senderId, senderId), sql`(${anonymous} or not ${gifts.lockedAnonymous})`))
    .returning()
  return updated ? { ok: true, gift: toAccountGift(updated, context.now(), view), changed: true } : { ok: false, reason: 'not-found' }
}

/** Removes one of the sender's own gifts. */
export async function removeGift(db: Database, senderId: number, id: string): Promise<boolean> {
  const removed = await db.delete(gifts).where(and(eq(gifts.id, id), eq(gifts.senderId, senderId))).returning({ id: gifts.id })
  return removed.length > 0
}

/**
 * Public gifts addressed to an account, matched on its GitHub account ID, in the shape the public
 * routes give them. A pending anonymous gift is left out.
 */
export async function listReceivedGifts(db: Database, recipientId: number, now = new Date(), view = PRESETS_ONLY): Promise<ReceivedGifts> {
  const rows = await db.select().from(gifts)
    .where(and(eq(gifts.recipientId, recipientId), isPublic(now)))
    .orderBy(asc(gifts.id))
  const received: ReceivedGift[] = publicGifts(rows, view)
  return {
    summary: {
      presents: received.filter(gift => gift.kind === 'present').length,
      ornaments: received.filter(gift => gift.kind === 'ornament').length,
    },
    gifts: received,
    optedOut: await isOptedOut(db, recipientId),
  }
}
