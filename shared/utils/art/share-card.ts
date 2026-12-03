import type { Gift } from '../../types/gift'
import { giftDescription } from './description'
import { hashString } from './random'
import type { GiftImage } from './renderer'
import { TreeScene } from './scene'
import { artRenderer, siteTheme } from './style'

/** Size of a share image, in CSS pixels. */
export const SHARE_CARD = { width: 1200, height: 630 } as const

/** CSS pixels per pixel of the night scene, and the unit the gift tag is drawn in. */
const UNIT = 6
/** World pixels of the scene behind each pixel of the night sky. At most 4, or the stars go out. */
const SKY_STEP = 4
const COLUMNS = SHARE_CARD.width / UNIT
const ROWS = Math.ceil(SHARE_CARD.height / UNIT)
const SNOW_ROWS = 16

/**
 * Advance widths of the body face in bold, in hundredths of an em, for the
 * characters a GitHub login can hold. Anything else counts as the widest.
 */
const BOLD_ADVANCE: Record<string, number> = { '0': 66, '1': 44, '2': 58, '3': 60, '4': 63, '5': 60, '6': 63, '7': 57, '8': 62, '9': 57, 'a': 55, 'b': 60, 'c': 49, 'd': 60, 'e': 56, 'f': 38, 'g': 59, 'h': 57, 'i': 30, 'j': 29, 'k': 56, 'l': 31, 'm': 88, 'n': 57, 'o': 58, 'p': 60, 'q': 60, 'r': 39, 's': 51, 't': 38, 'u': 57, 'v': 55, 'w': 76, 'x': 56, 'y': 54, 'z': 51, 'A': 70, 'B': 64, 'C': 64, 'D': 69, 'E': 60, 'F': 57, 'G': 72, 'H': 70, 'I': 42, 'J': 56, 'K': 66, 'L': 55, 'M': 86, 'N': 72, 'O': 75, 'P': 63, 'Q': 76, 'R': 65, 'S': 61, 'T': 62, 'U': 69, 'V': 66, 'W': 89, 'X': 69, 'Y': 69, 'Z': 62, '-': 37 }
const WIDEST = 89
/** A generous average advance of the body face in prose, in ems, for estimating how many lines a sentence takes. */
const PROSE_ADVANCE = 0.52
const LINE_HEIGHT = 1.1

/** Width of `text` set in the body face in bold, in ems. */
export function boldWidth(text: string): number {
  let width = 0
  for (const c of text) width += BOLD_ADVANCE[c] ?? WIDEST
  return width / 100
}

/** A login set in the body face in bold, at `size` CSS pixels, broken into lines. */
export interface FittedLogin {
  size: number
  lines: string[]
}

/**
 * Where a login that does not fit on one line of `width` ems breaks: after the
 * last hyphen that leaves both lines fitting or, unless `hyphens` is set, as
 * late as fits.
 */
function breakLogin(login: string, width: number, hyphens = false): [string, string] | null {
  const chars = [...login]
  let fits = 0
  let hyphen = -1
  let used = 0
  for (let i = 0; i < chars.length; i++) {
    used += (BOLD_ADVANCE[chars[i]!] ?? WIDEST) / 100
    if (used > width) break
    fits = i + 1
    if (chars[i] === '-' && boldWidth(chars.slice(i + 1).join('')) <= width) hyphen = i + 1
  }
  if (hyphens && hyphen < 0) return null
  const at = hyphen > 0 ? hyphen : fits
  const rest = chars.slice(at).join('')
  return at > 0 && boldWidth(rest) <= width ? [chars.slice(0, at).join(''), rest] : null
}

/**
 * A login as large as fits `width` CSS pixels, up to `max`: on one line while
 * that allows at least `oneLine`, or else on two, and never below `min`. Two
 * lines break at a hyphen where that costs at most a fifth of the size.
 */
export function fitLogin(login: string, width: number, max: number, oneLine: number, min: number): FittedLogin {
  const one = Math.min(max, Math.floor(width / boldWidth(login)))
  if (one >= oneLine) return { size: one, lines: [login] }
  let size = max
  while (size > min && !breakLogin(login, width / size)) size--
  for (let smaller = size; smaller >= Math.max(min, size * 0.8); smaller--) {
    const lines = breakLogin(login, width / smaller, true)
    if (lines) return { size: smaller, lines }
  }
  return { size, lines: breakLogin(login, width / size) ?? [login] }
}

/** The night scene with no tree in it: sky, stars, hills and snow, one image pixel per {@link UNIT}. */
function nightImage(seed: number): GiftImage {
  const scene = new TreeScene([], [], artRenderer)
  const { layout } = scene
  const x = layout.bounds.maxX + SKY_STEP * (seed % 4096)
  const y = layout.groundY - 2 - (ROWS - SNOW_ROWS) * SKY_STEP
  return artRenderer.sceneImage(scene, { x, y, width: COLUMNS * SKY_STEP, height: ROWS * SKY_STEP }, SKY_STEP)
}

export interface GiftCard {
  unit: number
  /** The night scene, drawn at `unit` CSS pixels per image pixel. */
  night: GiftImage
  /** The gift's image and its top-left corner, drawn at a whole `scale`. */
  gift: { image: GiftImage, x: number, y: number, scale: number }
  /** The string an ornament hangs from, down from the top edge. */
  hanger: { x: number, height: number } | null
  /** The tag's box, centred on `middle` with an estimated `height`, and its padding at the notched end and the other. */
  tag: { x: number, width: number, middle: number, height: number, padStart: number, padEnd: number }
  /** The string from behind the gift to the tag's hole. */
  string: { x: number, y: number, width: number }
  /** Type sizes in CSS pixels. */
  label: number
  line: number
  to: FittedLogin
  /** The sender's login, or null for a gift from Santa. */
  from: FittedLogin | null
  santaScale: number
}

const GIFT_BOX = { present: { width: 420, height: 330 }, ornament: { width: 300, height: 330 } }
const GIFT_CENTRE = 300
const TAG = { x: 580, width: 580, top: 96, bottom: SHARE_CARD.height - 24 }
const LABEL = 44
const LINE = 30
/** The smallest size a long ornament message is set at to fit the tag. */
const MIN_LINE = 22
const GAP = 24

/** Where everything on a gift's share image goes. The same gift always gives the same image. */
export function giftCard(gift: Gift, tagLine: string): GiftCard {
  const image = artRenderer.giftImage(giftDescription(gift.id, gift.kind))
  const box = GIFT_BOX[gift.kind]
  const scale = Math.max(1, Math.min(Math.floor(box.width / image.width), Math.floor(box.height / image.height)))
  const width = image.width * scale
  const height = image.height * scale
  const ground = (ROWS - SNOW_ROWS) * UNIT
  const x = GIFT_CENTRE - Math.round(width / UNIT / 2) * UNIT
  const y = gift.kind === 'present' ? ground + UNIT - height : Math.round((ground / 2 - height / 2 + UNIT * 4) / UNIT) * UNIT

  const notch = siteTheme.tag.notch * UNIT
  const padStart = notch + UNIT * 10
  const padEnd = UNIT * 7
  const content = TAG.width - padStart - padEnd
  const to = fitLogin(gift.to.login, content, 64, 44, 25)
  const from = gift.anonymous ? null : fitLogin(gift.from.login, content, 44, 34, 25)
  const names = UNIT * 11 + LABEL * 2 + 12 + GAP * 2
    + to.lines.length * to.size * LINE_HEIGHT
    + (from ? from.lines.length * from.size * LINE_HEIGHT : LABEL * LINE_HEIGHT)
  const lineHeight = (size: number) => Math.ceil((tagLine.length * PROSE_ADVANCE * size) / content) * size * 1.3
  let line = LINE
  while (line > MIN_LINE && names + lineHeight(line) > TAG.bottom - TAG.top) line -= 2
  const tagHeight = names + lineHeight(line)
  const centre = y + height / 2
  const middle = Math.round(Math.min(TAG.bottom - tagHeight / 2, Math.max(TAG.top + tagHeight / 2, centre)) / UNIT) * UNIT
  const tucked = x + width - scale * 2

  return {
    unit: UNIT,
    night: nightImage(hashString(gift.id)),
    gift: { image, x, y, scale },
    hanger: gift.kind === 'ornament' ? { x: x + Math.round(width / 2 - UNIT / 2), height: y + scale } : null,
    tag: { x: TAG.x, width: TAG.width, middle, height: tagHeight, padStart, padEnd },
    string: { x: tucked, y: middle - UNIT / 2, width: TAG.x + notch + UNIT * 4 - tucked },
    label: LABEL,
    line,
    to,
    from,
    santaScale: 4,
  }
}

export interface HomeCard {
  unit: number
  scene: GiftImage
}

/** A sample tree on the night scene, filling the right of the home page's share image. */
export function homeCard(): HomeCard {
  const unit = 2
  const sample = (kind: string, i: number) => [0, 1, 2].map(k => hashString(`og-sample:${kind}:${i}:${k}`).toString(16).padStart(8, '0')).join('').slice(0, 20)
  const scene = new TreeScene(
    Array.from({ length: 60 }, (_, i) => sample('present', i)),
    Array.from({ length: 30 }, (_, i) => sample('ornament', i)),
    artRenderer,
    { newThisChristmas: 16 },
  )
  const { layout } = scene
  const columns = SHARE_CARD.width / unit
  const rows = Math.ceil(SHARE_CARD.height / unit)
  const bottom = layout.groundY + layout.pileDepth + 24
  const treeX = Math.round(columns * 0.76)
  return { unit, scene: artRenderer.sceneImage(scene, { x: -treeX, y: bottom - rows, width: columns, height: rows }, 1) }
}
