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
