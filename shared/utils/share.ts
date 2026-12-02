import type { Gift } from '../types/gift'
import { giftRandom } from './art/random'
import { isBlueskyHandle, isXHandle } from './social'

export type SharePlatform = 'bluesky' | 'x'

/** The emoji that ends a public gift's greeting, one per gift, chosen from its ID. */
export const GREETING_EMOJI = ['🎄', '🎁', '🌟', '❄️', '⛄', '🔔', '🦌', '🕯️'] as const
/** The emoji that ends the greeting of a gift from Santa. */
export const SANTA_EMOJI = '🎅'

/** The greeting's emoji: always the same for one gift, so the server and the browser agree. */
export function greetingEmoji(gift: Gift): string {
  return gift.anonymous ? SANTA_EMOJI : giftRandom(gift.id, gift.kind, 'share-emoji').pick(GREETING_EMOJI)
}

/**
 * How the recipient is named in a draft for this platform: their handle there as a mention when
 * their GitHub profile lists one, or else their GitHub login, which mentions nobody.
 */
function recipientName(gift: Gift, platform: SharePlatform): string {
  const handle = platform === 'bluesky' ? gift.to.bluesky : gift.to.x
  const valid = platform === 'bluesky' ? isBlueskyHandle(handle) : isXHandle(handle)
  return valid ? `@${handle}` : gift.to.login
}

/**
 * The text of a share draft: a greeting to the recipient, then a blank line and the gift's page,
 * the only link in it. It never names the sender.
 */
export function shareDraft(gift: Gift, platform: SharePlatform, pageUrl: string): string {
  return `Merry Christmas ${recipientName(gift, platform)}! ${greetingEmoji(gift)}\n\n${pageUrl}`
}

/** The platform's compose link, prefilled with the draft. */
export function shareLink(gift: Gift, platform: SharePlatform, pageUrl: string): string {
  const text = encodeURIComponent(shareDraft(gift, platform, pageUrl))
  return platform === 'bluesky'
    ? `https://bsky.app/intent/compose?text=${text}`
    : `https://x.com/intent/post?text=${text}`
}
