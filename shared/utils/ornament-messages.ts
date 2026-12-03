export const ORNAMENT_MESSAGES = {
  thanks: 'Thank you for your work.',
  depend: 'I depend on your work every day.',
  time: 'Thank you for the time you give to open source.',
  unstuck: 'Your work got me unstuck this year.',
  merry: 'Merry Christmas, and thank you.',
} as const

export type OrnamentMessageKey = keyof typeof ORNAMENT_MESSAGES

export function isOrnamentMessageKey(value: string): value is OrnamentMessageKey {
  return Object.hasOwn(ORNAMENT_MESSAGES, value)
}

/** The preset an ornament with its own message shows while that message is not shown. */
export const CUSTOM_MESSAGE_FALLBACK: OrnamentMessageKey = 'thanks'

/** The longest message of their own a sender may write, in characters. */
export const CUSTOM_MESSAGE_MAX_LENGTH = 100

const LINK = /:\/\/|\bwww\.|\b[a-z\d-]+(?:\.[a-z\d-]+)+\/|\b[a-z\d-]+\.(?:com|net|org|io|dev|app|ai|to|be|gl|tv|fm|cc|us|uk|de|eu|gd|im|ws|xyz|me|co|ly|gg|sh|so|link|info|biz|site|online|top|club|shop|store|live|page|blog|click|lol|ru|cn|tk)\b/i

/** A message of the sender's own with invisible and control characters removed, and its spacing collapsed. */
export function normaliseCustomMessage(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/\p{Cf}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Why a normalised message of the sender's own cannot be used, or null when it can be checked. */
export function customMessageProblem(text: string): string | null {
  if ([...text].length > CUSTOM_MESSAGE_MAX_LENGTH) {
    return `Keep your message to ${CUSTOM_MESSAGE_MAX_LENGTH} characters.`
  }
  if (!/\p{L}/u.test(text)) {
    return 'Write a message for the ornament.'
  }
  if (LINK.test(text.replace(/[\u3002\uFF61\u30FB]/g, '.'))) {
    return 'Messages cannot include links.'
  }
  if (/(?:^|\W)@\w/.test(text)) {
    return 'Messages cannot mention other accounts.'
  }
  return null
}
