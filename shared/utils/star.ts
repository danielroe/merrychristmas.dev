import type { GiftParty } from '../types/gift'
import { hashString } from './art/random'

const DAY_MS = 24 * 60 * 60 * 1000

/** How many days a recipient's first gift keeps them more likely to get the star. */
export const STAR_NEWCOMER_DAYS = 7

/** How much more likely a recipient whose first gift is recent is to get the star. */
export const STAR_NEWCOMER_WEIGHT = 4

/** The brightest the star's glow gets. */
export const STAR_GLOW_MAX = 5

/** Everyone who had a public gift before the day, as the star's draw needs them. */
export interface StarCandidate {
  /** A stable key for the recipient, such as their GitHub account ID. */
  key: string
  party: GiftParty
  /** When the recipient's first gift became public. */
  firstAt: Date
}

/**
 * The start of the UTC day `now` falls on. The star is drawn from the gifts public before it, so it
 * stays on one person for the whole day.
 */
export function getStarDay(now: Date): Date {
  return new Date(Math.floor(now.getTime() / DAY_MS) * DAY_MS)
}

/**
 * Draws the recipient the star shines for on `day`. Every recipient has the same chance, however
 * many gifts they have, except that one whose first gift became public in the week before is
 * `STAR_NEWCOMER_WEIGHT` times as likely. The draw is seeded by the day, so it is the same on
 * every request.
 */
export function pickStar(candidates: StarCandidate[], day: Date): GiftParty | null {
  const dayKey = day.toISOString().slice(0, 10)
  const newcomersFrom = day.getTime() - STAR_NEWCOMER_DAYS * DAY_MS
  let best: { party: GiftParty, score: number } | null = null
  for (const candidate of candidates) {
    const weight = candidate.firstAt.getTime() >= newcomersFrom ? STAR_NEWCOMER_WEIGHT : 1
    // A weighted draw without replacement (Efraimidis and Spirakis): the lowest score wins.
    const score = -Math.log(uniformOf(`${dayKey}:${candidate.key}`)) / weight
    if (!best || score < best.score) best = { party: candidate.party, score }
  }
  return best?.party ?? null
}

/** How bright the star glows, from 0 to `STAR_GLOW_MAX`, one step for each doubling of the gifts. */
export function getStarGlow(presents: number, ornaments: number): number {
  const gifts = Math.max(0, presents + ornaments)
  return Math.min(STAR_GLOW_MAX, Math.floor(Math.log2(1 + gifts / 10)))
}

/** A number in (0, 1] from a string, the same every time. */
function uniformOf(input: string): number {
  return (hashString(input) + 1) / 2 ** 32
}
