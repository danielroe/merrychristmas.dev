export interface TagBox {
  x: number
  y: number
  width: number
  height: number
}

export type TagSide = 'left' | 'right' | 'below' | 'above'

export interface TagPlacement {
  left: number
  top: number
  side: TagSide
  /** Whether the tag is inside the view and clear of every obstacle. */
  clear: boolean
}

/** Space between a gift and its tag. */
const GAP = 16
/** Space kept between a tag and the edge of the view or an obstacle. */
const MARGIN = 8
/** How far apart the tops or lefts tried along one side are. */
const SLIDE = 4
/** How far apart the camera shifts tried are. */
const SHIFT = 16

function overlap(a: TagBox, b: TagBox): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  return w > 0 && h > 0 ? w * h : 0
}

function inflate(box: TagBox, by: number): TagBox {
  return { x: box.x - by, y: box.y - by, width: box.width + by * 2, height: box.height + by * 2 }
}

/** Positions from `ideal` outwards, alternating sides, within `[min, max]`. */
function slides(ideal: number, min: number, max: number): number[] {
  if (min > max) return []
  const start = Math.min(max, Math.max(min, ideal))
  const out = [start]
  for (let d = SLIDE; start - d >= min || start + d <= max; d += SLIDE) {
    if (start + d <= max) out.push(start + d)
    if (start - d >= min) out.push(start - d)
  }
  if (out.at(-1) !== min && !out.includes(min)) out.push(min)
  if (!out.includes(max)) out.push(max)
  return out
}

/** Every place beside the gift a tag can go, inside the view, in order of preference. */
function candidates(gift: TagBox, size: { width: number, height: number }, view: { width: number, height: number }) {
  const out: { left: number, top: number, side: TagSide }[] = []
  const top = { min: Math.max(MARGIN, gift.y + gift.height - size.height), max: Math.min(view.height - MARGIN - size.height, gift.y) }
  const left = { min: Math.max(MARGIN, gift.x + gift.width - size.width), max: Math.min(view.width - MARGIN - size.width, gift.x) }
  const sides: [TagSide, number][] = [['right', gift.x + gift.width + GAP], ['left', gift.x - GAP - size.width]]
  for (const [side, x] of sides) {
    if (x < MARGIN || x + size.width > view.width - MARGIN) continue
    for (const y of slides(gift.y + gift.height / 2 - size.height / 2, top.min, top.max)) out.push({ left: x, top: y, side })
  }
  const ends: [TagSide, number][] = [['below', gift.y + gift.height + GAP], ['above', gift.y - GAP - size.height]]
  for (const [side, y] of ends) {
    if (y < MARGIN || y + size.height > view.height - MARGIN) continue
    for (const x of slides(gift.x + gift.width / 2 - size.width / 2, left.min, left.max)) out.push({ left: x, top: y, side })
  }
  return out
}

function covered(box: TagBox, obstacles: TagBox[]): number {
  return obstacles.reduce((sum, o) => sum + overlap(box, inflate(o, MARGIN)), 0)
}

/** Whether any part of a tag at `box` is under one of `obstacles`. */
export function tagUnder(box: TagBox, obstacles: TagBox[]): boolean {
  return obstacles.some(o => overlap(box, o) > 0)
}

/**
 * Where a tag of `size` goes beside a gift: the first place inside the view and clear of every
 * obstacle, or else the one that covers them least. Boxes share one coordinate space, the view's,
 * with its top left at the origin.
 */
export function placeTreeTag(gift: TagBox, size: { width: number, height: number }, view: { width: number, height: number }, obstacles: TagBox[]): TagPlacement {
  let best: TagPlacement | null = null
  let least = Infinity
  for (const c of candidates(gift, size, view)) {
    const cover = covered({ x: c.left, y: c.top, ...size }, obstacles)
    if (cover === 0) return { ...c, clear: true }
    if (cover < least) {
      least = cover
      best = { ...c, clear: false }
    }
  }
  if (best) return best
  const left = Math.min(Math.max(MARGIN, gift.x + gift.width / 2 - size.width / 2), Math.max(MARGIN, view.width - size.width - MARGIN))
  const below = gift.y + gift.height + GAP + size.height <= view.height - MARGIN
  return { left, top: below ? gift.y + gift.height + GAP : Math.max(MARGIN, gift.y - GAP - size.height), side: below ? 'below' : 'above', clear: false }
}

/**
 * The smallest move of the gift on screen after which its tag fits clear of every obstacle, with
 * the gift itself in view and clear of the obstacles and of `under`, or null when no move gives it
 * room. `under` holds boxes the tag may cover but the gift may not, such as hidden panels.
 */
export function treeTagShift(gift: TagBox, size: { width: number, height: number }, view: { width: number, height: number }, obstacles: TagBox[], under: TagBox[] = []): { dx: number, dy: number } | null {
  const shifts: { dx: number, dy: number, d: number }[] = []
  for (let x = MARGIN; x + gift.width <= view.width - MARGIN; x += SHIFT) {
    for (let y = MARGIN; y + gift.height <= view.height - MARGIN; y += SHIFT) {
      const dx = x - gift.x
      const dy = y - gift.y
      shifts.push({ dx, dy, d: dx * dx + dy * dy })
    }
  }
  shifts.sort((a, b) => a.d - b.d)
  for (const { dx, dy } of shifts) {
    const moved = { ...gift, x: gift.x + dx, y: gift.y + dy }
    if (covered(moved, obstacles) > 0 || covered(moved, under) > 0) continue
    if (placeTreeTag(moved, size, view, obstacles).clear) return { dx, dy }
  }
  return null
}
