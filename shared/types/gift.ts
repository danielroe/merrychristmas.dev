import type { PageCursor } from '../utils/paging'
import type { OrnamentMessageKey } from '../utils/ornament-messages'

export type GiftKind = 'present' | 'ornament'

export interface GiftParty {
  login: string
  type: 'User' | 'Organization'
  avatarUrl: string
  /** The Bluesky handle the account's public GitHub profile lists, without the leading `@`. Recipients only. */
  bluesky?: string
  /** The X handle the account's public GitHub profile lists, without the leading `@`. Recipients only. */
  x?: string
  /** Whether the account has a GitHub Sponsors listing, when known. Recipients on the gift route only. */
  hasSponsorsListing?: boolean
}

interface GiftBase {
  /** Public ID: 20 lowercase hex characters. Seeds the gift's appearance and position. */
  id: string
  kind: GiftKind
  /** ISO 8601 timestamp, truncated to the UTC day. */
  placedAt: string
}

/** An anonymous present names its recipient and never its sender, the year it started or whether it is new. */
export interface AnonymousPresent extends GiftBase {
  kind: 'present'
  anonymous: true
  to: GiftParty
}

/** An anonymous ornament names its recipient and never its sender. */
export interface AnonymousOrnament extends GiftBase {
  kind: 'ornament'
  anonymous: true
  to: GiftParty
  message: OrnamentMessageKey
}

export type AnonymousGift = AnonymousPresent | AnonymousOrnament

export interface OpenPresent extends GiftBase {
  kind: 'present'
  anonymous: false
  to: GiftParty
  from: GiftParty
  /** Year the sponsorship started. */
  since: number
  /** Whether the sponsorship was created on or after 1 December 2026. */
  isNew: boolean
}

export interface OpenOrnament extends GiftBase {
  kind: 'ornament'
  anonymous: false
  to: GiftParty
  from: GiftParty
  message: OrnamentMessageKey
  /** A message of the sender's own, shown in place of `message`. */
  customMessage?: string
}

export type Gift = AnonymousGift | OpenPresent | OpenOrnament

export interface TreeStats {
  presents: number
  ornaments: number
  /** Presents whose sponsorship was created on or after 1 December 2026. */
  newThisChristmas: number
}

/** Response of `GET /api/tree`. The order of the IDs carries no meaning. */
export interface TreeSnapshot {
  stats: TreeStats
  presents: string[]
  ornaments: string[]
}

/** Response of `GET /api/tree/star`: the recipient the tree's star shines for today, if anyone has a gift yet. */
export interface TreeStar {
  star: GiftParty | null
}

/**
 * Where a page sits in its list. Pages are found by cursor, the ID of a gift, so the page after or
 * before one stays right while gifts are added and removed elsewhere in the list.
 */
export interface PagePosition {
  /** ID of the last gift shown, to ask for the page `after` it, or null on the last page. */
  nextCursor: string | null
  /** ID of the first gift shown, to ask for the page `before` it, or null on the first page. */
  previousCursor: string | null
  /** The page shown, from 1, counted from the gifts before it. */
  page: number
  pages: number
}

/** Response of `GET /api/gifts`. */
export interface GiftPage {
  items: Gift[]
  position: PagePosition
}

/**
 * Response of `GET /api/senders/:login`: a page of the open presents one account has put under the
 * tree and a page of the open ornaments it has hung, each paged on its own. A page holds
 * {@link SENDER_PRESENTS_PAGE_SIZE} gifts, ordered by ID, and one at either end up to
 * {@link SENDER_PRESENTS_PAGE_OVERFLOW} more.
 */
export interface SenderPresents {
  sender: GiftParty
  /** How many open presents the sender has in all, which may be more than `presents` holds. */
  total: number
  presents: OpenPresent[]
  presentPosition: PagePosition
  /** How many open ornaments the sender has hung in all. */
  ornamentTotal: number
  ornaments: OpenOrnament[]
  ornamentPosition: PagePosition
}

/** Which page of each list `GET /api/senders/:login` gives. */
export interface SenderPages {
  presents?: PageCursor
  ornaments?: PageCursor
}

/** The default page size of `GET /api/senders/:login`, and the most presents the share image draws. */
export const SENDER_PRESENTS_PAGE_SIZE = 30

/** Extra presents included on a page when leaving them behind would make a near-empty final page. */
export const SENDER_PRESENTS_PAGE_OVERFLOW = 6

/**
 * How many of a person's gifts their share image reads. More than it draws, so that a person with
 * many presents still has ornaments among them to hang on the card's garland.
 */
export const PERSON_CARD_GIFTS = 24

/** One person's public gifts, as `GET /api/people/:login` returns them. */
export interface PersonGiftPage {
  /** The person's login as GitHub wrote it, for links and the page's own case. */
  login: string
  /** The recipient of these gifts. */
  person: GiftParty
  /** Counts of every public gift on the page, not only those in `items`. */
  summary: { presents: number, ornaments: number }
  /** Ordered by ID. */
  items: Gift[]
  position: PagePosition
}

export const GIFT_ID_PATTERN = /^[0-9a-f]{20}$/
