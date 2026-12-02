const HOUR = 60 * 60 * 1000

/** An anonymous gift becomes public after a delay drawn uniformly between these bounds. */
export const ANONYMOUS_PUBLISH_DELAY_MIN = HOUR
export const ANONYMOUS_PUBLISH_DELAY_MAX = 6 * HOUR

/** A uniform number in [0, 1) from the platform's cryptographic random source. */
export function cryptoRandom(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32
}

/** The clock and random source gift changes use, injectable for tests. */
export interface PublishContext {
  now: () => Date
  random: () => number
  /** The nonce for a gift that becomes anonymous. Defaults to 128 cryptographically random bits. */
  nonce?: () => string
}

export const defaultPublishContext: PublishContext = { now: () => new Date(), random: cryptoRandom }

/** A fresh 128-bit nonce in hex for a gift that becomes anonymous. */
export function anonymousNonce(context: PublishContext): string {
  return context.nonce?.() ?? [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

/** When a gift placed or switched now becomes public: at once when open, after a random delay when anonymous. */
export function publishAt(anonymous: boolean, context: PublishContext): Date {
  const now = context.now()
  if (!anonymous) {
    return now
  }
  const delay = ANONYMOUS_PUBLISH_DELAY_MIN + context.random() * (ANONYMOUS_PUBLISH_DELAY_MAX - ANONYMOUS_PUBLISH_DELAY_MIN)
  return new Date(now.getTime() + delay)
}
