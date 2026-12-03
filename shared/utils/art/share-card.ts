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
function nightImage(seed: number, clear?: { x: number, y: number, width: number, height: number }): GiftImage {
  const scene = new TreeScene([], [], artRenderer)
  const { layout } = scene
  const x = layout.bounds.maxX + SKY_STEP * (seed % 4096)
  const y = layout.groundY - 2 - (ROWS - SNOW_ROWS) * SKY_STEP
  const world = clear && {
    x: x + (clear.x / UNIT) * SKY_STEP,
    y: y + (clear.y / UNIT) * SKY_STEP,
    width: (clear.width / UNIT) * SKY_STEP,
    height: (clear.height / UNIT) * SKY_STEP,
  }
  return artRenderer.sceneImage(scene, { x, y, width: COLUMNS * SKY_STEP, height: ROWS * SKY_STEP }, SKY_STEP, world ?? undefined)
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

export interface PersonCard {
  unit: number
  /** The night scene, drawn at `unit` CSS pixels per image pixel. */
  night: GiftImage
  /** The piled presents and the hanging ornaments, in the order to draw them. */
  gifts: PiledPresent[]
  /** The string an ornament hangs from, down from the garland. */
  hangers: { x: number, y: number, height: number }[]
  /** The garland ornaments hang from, when the recipient has any. */
  garland: { x: number, y: number, width: number } | null
  /** The tag's box, centred on `middle`, and its padding at the notched end and the other. */
  tag: { x: number, width: number, middle: number, height: number, padStart: number, padEnd: number }
  /** Type sizes in CSS pixels. */
  label: number
  count: number
  to: FittedLogin
}

const RECIPIENT_TAG = { x: 700, width: 440, middle: 300, height: 430 }
/** Where a recipient's presents are heaped, and the top of the room they may fill. */
const RECIPIENT_PILE = { centre: 340, width: 640, top: 168 }
/** The most presents and ornaments a recipient's share image shows. */
const MAX_RECIPIENT_PRESENTS = 12
const MAX_RECIPIENT_ORNAMENTS = 5
const HANG_SCALE = 3
/** The garland ornaments hang from: `gap` CSS pixels apart, centred over the pile. */
const GARLAND = { centre: 340, y: 54, gap: 112 }

/** A person's page share image: a pile of their presents, their ornaments on a garland, and their tag. */
export function personCard(login: string, items: Gift[]): PersonCard {
  const ground = (ROWS - SNOW_ROWS) * UNIT + UNIT
  const presents = items.filter(gift => gift.kind === 'present').slice(0, MAX_RECIPIENT_PRESENTS)
  const ornaments = items.filter(gift => gift.kind === 'ornament').slice(0, MAX_RECIPIENT_ORNAMENTS)
  const gifts = pile(
    presents.map(gift => artRenderer.giftImage(giftDescription(gift.id, 'present'))),
    presents.map(gift => gift.id),
    { centre: RECIPIENT_PILE.centre, ground, room: { width: RECIPIENT_PILE.width, height: ground - RECIPIENT_PILE.top } },
  )

  const run = (ornaments.length - 1) * GARLAND.gap
  const start = GARLAND.centre - run / 2
  const hangers: PersonCard['hangers'] = []
  ornaments.forEach((gift, i) => {
    const image = artRenderer.giftImage(giftDescription(gift.id, 'ornament'))
    const width = image.width * HANG_SCALE
    const x = Math.round((start + i * GARLAND.gap - width / 2) / UNIT) * UNIT
    const y = Math.round((GARLAND.y + UNIT * 5 + (i % 2) * UNIT * 4) / UNIT) * UNIT
    gifts.push({ id: gift.id, image, x, y, scale: HANG_SCALE })
    hangers.push({ x: x + Math.round(width / 2 - UNIT / 2), y: GARLAND.y, height: y - GARLAND.y })
  })

  const notch = siteTheme.tag.notch * UNIT
  const padStart = notch + UNIT * 10
  const padEnd = UNIT * 7
  const content = RECIPIENT_TAG.width - padStart - padEnd
  return {
    unit: UNIT,
    night: nightImage(hashString(login)),
    gifts,
    hangers,
    garland: ornaments.length > 0
      ? { x: Math.round((start - UNIT * 10) / UNIT) * UNIT, y: GARLAND.y, width: Math.round((run + UNIT * 20) / UNIT) * UNIT }
      : null,
    tag: { ...RECIPIENT_TAG, padStart, padEnd },
    label: 40,
    count: 34,
    to: fitLogin(login, content, 56, 40, 24),
  }
}

/** A sample tree on the night scene, drawn at the size of a share image. */
export interface SceneCard {
  unit: number
  scene: GiftImage
}

function sampleCard(seed: string): SceneCard {
  const unit = 2
  const sample = (kind: string, i: number) => [0, 1, 2].map(k => hashString(`${seed}:${kind}:${i}:${k}`).toString(16).padStart(8, '0')).join('').slice(0, 20)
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

/** A sample tree on the night scene, filling the right of the home page's share image. */
export function homeCard(): SceneCard {
  return sampleCard('og-sample')
}

/** The same scene as the home page's card, with a sample tree of its own for a scan result's card. */
export function resultCard(seed: string): SceneCard {
  return sampleCard(`og-result:${seed}`)
}

export interface PresentsCard {
  unit: number
  night: GiftImage
  /** The presents in the pile, in the order to draw them. */
  presents: PiledPresent[]
  /** The sender's login, set to fit the text column. */
  login: FittedLogin
  /** The text column in CSS pixels: where the text starts, the width it is set to, and the room it takes. */
  text: { x: number, y: number, width: number, height: number }
  label: number
  line: number
}

/** The most presents a share image piles up. A sender with more shows this many. */
export const MAX_PILE_PRESENTS = 30
const PILE = { centre: 840, width: 600, top: 104 }
const PILE_TEXT = { x: 64, width: 456, top: 120 }
/** Gaps the image leaves below the label and between the login and the line, in CSS pixels. */
const PILE_TEXT_GAPS = { login: 12, line: 24 }
/** Room for the line at three rows, the most the sentence takes. */
const PILE_TEXT_LINE_ROWS = 3
/** Pixels of a present's base that sink into the row in front of it, in image pixels. */
const SINK = 4
/** Share of its width a present is packed under the one to its right. */
const OVERLAP = 0.45
/** How far a present falls out of line with the rest of its row, in image pixels. */
const JITTER = 1
/** How far a row can sit off the middle of the pile, in image pixels. */
const SHIFT = 3
/** The largest a present is drawn, in CSS pixels per image pixel. */
const MAX_SCALE = 20

interface PlacedPresent {
  id: string
  image: GiftImage
  left: number
  top: number
  width: number
  height: number
}

/** A present in a share image's pile, at its top-left corner and whole `scale`, in CSS pixels. */
export interface PiledPresent {
  id: string
  image: GiftImage
  x: number
  y: number
  scale: number
}

/** Row lengths of a pile of `count` presents in `rows` rows, each shorter than the one below: the weight of a row falls off with its height. */
function rowLengths(count: number, rows: number): number[] {
  const weights = (rows * (rows + 1)) / 2
  const exact = Array.from({ length: rows }, (_, i) => (count * (rows - i)) / weights)
  const lengths = exact.map(Math.floor)
  const byRemainder = exact.map((value, i) => ({ i, remainder: value - Math.floor(value) })).sort((a, b) => b.remainder - a.remainder || a.i - b.i)
  let spare = count - lengths.reduce((sum, length) => sum + length, 0)
  for (const { i } of byRemainder) {
    if (spare-- <= 0) break
    lengths[i]!++
  }
  return lengths.filter(length => length > 0)
}

/** How far two presents' images overlap horizontally, in image pixels. */
function across(a: { left: number, width: number }, b: { left: number, width: number }): number {
  return Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left)
}

/**
 * The presents heaped in `rows` rows, relative to the pile's middle and the ground, in image pixels:
 * the widest go in the bottom row, each row sits packed shoulder to shoulder on the one below, and
 * the row in front covers the bases of the presents resting on it, so the rows come out back to
 * front.
 */
function heap(images: GiftImage[], ids: readonly string[], rows: number): { placed: PlacedPresent[], left: number, right: number, top: number } {
  const order = images
    .map((image, i) => ({ id: ids[i]!, image }))
    .sort((a, b) => b.image.width - a.image.width || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const layers: PlacedPresent[][] = []
  let below: PlacedPresent[] = []
  let offset = 0
  for (const length of rowLengths(order.length, rows)) {
    const sizes = order.slice(offset, offset + length).map(({ id, image }) => ({ id, image, left: 0, width: image.width, height: image.height }))
    let pack = 0
    for (const size of sizes) {
      size.left = pack + (hashString(size.id, 7) % 3 - 1) * JITTER
      pack += size.width - Math.round(size.width * OVERLAP)
    }
    const start = Math.min(...sizes.map(size => size.left))
    const end = Math.max(...sizes.map(size => size.left + size.width))
    const shift = (hashString(sizes[0]!.id, 13) % (SHIFT * 2 + 1) - SHIFT) - Math.round((start + end) / 2)
    const layer = sizes.map((size) => {
      const x = size.left + shift
      const box = { left: x, width: size.width }
      const under = below
        .filter(other => across(box, other) > 1)
        .sort((a, b) => a.top - b.top)
      const support = under[hashString(size.id, 11) % Math.min(2, under.length)]
      const base = support ? support.top + SINK + hashString(size.id, 17) % 3 : 0
      return { id: size.id, image: size.image, left: x, top: base - size.height, width: size.width, height: size.height }
    })
    layers.push(layer)
    below = layer
    offset += length
  }
  const placed = layers.reverse().flat()
  return {
    placed,
    left: Math.min(...placed.map(p => p.left)),
    right: Math.max(...placed.map(p => p.left + p.width)),
    top: Math.min(...placed.map(p => p.top)),
  }
}

/**
 * The pile of presents drawn as large as the room allows: the row count that lets a present be
 * drawn largest wins, so a few presents stand side by side and more of them pile up, and between
 * two arrangements that draw them the same size, the one that fills more of the room wins.
 */
function bestHeap(images: GiftImage[], ids: readonly string[], room: { width: number, height: number }): { pile: ReturnType<typeof heap>, scale: number } {
  let best = { pile: heap(images, ids, 1), scale: 1, area: 0 }
  for (let rows = 1; rows <= images.length; rows++) {
    const pile = heap(images, ids, rows)
    const width = pile.right - pile.left
    const height = -pile.top
    const scale = Math.min(MAX_SCALE, Math.floor(room.width / width), Math.floor(room.height / height))
    const area = width * height * scale * scale
    if (scale > best.scale || (scale === best.scale && area > best.area)) best = { pile, scale, area }
  }
  return best
}

/**
 * The presents heaped in a pile that fills `room` CSS pixels, centred on `centre` and standing on
 * `ground`.
 */
function pile(images: GiftImage[], ids: readonly string[], place: { centre: number, ground: number, room: { width: number, height: number } }): PiledPresent[] {
  const best = bestHeap(images, ids, place.room)
  const x = place.centre - Math.round(((best.pile.left + best.pile.right) / 2) * best.scale)
  return best.pile.placed.map(p => ({ id: p.id, image: p.image, x: x + p.left * best.scale, y: place.ground + p.top * best.scale, scale: best.scale }))
}

/** Where everything on a sender's share image goes: their presents heaped on the snow, and their login beside them. */
export function presentsCard(login: string, presentIds: readonly string[]): PresentsCard {
  const ids = [...presentIds].sort().slice(0, MAX_PILE_PRESENTS)
  const images = ids.map(id => artRenderer.giftImage(giftDescription(id, 'present')))
  const ground = (ROWS - SNOW_ROWS) * UNIT + UNIT
  const presents = pile(images, ids, { centre: PILE.centre, ground, room: { width: PILE.width, height: ground - PILE.top } })
  const fitted = fitLogin(login, PILE_TEXT.width, 72, 48, 25)
  const textHeight = LABEL
    + PILE_TEXT_GAPS.login + fitted.lines.length * fitted.size * LINE_HEIGHT
    + PILE_TEXT_GAPS.line + PILE_TEXT_LINE_ROWS * LINE * 1.3
  return {
    unit: UNIT,
    night: nightImage(hashString(login.toLowerCase()), {
      x: PILE_TEXT.x - UNIT * 2,
      y: PILE_TEXT.top - UNIT * 2,
      width: PILE_TEXT.width + UNIT * 4,
      height: textHeight + UNIT * 4,
    }),
    presents,
    login: fitted,
    text: { x: PILE_TEXT.x, y: PILE_TEXT.top, width: PILE_TEXT.width, height: textHeight },
    label: LABEL,
    line: LINE,
  }
}
