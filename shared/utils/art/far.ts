import { mix32 } from './random'
import { KIND_PRESENT } from './scene'
import type { TreeScene } from './scene'

/**
 * The far view. When gifts would be drawn smaller than a readable image, one
 * gift per cell represents the others in it. Cells at level `k` are
 * `2 ** k` times the base size, in world pixels, so each level's grid
 * subdivides the next. The gift kept in a cell is the one with the lowest
 * hash, so a gift shown at one level is also shown at every nearer level,
 * in the same place.
 */

/**
 * Base cell size, in world pixels. Ornament images drawn at their own size
 * just fit a cell. Present cells are half as wide and half as tall, so the
 * far view draws the pile as a heap of overlapping presents.
 */
export const PRESENT_CELL = { width: 6, height: 4.5 }
export const ORNAMENT_CELL = { width: 16, height: 18 }
export const MAX_FAR_LEVEL = 14

export interface FarLevels {
  /** For each gift, the farthest level at which it is shown; 0 when only the full view shows it. */
  level: Uint8Array
  /** Gifts shown at each level, in draw order. Index 0 is unused. */
  shown: Int32Array[]
}

/** The point a gift's image is anchored to: the middle of a present's base, an ornament's hook. */
export function farAnchor(scene: TreeScene, index: number): { x: number, y: number } {
  const present = scene.kind[index] === KIND_PRESENT
  return {
    x: scene.left[index]! + scene.width[index]! / 2,
    y: present ? scene.top[index]! + scene.height[index]! : scene.top[index]! + 1,
  }
}

export function farLevels(scene: TreeScene): FarLevels {
  const n = scene.size
  const level = new Uint8Array(n)
  const shown: Int32Array[] = [new Int32Array(0)]
  let candidates = Array.from(scene.order)
  for (let k = 1; k <= MAX_FAR_LEVEL; k++) {
    const best = new Map<number, number>()
    const count = new Map<number, number>()
    for (const i of candidates) {
      const cell = scene.kind[i] === KIND_PRESENT ? PRESENT_CELL : ORNAMENT_CELL
      const a = farAnchor(scene, i)
      const size = 2 ** k
      const key = (Math.floor(a.x / (cell.width * size)) + 50_000) * 100_000 + Math.floor(a.y / (cell.height * size)) + 50_000 + (scene.kind[i] === KIND_PRESENT ? 0 : 0.5)
      count.set(key, (count.get(key) ?? 0) + 1)
      const held = best.get(key)
      if (held === undefined || scene.seed[i]! < scene.seed[held]! || (scene.seed[i] === scene.seed[held] && scene.ids[i]! < scene.ids[held]!)) best.set(key, i)
    }
    // A cell the tree's edge cuts through holds fewer gifts than a full one. Keeping
    // its gift only in proportion keeps density even up to the edge.
    const median = (present: boolean) => {
      const values = [...count].filter(([key]) => (key % 1 === 0) === present).map(([, c]) => c).sort((a, b) => a - b)
      return values[Math.floor(values.length / 2)] ?? 1
    }
    const expected = { present: median(true), ornament: median(false) }
    const keep = new Uint8Array(n)
    for (const [key, i] of best) {
      const full = scene.kind[i] === KIND_PRESENT ? expected.present : expected.ornament
      const chance = Math.min(1, count.get(key)! / full)
      if (chance >= 1 || mix32(scene.seed[i]! ^ Math.imul(k, 0x9E3779B9)) / 4294967296 < chance) keep[i] = 1
    }
    candidates = candidates.filter(i => keep[i] === 1)
    for (const i of candidates) level[i] = k
    shown.push(Int32Array.from(candidates))
  }
  return { level, shown }
}

/**
 * The far level for a zoom, or -1 for the full view. `scale` is screen pixels
 * per world pixel and `readable` the smallest whole scale at which every gift
 * is drawn.
 */
export function farLevelFor(scale: number, readable: number): number {
  if (scale >= readable) return -1
  return Math.min(MAX_FAR_LEVEL, Math.max(1, Math.ceil(Math.log2(readable / scale) - 1e-9)))
}
