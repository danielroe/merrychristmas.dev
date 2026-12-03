import type { Gift, GiftKind, GiftParty } from '../../types/gift'
import type { OrnamentMessageKey } from '../ornament-messages'

/** One of the signed-in user's active sponsorships, as `GET /api/account/sponsorships` returns it. */
export interface AccountSponsorship {
  /** The sponsorship's reference for placing it. */
  id: string
  to: GiftParty
  /** The recipient's GitHub account ID. */
  recipientId: number
  since: number
  isNew: boolean
  isOneTimePayment: boolean
  /** Private sponsorships can only be placed anonymously. */
  isPrivate: boolean
  placed: boolean
  /** The current ID of its present, once placed and public. */
  giftId: string | null
  /** Whether its present is placed anonymously. */
  anonymous: boolean
  /** Whether its present is anonymous and not yet public. */
  pending: boolean
  /** Its recipient removed its present, so it cannot be placed again. */
  declined: boolean
}

/** A gift of the signed-in user's that its recipient removed, as `GET /api/account/declined` returns it. */
export interface DeclinedGift {
  kind: 'ornament'
  to: { login: string }
}

/** A gift the signed-in user has placed, as `GET /api/account/gifts` returns it. */
export interface AccountGift {
  id: string
  kind: GiftKind
  to: GiftParty
  /** The sender, whose login heads the page of their public presents. */
  from: GiftParty
  anonymous: boolean
  /** Whether the gift must stay anonymous, because its sponsorship is private. */
  lockedAnonymous: boolean
  placedAt: string
  since: number | null
  message: OrnamentMessageKey | null
  /** The ornament's own message, while the tree shows it in place of the preset. */
  customMessage: string | null
  /** Whether the gift is anonymous and not yet public. */
  pending: boolean
  /** When a pending gift becomes public. */
  publishAt: string | null
}

/** Response of `POST /api/account/presents`. */
export interface PlacePresentsResult {
  placed: string[]
  alreadyPlaced: string[]
  /** IDs that do not match an active sponsorship of the signed-in user. */
  notFound: string[]
  /** IDs whose present the recipient removed, which cannot be placed again. */
  declined: string[]
  /** IDs whose recipient has turned gifts off. */
  optedOut: string[]
}

/** A public repository the signed-in user can scan, as one of the ones `GET /api/account/repos` returns. */
export interface AccountRepo {
  owner: string
  name: string
  pushedAt: string | null
}

/** A page of the public repositories the signed-in user can scan, as `GET /api/account/repos` returns it. */
export interface AccountRepoPage {
  repos: AccountRepo[]
  /** Whether a page after this one can be asked for. */
  hasMore: boolean
}

/** A GitHub account found by its username, as `GET /api/account/people/search` returns it. */
export interface FoundPerson {
  id: number
  login: string
  type: 'User' | 'Organization'
  avatarUrl: string
  hasSponsorsListing: boolean
  sponsorsCount: number | null
  /** False when the account has turned gifts off. */
  acceptsGifts?: false
}

/** A file read from a repository, as `GET /api/account/repos/:owner/:name/manifests` returns it. */
export interface RepoManifest {
  name: string
  content: string
}

/** A gift for the signed-in user, in the shape the public routes give it, so an anonymous one names no sender. */
export type ReceivedGift = Gift

/** Response of `GET /api/account/received`: public gifts addressed to the signed-in account. */
export interface ReceivedGifts {
  /** Counts of the gifts returned. */
  summary: { presents: number, ornaments: number }
  /** Ordered by ID. */
  gifts: ReceivedGift[]
  /** Whether the account has turned gifts off. */
  optedOut: boolean
}

/** One running total: how many sponsorships, the sum of their prices in US cents, and how many had no readable price. */
export interface TotalsBucket {
  count: number
  cents: number
  unpriced: number
}

/** Response of `GET /api/account/totals`, for the accounts on the server's allowlist only. */
export interface SponsorshipTotals {
  /** Sponsorships created on or after 1 December 2026. */
  christmas: { monthly: TotalsBucket, oneTime: TotalsBucket }
  /** Every sponsorship under the tree, new ones included. */
  all: { monthly: TotalsBucket, oneTime: TotalsBucket }
}

/** An ornament with a message of its sender's own, as `GET /api/admin/messages` returns it. */
export interface ModeratedMessage {
  /** The ornament's current ID. */
  id: string
  text: string
  /** How sure the decision model was that the message is kind, from 0 to 1. */
  score: number
  hidden: boolean
  anonymous: boolean
  /** Whether the ornament is public at its current ID. */
  published: boolean
  placedAt: string
  from: GiftParty & { id: number, banned: boolean }
  to: GiftParty
}

/** An account the decision model refused messages of its own from. */
export interface MessageRefusals {
  /** GitHub account ID. */
  id: number
  /** The account's login at its latest refusal. */
  login: string
  count: number
  lastRefusedAt: string
  banned: boolean
}

/** Response of `GET /api/admin/messages`, newest first. */
export interface ModeratedMessages {
  /** Whether the site accepts and shows messages of a sender's own. */
  enabled: boolean
  messages: ModeratedMessage[]
  /** Accounts with refused messages, most refusals first. */
  refusals: MessageRefusals[]
}
