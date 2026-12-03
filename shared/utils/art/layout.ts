import { giftRandom } from './random'

/**
 * Where a gift sits, as a pure function of its ID and kind.
 *
 * Ornaments: `u` runs from -1 (left edge of the branches) to 1 (right edge)
 * and `v` from 0 (the star) to 1 (the lowest branches).
 * Presents: `u` and `v` run from 0 to 1. `u` is where the present falls across
 * the pile's mass from left to right and `v` how far up its column, so a
 * present sits on the ground until the pile is big enough to heap up.
 *
 * The tree and the pile grow with the number of gifts, so a gift keeps its
 * place on the tree and relative to every other gift while its absolute pixel
 * coordinates scale with the tree.
 */
interface GiftPosition {
  u: number
  v: number
}

/**
 * How far a pile has grown past a small one: 0 up to 500 presents, 1 from
 * 50,000. A small pile heaps up at the foot of the tree. A bigger one spreads
 * wider and further forward, up to `PILE_MAX_WIDTH` and `PILE_MAX_DEPTH`, and
 * packs its presents more loosely, so more of each one shows.
 */
function pileSpread(presentCount: number): number {
  return Math.min(1, Math.max(0, Math.log10(Math.max(1, presentCount) / 500) / 2))
}

/** The widest a pile's half width gets, as a multiple of the half width of the lowest branches. */
export const PILE_MAX_WIDTH = 1.3
/** The furthest a pile reaches forward from the ground line, in pile radii. */
export const PILE_MAX_DEPTH = 0.4

/** Presents per square world pixel of a pile, on the ground and in the heap. */
function pileDensity(presentCount: number): number {
  return 1 / (16 * 12 ** pileSpread(presentCount))
}

export function ornamentPosition(id: string): GiftPosition {
  const random = giftRandom(id, 'ornament', 'position')
  const v = 0.05 + 0.92 * Math.sqrt(random.next())
  const u = random.next() * 2 - 1
  return { u, v }
}

export function presentPosition(id: string): GiftPosition {
  const random = giftRandom(id, 'present', 'heap')
  return { u: random.next(), v: random.next() }
}

export interface TreeTier {
  top: number
  bottom: number
  /** Half width of the tier at its top edge. */
  topHalf: number
  /** Half width of the tier at its bottom edge, before the drooping tips. */
  half: number
}

export interface TreeLayout {
  /** Height of the branches, from the star's centre to the lowest tier. */
  branchHeight: number
  starRadius: number
  trunkWidth: number
  trunkHeight: number
  /** World y of the ground line. The star's centre is at y = 0. */
  groundY: number
  pileRadius: number
  /** How far the pile reaches forward from the ground line at its middle. */
  pileDepth: number
  /** Height of the heap of presents above the ground line at its middle, 0 while every present fits on the ground. */
  pileHeight: number
  tiers: TreeTier[]
  bounds: { minX: number, minY: number, maxX: number, maxY: number }
  /** Whole tree from the top of the star to the ground, in art pixels. */
  totalHeight: number
}

/** One art pixel is one centimetre of tree. */
const CENTIMETRES_PER_PIXEL = 1

const TIER_COUNT = 9
/** How far the lower tiers drop below the top one, as a share of a tier's height. */
const TOP_LIFT = 0.3

/** The branch tiers of a tree one unit tall. Every tree is this shape, scaled. */
const UNIT_TIERS: TreeTier[] = (() => {
  const start = 0.02
  const step = (1 - start) / TIER_COUNT
  const tiers: TreeTier[] = []
  for (let i = 0; i < TIER_COUNT; i++) {
    const bottom = start + step * (i + 1)
    const half = 0.02 + bottom * 0.37
    tiers.push({
      top: i === 0 ? 0.01 : tiers[i - 1]!.bottom - step * 0.45,
      bottom,
      half,
      topHalf: i === 0 ? 0 : tiers[i - 1]!.half * 0.62,
    })
  }
  // Drop every tier below the first, then scale back to one unit tall.
  const lift = step * TOP_LIFT
  return tiers.map((t, i) => {
    const shift = i === 0 ? 0 : lift
    return { ...t, top: (t.top + shift) / (1 + lift), bottom: (t.bottom + shift) / (1 + lift), half: t.half / (1 + lift), topHalf: t.topHalf / (1 + lift) }
  })
})()

function unitHalfWidth(v: number): number {
  let best = 0
  for (let i = 0; i < UNIT_TIERS.length; i++) {
    const w = tierHalfWidth(UNIT_TIERS[i]!, i, v)
    if (w > best) best = w
  }
  return best
}

export function treeLayout(presentCount: number, ornamentCount: number): TreeLayout {
  const branchHeight = Math.round(110 + 21.5 * Math.sqrt(Math.max(0, ornamentCount)))
  const baseHalf = UNIT_TIERS.at(-1)!.half * branchHeight
  const spread = pileSpread(presentCount)
  const pileRadius = Math.round(Math.min(24 + 12 * Math.sqrt(Math.max(0, presentCount)), Math.max(60, baseHalf * Math.min(PILE_MAX_WIDTH, 1.15 + 0.65 * spread))))
  const pileDepth = Math.round(pileRadius * Math.min(PILE_MAX_DEPTH, 0.06 + 0.9 * spread))
  const starRadius = Math.max(8, Math.round(branchHeight / 36))
  const trunkWidth = Math.max(8, Math.round(branchHeight * 0.075))
  const trunkHeight = Math.max(10, Math.round(branchHeight * 0.07))
  const groundY = branchHeight + trunkHeight
  const tiers = UNIT_TIERS.map(t => ({
    top: Math.round(t.top * branchHeight),
    bottom: Math.round(t.bottom * branchHeight),
    half: Math.round(t.half * branchHeight),
    topHalf: Math.round(t.topHalf * branchHeight),
  }))
  const groundArea = (pileDepth * pileRadius * Math.PI) / 2
  const heap = ((Math.max(0, presentCount) / pileDensity(presentCount) - groundArea) * 3) / (4 * pileRadius)
  const pileHeight = Math.max(0, Math.min(heap, trunkHeight - 16))
  const halfWidth = Math.max(pileRadius, tiers.at(-1)!.half + 8)
  const margin = Math.round(Math.max(48, (groundY + pileDepth) * 0.08))
  return {
    branchHeight,
    starRadius,
    trunkWidth,
    trunkHeight,
    groundY,
    pileRadius,
    pileDepth,
    pileHeight,
    tiers,
    bounds: {
      minX: -halfWidth - margin,
      maxX: halfWidth + margin,
      minY: -starRadius * 2 - margin,
      maxY: Math.round(groundY + pileDepth + margin * 0.6),
    },
    totalHeight: groundY + starRadius,
  }
}

/** Length of a drooping branch tip below a tier's bottom edge at world x. */
export function tipDroop(x: number, tier: TreeTier): number {
  const period = Math.max(10, Math.round(tier.half / 5))
  const phase = (((x % period) + period) % period) / period
  const t = phase * 2 - 1
  return Math.round(Math.max(2, period * 0.28) * (1 - t * t))
}

/** Half width of a tier at world y, or -1 when y is outside it. */
export function tierHalfWidth(tier: TreeTier, index: number, y: number): number {
  if (y < tier.top || y > tier.bottom) return -1
  const s = tier.bottom > tier.top ? (y - tier.top) / (tier.bottom - tier.top) : 1
  return tier.topHalf + (tier.half - tier.topHalf) * (index === 0 ? s : Math.sqrt(s))
}

/** The widest branch half width at world y. */
export function branchHalfWidth(layout: TreeLayout, y: number): number {
  let best = 0
  for (let i = 0; i < layout.tiers.length; i++) {
    const w = tierHalfWidth(layout.tiers[i]!, i, y)
    if (w > best) best = w
  }
  return best
}

interface WorldPoint {
  x: number
  y: number
}

/** The ornament's hook, in world pixels. */
export function ornamentWorld(position: GiftPosition, layout: TreeLayout): WorldPoint {
  const h = layout.branchHeight
  return {
    x: Math.round(position.u * unitHalfWidth(position.v) * h),
    y: Math.round(position.v * h),
  }
}

/**
 * The middle of the present's base, in world pixels. The pile is the ground
 * in front of the tree, `pileDepth` deep in the middle and shallower out to the sides, with
 * a heap `pileHeight` high on top of it. Presents spread evenly over both, so
 * a small pile lies on the ground and a big one builds upwards.
 */
export function presentWorld(position: GiftPosition, layout: TreeLayout): WorldPoint {
  const r = layout.pileRadius
  const h = layout.pileHeight / r
  const front = layout.pileDepth / r
  const total = (front * Math.PI) / 2 + (4 * h) / 3
  const mass = (u: number) => (front * (u * Math.sqrt(1 - u * u) + Math.asin(u) + Math.PI / 2)) / 2 + h * (u - (u * u * u) / 3 + 2 / 3)
  let lo = -1
  let hi = 1
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2
    if (mass(mid) < position.u * total) lo = mid
    else hi = mid
  }
  const u = (lo + hi) / 2
  const across = Math.sqrt(Math.max(0, 1 - u * u))
  const up = position.v * (front * across + h * (1 - u * u))
  return {
    x: Math.round(u * r),
    y: Math.round(layout.groundY + r * front * across - up * r),
  }
}

/** Tree height in metres, as shown in the stats. */
export function treeHeightMetres(layout: TreeLayout): number {
  return Math.round((layout.totalHeight * CENTIMETRES_PER_PIXEL) / 10) / 10
}
