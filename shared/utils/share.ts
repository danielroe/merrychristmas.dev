import type { Gift, GiftParty } from '../types/gift'
import type { ResultCard } from './result-card'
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

function composeLink(platform: SharePlatform, draft: string): string {
  const text = encodeURIComponent(draft)
  return platform === 'bluesky'
    ? `https://bsky.app/intent/compose?text=${text}`
    : `https://x.com/intent/post?text=${text}`
}

/** The platform's compose link, prefilled with the draft. */
export function shareLink(gift: Gift, platform: SharePlatform, pageUrl: string): string {
  return composeLink(platform, shareDraft(gift, platform, pageUrl))
}

/**
 * The text of a recipient page's share draft. The recipient sharing their own page speaks in the
 * first person; anyone else names the recipient, so the wording reads for whoever shares it.
 */
export function recipientShareDraft(login: string | null, pageUrl: string): string {
  return `Look what’s under the tree for ${login ?? 'me'} this Christmas 🎄\n\n${pageUrl}`
}

/** The platform's compose link for a recipient page, prefilled with the draft. */
export function recipientShareLink(login: string | null, platform: SharePlatform, pageUrl: string): string {
  return composeLink(platform, recipientShareDraft(login, pageUrl))
}

/** The text of a draft sharing a sender's presents page: what they put under the tree, then a blank line and the page. It mentions nobody. */
export function presentsDraft(sender: GiftParty, total: number, pageUrl: string, ornaments = 0): string {
  return `${sender.login} ${senderGiftsLine(total, ornaments)} for the people behind open source. ${total ? '🎁' : '🎄'}\n\n${pageUrl}`
}

/**
 * What a sender has given, as their page and its share draft say it after the login: "has put 3
 * presents and 2 ornaments under the tree", or "has hung 2 ornaments on the tree" with no presents.
 */
export function senderGiftsLine(presents: number, ornaments: number): string {
  const ornamentCount = `${ornaments} ${ornaments === 1 ? 'ornament' : 'ornaments'}`
  if (presents === 0) return `has hung ${ornamentCount} on the tree`
  const presentCount = `${presents} ${presents === 1 ? 'present' : 'presents'}`
  return `has put ${ornaments ? `${presentCount} and ${ornamentCount}` : presentCount} under the tree`
}

/** The platform's compose link, prefilled with the draft for a sender's presents page. */
export function presentsShareLink(sender: GiftParty, total: number, platform: SharePlatform, pageUrl: string, ornaments = 0): string {
  return composeLink(platform, presentsDraft(sender, total, pageUrl, ornaments))
}

/**
 * The text of a draft sharing a scan card: the people behind what was scanned, what was thanked of
 * them, then the card's page, the only link in it.
 */
export function resultDraft(card: Pick<ResultCard, 'people' | 'repo' | 'thanked'>, pageUrl: string): string {
  const people = `${card.people.toLocaleString('en-GB')} ${card.people === 1 ? 'person' : 'people'}`
  const verb = card.people === 1 ? 'stands' : 'stand'
  const thanks = card.thanked > 0 ? `I’ve thanked ${card.thanked.toLocaleString('en-GB')} of them this Christmas.` : 'Merry Christmas!'
  return `${people} ${verb} behind ${card.repo ?? 'my dependencies'}. ${thanks} 🎄\n\n${pageUrl}`
}

/** The platform's compose link, prefilled with the draft for a scan card. */
export function resultShareLink(card: Pick<ResultCard, 'people' | 'repo' | 'thanked'>, platform: SharePlatform, pageUrl: string): string {
  return composeLink(platform, resultDraft(card, pageUrl))
}
