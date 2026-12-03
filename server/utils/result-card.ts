import { deriveSecret } from 'nuxt/server'
import type { ResultCard, SignedResultCard } from '../../shared/utils/result-card'
import { decodeResultCard, encodeResultCard, RESULT_CARD_TOKEN, SIGNATURE_SEPARATOR } from '../../shared/utils/result-card'
import type { Database } from './database'
import { publicGiftLogins } from './gifts'

/** The key cards are derived with, separate from every other use of the app secret. */
const SECRET_PURPOSE = 'merrychristmas.dev:result-card'
/** Bytes of the HMAC kept in a signature, which reach 22 base64url characters. */
const SIGNATURE_BYTES = 16

const encoder = new TextEncoder()

function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

async function signature(payload: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const digest = await crypto.subtle.sign('HMAC', key, encoder.encode(`card:${payload}`))
  return toBase64Url(new Uint8Array(digest).subarray(0, SIGNATURE_BYTES))
}

function sameSignature(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false
  }
  let difference = 0
  for (let i = 0; i < a.length; i++) {
    difference |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return difference === 0
}

/** A card as its link's path segment, signed so none of its numbers can be edited. */
export async function signResultCard(card: SignedResultCard, secret: string): Promise<string> {
  const payload = encodeResultCard(card)
  return `${payload}${SIGNATURE_SEPARATOR}${await signature(payload, secret)}`
}

/** The card a token holds, or `null` when the token is malformed, mis-signed or holds no card. */
export async function readResultCard(token: string, secret: string): Promise<SignedResultCard | null> {
  if (!RESULT_CARD_TOKEN.test(token)) {
    return null
  }
  const at = token.lastIndexOf(SIGNATURE_SEPARATOR)
  const payload = token.slice(0, at)
  if (!sameSignature(token.slice(at + 1), await signature(payload, secret))) {
    return null
  }
  return decodeResultCard(payload)
}

/**
 * The card as the site shows it now. When it names its account, the people it lists are checked
 * against that account's public gifts again, so a gift that was removed, declined, opted out of or
 * switched to anonymous takes its person off the card at once, on the page, through the API and in
 * the share image. A card that names nobody lists nobody, so there is nothing to check.
 *
 * The thanked count is the one the card was signed with. It never counted an anonymous gift, so a
 * gift that turns anonymous later leaves the count standing rather than pointing at anyone.
 */
export async function currentResultCard(db: Database, card: SignedResultCard, now = new Date()): Promise<ResultCard> {
  const { accountId, people, packages, thanked, login, thankedLogins, repo } = card
  return {
    people,
    packages,
    thanked,
    login,
    thankedLogins: accountId === null ? [] : await publicGiftLogins(db, accountId, thankedLogins, now),
    repo,
  }
}

/**
 * The key cards are signed with, derived from `NUXT_APP_SECRET` for this purpose alone.
 *
 * @throws a `500` outside development when the app secret is unset or too short.
 */
export function resultCardSecret(): Promise<string> {
  return deriveSecret(SECRET_PURPOSE)
}
