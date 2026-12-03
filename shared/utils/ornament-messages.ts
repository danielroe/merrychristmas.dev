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

/** Characters that render as nothing or as blank space, though Unicode counts some of them as letters. */
const BLANK = new Set([0x115F, 0x1160, 0x3164, 0xFFA0, 0x2800])

function withoutBlanks(text: string): string {
  return [...text].filter((character) => {
    const point = character.codePointAt(0)!
    return !BLANK.has(point) && !(point >= 0xE0100 && point <= 0xE01EF)
  }).join('')
}

/** Format characters, apart from a joiner inside an emoji sequence and a non-joiner between letters. */
const FORMAT = /(?![\u200C\u200D])\p{Cf}|(?<!\p{Extended_Pictographic}|\p{Emoji_Modifier}|\uFE0F)\u200D|\u200D(?!\p{Extended_Pictographic})|(?<![\p{L}\p{M}])\u200C|\u200C(?!\p{L})/gu

/**
 * A message of the sender's own with invisible, blank and control characters removed, at most two
 * combining marks on each character, and its spacing collapsed.
 */
export function normaliseCustomMessage(text: string): string {
  return withoutBlanks(text.normalize('NFKC'))
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(FORMAT, '')
    .replace(/(\p{M}{2})\p{M}+/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Why a normalised message of the sender's own cannot be used, or null when it can be checked. */
export function customMessageProblem(text: string): string | null {
  if ([...text].length > CUSTOM_MESSAGE_MAX_LENGTH) {
    return `Keep your message to ${CUSTOM_MESSAGE_MAX_LENGTH} characters.`
  }
  if (!/\p{L}/u.test(withoutBlanks(text))) {
    return 'Write a message for the ornament.'
  }
  const bare = text.normalize('NFD').replace(/[\u200C\p{M}]/gu, '').replace(/[\u3002\uFF61\u30FB]/g, '.')
  if (LINK.test(bare)) {
    return 'Messages cannot include links.'
  }
  if (/(?:^|\W)@\w/.test(bare)) {
    return 'Messages cannot mention other accounts.'
  }
  return null
}
