import type { GiftKind } from '../../types/gift'
import { giftRandom } from './random'

/**
 * What a gift looks like, independent of any visual style. Every field is a
 * pure function of the gift's ID and kind. A renderer turns a description
 * into an image; the names of shapes, patterns and palette slots are the
 * vocabulary every renderer honours.
 */

export const PRESENT_SHAPES = ['cube', 'tall', 'wide', 'flat', 'tiny', 'hatbox'] as const
export const PAPER_PATTERNS = ['plain', 'stripes', 'bands', 'diagonal', 'dots', 'checks', 'zigzag', 'stars'] as const
/** Wrapping paper printed with small code glyphs. About one present in six gets one. */
export const CODE_PATTERNS = ['braces', 'brackets', 'semicolons', 'arrows', 'angles', 'hashes', 'asterisks'] as const
export const PRESENT_PATTERNS = [...PAPER_PATTERNS, ...CODE_PATTERNS] as const
export const CODE_PATTERN_SHARE = 1 / 6
export const PRESENT_RIBBONS = ['cross', 'vertical', 'horizontal', 'none'] as const
export const PRESENT_BOWS = ['loops', 'rosette', 'star', 'tails', 'sprig', 'none'] as const

export const ORNAMENT_SHAPES = ['bauble', 'oval', 'drop', 'star', 'bell', 'heart', 'icicle'] as const
export const ORNAMENT_PATTERNS = ['plain', 'band', 'dots', 'stripes', 'zigzag'] as const
export const ORNAMENT_CAPS = ['gold', 'silver'] as const

/**
 * Palette slots. Each name stands for a colour family (`holly` is red,
 * `pine` is green) that a renderer maps to its own colours.
 */
export const PRESENT_PALETTE_SLOTS = ['holly', 'pine', 'midnight', 'plum', 'lagoon', 'candy', 'kraft', 'gilt', 'rose', 'coal', 'sky', 'ember'] as const
/** Ornaments hang on green branches, so no ornament slot is green. */
export const ORNAMENT_PALETTE_SLOTS = ['holly', 'midnight', 'plum', 'lagoon', 'frost', 'gilt', 'rose', 'ember', 'sky', 'copper'] as const

export type PresentShape = typeof PRESENT_SHAPES[number]
export type PresentPattern = typeof PRESENT_PATTERNS[number]
export type PresentRibbon = typeof PRESENT_RIBBONS[number]
export type PresentBow = typeof PRESENT_BOWS[number]
export type OrnamentShape = typeof ORNAMENT_SHAPES[number]
export type OrnamentPattern = typeof ORNAMENT_PATTERNS[number]
export type OrnamentCap = typeof ORNAMENT_CAPS[number]
export type PaletteSlot = typeof PRESENT_PALETTE_SLOTS[number] | typeof ORNAMENT_PALETTE_SLOTS[number]
export type SizeClass = 'small' | 'medium' | 'large'

export interface PresentDescription {
  kind: 'present'
  shape: PresentShape
  pattern: PresentPattern
  palette: typeof PRESENT_PALETTE_SLOTS[number]
  ribbon: PresentRibbon
  bow: PresentBow
  /** A separate lid line across the front. */
  lid: boolean
  size: SizeClass
  /** Where the box falls within its shape's range of widths and heights, from 0 to 1. */
  width: number
  height: number
}

export interface OrnamentDescription {
  kind: 'ornament'
  shape: OrnamentShape
  pattern: OrnamentPattern
  palette: typeof ORNAMENT_PALETTE_SLOTS[number]
  cap: OrnamentCap
  size: Exclude<SizeClass, 'medium'>
}

export type GiftDescription = PresentDescription | OrnamentDescription

const SHAPE_SIZE: Record<PresentShape, SizeClass> = {
  cube: 'medium',
  tall: 'large',
  wide: 'large',
  flat: 'medium',
  tiny: 'small',
  hatbox: 'medium',
}

export function describePresent(id: string): PresentDescription {
  const random = giftRandom(id, 'present', 'traits')
  const shape = random.pick(PRESENT_SHAPES)
  const pattern = random.chance(CODE_PATTERN_SHARE) ? random.pick(CODE_PATTERNS) : random.pick(PAPER_PATTERNS)
  const palette = random.pick(PRESENT_PALETTE_SLOTS)
  let ribbon = random.pick(PRESENT_RIBBONS)
  let bow = random.pick(PRESENT_BOWS)
  if (shape === 'hatbox' && ribbon !== 'none') ribbon = 'vertical'
  if (ribbon === 'none' && bow !== 'sprig' && bow !== 'star') bow = random.chance(0.5) ? 'sprig' : 'star'
  return {
    kind: 'present',
    shape,
    pattern,
    palette,
    ribbon,
    bow,
    lid: shape !== 'hatbox' && shape !== 'flat' && random.chance(0.4),
    size: SHAPE_SIZE[shape],
    width: random.next(),
    height: random.next(),
  }
}

export function describeOrnament(id: string): OrnamentDescription {
  const random = giftRandom(id, 'ornament', 'traits')
  const shape = random.pick(ORNAMENT_SHAPES)
  return {
    kind: 'ornament',
    shape,
    pattern: shape === 'star' || shape === 'icicle' ? random.pick(['plain', 'band'] as const) : random.pick(ORNAMENT_PATTERNS),
    palette: shape === 'icicle' ? random.pick(['frost', 'sky', 'midnight'] as const) : random.pick(ORNAMENT_PALETTE_SLOTS),
    cap: random.pick(ORNAMENT_CAPS),
    size: random.chance(0.35) ? 'large' : 'small',
  }
}

export function giftDescription(id: string, kind: GiftKind): GiftDescription {
  return kind === 'present' ? describePresent(id) : describeOrnament(id)
}

/** Stable key for descriptions that a renderer draws identically. */
export function descriptionKey(d: GiftDescription): string {
  return d.kind === 'present'
    ? `p:${d.shape}:${d.pattern}:${d.palette}:${d.ribbon}:${d.bow}:${d.lid ? 1 : 0}:${d.width.toFixed(3)}:${d.height.toFixed(3)}`
    : `o:${d.shape}:${d.pattern}:${d.palette}:${d.cap}:${d.size}`
}

const COLOUR_WORDS: Record<PaletteSlot, string> = {
  holly: 'red',
  pine: 'green',
  midnight: 'blue',
  plum: 'purple',
  lagoon: 'teal',
  candy: 'white',
  kraft: 'brown paper',
  gilt: 'gold',
  rose: 'pink',
  coal: 'charcoal',
  sky: 'pale blue',
  ember: 'orange',
  frost: 'frosted white',
  copper: 'copper',
}

const PRESENT_SHAPE_WORDS: Record<PresentShape, string> = {
  cube: 'square',
  tall: 'tall',
  wide: 'wide',
  flat: 'flat',
  tiny: 'small',
  hatbox: 'round',
}

const PATTERN_WORDS: Record<string, string> = {
  stripes: 'stripes',
  bands: 'bands',
  diagonal: 'diagonal stripes',
  dots: 'dots',
  checks: 'checks',
  zigzag: 'zigzags',
  stars: 'stars',
  band: 'a band',
  braces: 'curly braces',
  brackets: 'square brackets',
  semicolons: 'semicolons',
  arrows: 'arrows',
  angles: 'angle brackets',
  hashes: 'hash signs',
  asterisks: 'asterisks',
}

const BOW_WORDS: Record<PresentBow, string> = {
  loops: 'a looped bow',
  rosette: 'a rosette',
  star: 'a gold star',
  tails: 'a knotted bow',
  sprig: 'a sprig of holly',
  none: '',
}

/** Plain-language description of a gift's appearance, for alternative text. */
export function describeGiftInWords(d: GiftDescription): string {
  const colour = COLOUR_WORDS[d.palette]
  const printed = (CODE_PATTERNS as readonly string[]).includes(d.pattern)
  const pattern = d.pattern === 'plain' ? '' : ` ${printed ? 'printed with' : 'with'} ${PATTERN_WORDS[d.pattern]}`
  if (d.kind === 'present') {
    const shape = d.shape === 'hatbox' ? 'round hatbox' : `${PRESENT_SHAPE_WORDS[d.shape]} present`
    const extras = [
      d.ribbon === 'none' ? '' : `${d.ribbon === 'cross' ? 'a crossed' : `a ${d.ribbon}`} ribbon`,
      BOW_WORDS[d.bow],
    ].filter(Boolean)
    const tail = extras.length ? `, ${extras.join(' and ')}` : ''
    return `A ${shape} in ${colour} wrapping${pattern}${tail}`
  }
  const shape = d.shape === 'bauble' ? 'round bauble' : d.shape === 'oval' ? 'oval bauble' : d.shape === 'drop' ? 'teardrop bauble' : d.shape
  const capped = d.shape !== 'star' && d.shape !== 'heart' && d.shape !== 'icicle'
  return `A ${colour} ${shape} ornament${pattern}${capped ? `, with a ${d.cap} cap` : ''}`
}
