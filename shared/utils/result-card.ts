import { isGitHubLogin, isGitHubRepoName } from './account/validation'
import { MAX_SCAN_PACKAGES } from './discovery/types'

/** The most people a card counts. */
export const MAX_CARD_PEOPLE = 100_000
/** The most packages a card counts, which is what one scan reads. */
export const MAX_CARD_PACKAGES = MAX_SCAN_PACKAGES
/** The most people a card lists. */
export const MAX_CARD_LOGINS = 4
/** The most people a card may be made for at once, each one checked against the account's gifts. */
export const MAX_CARD_CANDIDATES = 200

/** Separates a card's payload from its signature. Base64url never holds one. */
export const SIGNATURE_SEPARATOR = '~'
/** A signed card: a base64url payload, the separator and a 22 character signature. */
export const RESULT_CARD_TOKEN = /^[\w-]+~[\w-]{22}$/

/**
 * What a scan's share card shows. Every number is the scan's own: the people behind the
 * dependencies it read, how many packages it read, and how many of those people the account
 * thanked with a public present or ornament. It never names a package, a private repository or
 * anyone an anonymous gift was for.
 */
export interface ResultCard {
  /** People behind the dependencies. */
  people: number
  /** Packages the scan read. */
  packages: number
  /** How many of those people the account thanked with a public present or ornament. */
  thanked: number
  /** The account's GitHub login, when the card names it. */
  login: string | null
  /** Up to four of the people the account thanked. Only a card that names its account lists them. */
  thankedLogins: string[]
  /** The public repository scanned through GitHub, when the card names it. */
  repo: string | null
}

/**
 * A card as it is signed. A card that names its account carries its ID, so the people it lists can
 * be checked against that account's gifts on every render. One that names nobody carries neither
 * the ID nor any people, since a login beside a thanked person would give the account away.
 */
export interface SignedResultCard extends ResultCard {
  /** The GitHub account ID of the sender, or null when the card names nobody. */
  accountId: number | null
}

/** The body of `POST /api/cards`. */
export interface ResultCardRequest {
  people: number
  packages: number
  /** Whether the card names the signed-in account. */
  name: boolean
  /** The people the scan found that the account has thanked, by GitHub login. */
  logins?: string[]
  /** Whether the card may name those people, which it can only do beside the account's own name. */
  listThanks?: boolean
  /** The public repository the scan read through GitHub, as `owner/name`. */
  repo?: string
}

/** A repository as `owner/name`, with a GitHub login and repository name on either side. */
export function isRepoFullName(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false
  }
  const parts = value.split('/')
  return parts.length === 2 && isGitHubLogin(parts[0]) && isGitHubRepoName(parts[1])
}

/** `logins` with any repeat of a login, whatever its case, dropped. */
export function uniqueLogins(logins: string[]): string[] {
  const seen = new Set<string>()
  const unique: string[] = []
  for (const login of logins) {
    const key = login.toLowerCase()
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    unique.push(login)
  }
  return unique
}

function toBase64Url(text: string): string {
  return btoa(text).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function fromBase64Url(text: string): string | null {
  try {
    return atob(text.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (text.length % 4)) % 4))
  }
  catch {
    return null
  }
}

/** The encoded part of a card's token, with no signature. */
export function encodeResultCard(card: SignedResultCard): string {
  return toBase64Url(JSON.stringify({
    p: card.people,
    k: card.packages,
    t: card.thanked,
    ...(card.accountId !== null ? { a: card.accountId } : {}),
    ...(card.login ? { n: card.login } : {}),
    ...(card.thankedLogins.length > 0 ? { r: card.thankedLogins } : {}),
    ...(card.repo ? { o: card.repo } : {}),
  }))
}

function count(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max ? value : null
}

/**
 * The card an encoded payload holds, or `null` for one that is not a card this version of the site
 * wrote, with every count within the bounds a scan can reach. An account and the people it lists go
 * together: a card that names nobody keeps the count to itself.
 */
export function decodeResultCard(payload: string): SignedResultCard | null {
  const json = fromBase64Url(payload)
  if (json === null) {
    return null
  }
  let value: unknown
  try {
    value = JSON.parse(json)
  }
  catch {
    return null
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null
  }
  const fields = value as Record<string, unknown>
  const people = count(fields.p, 1, MAX_CARD_PEOPLE)
  const packages = count(fields.k, 1, MAX_CARD_PACKAGES)
  const thanked = count(fields.t, 0, MAX_CARD_PEOPLE)
  if (people === null || packages === null || thanked === null || thanked > people) {
    return null
  }
  if (fields.n !== undefined && !isGitHubLogin(fields.n)) {
    return null
  }
  const login = (fields.n as string | undefined) ?? null
  let accountId: number | null = null
  if (fields.a !== undefined) {
    accountId = count(fields.a, 1, Number.MAX_SAFE_INTEGER)
    if (accountId === null) {
      return null
    }
  }
  if ((login === null) !== (accountId === null)) {
    return null
  }
  if (fields.o !== undefined && !isRepoFullName(fields.o)) {
    return null
  }
  if (fields.r !== undefined && (!Array.isArray(fields.r) || fields.r.length > MAX_CARD_LOGINS || !fields.r.every(isGitHubLogin))) {
    return null
  }
  const thankedLogins = uniqueLogins((fields.r ?? []) as string[])
  if (thankedLogins.length !== (fields.r ?? []).length || thankedLogins.length > thanked || (login === null && thankedLogins.length > 0)) {
    return null
  }
  return {
    accountId,
    people,
    packages,
    thanked,
    login,
    thankedLogins,
    repo: (fields.o as string | undefined) ?? null,
  }
}
