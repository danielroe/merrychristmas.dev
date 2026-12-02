import { createError, useRuntimeConfig } from 'nuxt/server'
import type { GiftKind } from '../../shared/types/gift'

export const MIN_GIFT_ID_SECRET_LENGTH = 32

const encoder = new TextEncoder()
const keys = new Map<string, Promise<CryptoKey>>()

function hmacKey(secret: string): Promise<CryptoKey> {
  let key = keys.get(secret)
  if (!key) {
    key = crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    keys.set(secret, key)
  }
  return key
}

async function hmacHex(secret: string, message: string, bytes: number): Promise<string> {
  const signature = await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(message))
  return [...new Uint8Array(signature, 0, bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * `HMAC-SHA256(secret, "source:" + kind + ":" + sourceKey)` in hex. Stored, unique, so there is one
 * gift per source whatever its mode, without storing the source key itself.
 */
export function createSourceHash(secret: string, kind: GiftKind, sourceKey: string): Promise<string> {
  return hmacHex(secret, `source:${kind}:${sourceKey}`, 32)
}

/**
 * A gift's ID, as the first 20 hex characters of `HMAC-SHA256(secret, "gift:" + kind + ":open:" +
 * sourceHash)` for an open gift, and of `HMAC-SHA256(secret, "gift:" + kind + ":anonymous:" +
 * anonymousNonce + ":" + sourceHash)` for an anonymous one. An open gift's ID is always the same.
 * An anonymous gift's nonce is drawn afresh each time it becomes anonymous, so its ID cannot be tied
 * to its open ID or to any earlier anonymous one.
 */
export function createGiftId(secret: string, kind: GiftKind, sourceHash: string, anonymousNonce: string | null): Promise<string> {
  return hmacHex(secret, anonymousNonce === null ? `gift:${kind}:open:${sourceHash}` : `gift:${kind}:anonymous:${anonymousNonce}:${sourceHash}`, 10)
}

/**
 * `HMAC-SHA256(secret, "total:present:" + sourceKey)` in hex. Marks a sponsorship as added to the
 * totals, and cannot be matched to its gift's source hash without the secret.
 */
export function createTotalsHash(secret: string, sourceKey: string): Promise<string> {
  return hmacHex(secret, `total:present:${sourceKey}`, 32)
}

/** `HMAC-SHA256(secret, "declined:" + sourceHash)` in hex. Marks a gift's source as removed by its recipient. */
export function createDeclinedHash(secret: string, sourceHash: string): Promise<string> {
  return hmacHex(secret, `declined:${sourceHash}`, 32)
}

/** `HMAC-SHA256(secret, "declined-sender:" + senderId)` in hex. Finds the gifts a sender had removed. */
export function createDeclinedSenderHash(secret: string, senderId: number): Promise<string> {
  return hmacHex(secret, `declined-sender:${senderId}`, 32)
}

/** A present's source key is the sponsorship's node ID. */
export function presentSourceKey(sponsorshipNodeId: string): string {
  return sponsorshipNodeId
}

/** An ornament's source key is its sender's and recipient's GitHub account IDs. */
export function ornamentSourceKey(senderId: number, recipientId: number): string {
  return `${senderId}:${recipientId}`
}

let generatedSecret: string | undefined

/**
 * The secret gift IDs are keyed with. Development generates a throwaway one for the process.
 *
 * @throws a `500` outside development when the secret is unset or too short.
 */
export function resolveGiftIdSecret(configured: unknown, dev: boolean): string {
  if (typeof configured === 'string' && configured.length >= MIN_GIFT_ID_SECRET_LENGTH) {
    return configured
  }
  const state = typeof configured === 'string' && configured.length > 0 ? `${configured.length} characters long` : 'not set'
  if (!dev) {
    throw createError({
      status: 500,
      message: `\`NUXT_GIFT_ID_SECRET\` is ${state}. Set it to at least ${MIN_GIFT_ID_SECRET_LENGTH} characters, for example with \`openssl rand -base64 32\`.`,
    })
  }
  if (!generatedSecret) {
    generatedSecret = [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, '0')).join('')
    console.warn(`[gift-id] \`NUXT_GIFT_ID_SECRET\` is ${state}, so a throwaway secret is used for this process.`)
  }
  return generatedSecret
}

export function useGiftIdSecret(): string {
  return resolveGiftIdSecret(useRuntimeConfig().giftIdSecret, import.meta.dev)
}
