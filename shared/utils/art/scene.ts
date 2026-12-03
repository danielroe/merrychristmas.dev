import { giftDescription } from './description'
import type { GiftDescription } from './description'
import {
  branchHalfWidth,
  ornamentPosition,
  ornamentWorld,
  presentPosition,
  presentWorld,
  treeLayout,
} from './layout'
import type { TreeLayout } from './layout'
import { fairyLights } from './lights'
import type { FairyLights } from './lights'
import { hashString } from './random'
import type { ArtRenderer, Rect, SceneRasteriser } from './renderer'

export const KIND_ORNAMENT = 0
export const KIND_PRESENT = 1

const CELL = 128
const SETTLE_CELL = 16
const MAX_IMAGE = 48

/**
 * Every gift on the tree, laid out in world pixels, with a spatial index for
 * hit testing and keyboard travel. How the scene looks is up to the renderer
 * passed in. It needs no DOM, so it can run in a worker or a test.
 */
export class TreeScene {
  readonly layout: TreeLayout
  readonly ids: string[]
  readonly descriptions: GiftDescription[]
  /** A hash of each gift's ID, for choices that must not depend on the order IDs arrive in. */
  readonly seed: Uint32Array
  readonly kind: Uint8Array
  /** Top-left corner and size of each gift's image, in world pixels. */
  readonly left: Int32Array
  readonly top: Int32Array
  readonly width: Uint16Array
  readonly height: Uint16Array
  /** Draw order: index into the arrays above, back to front. */
  readonly order: Int32Array
  /** Position of each gift in `order`. */
  readonly rank: Int32Array
  readonly rasteriser: SceneRasteriser
  /** For each ornament, where it hangs across the branches, from -1 to 1, and the branches' half width there. */
  private readonly across: Float32Array
  private readonly reach: Float32Array
  /** The string of fairy lights, one bulb per new sponsorship this Christmas. */
  readonly lights: FairyLights
  private readonly cells = new Map<number, number[]>()
  private readonly byId = new Map<string, number>()

  /**
   * `counts` sizes the tree for that many gifts instead of the IDs given,
   * which lets a scene without gifts draw the backdrop of a full one.
   */
  constructor(presentIds: readonly string[], ornamentIds: readonly string[], renderer: ArtRenderer, options: { newThisChristmas?: number, counts?: { presents: number, ornaments: number } } = {}) {
    const n = ornamentIds.length + presentIds.length
    this.layout = treeLayout(options.counts?.presents ?? presentIds.length, options.counts?.ornaments ?? ornamentIds.length)
    this.lights = fairyLights(this.layout, options.newThisChristmas ?? 0)
    this.ids = [...ornamentIds, ...presentIds]
    this.descriptions = Array.from({ length: n })
    this.kind = new Uint8Array(n)
    this.left = new Int32Array(n)
    this.top = new Int32Array(n)
    this.width = new Uint16Array(n)
    this.height = new Uint16Array(n)
    this.seed = new Uint32Array(n)
    this.across = new Float32Array(n)
    this.reach = new Float32Array(n)
    const sortY = new Float64Array(n)

    for (let i = 0; i < n; i++) {
      const id = this.ids[i]!
      this.seed[i] = hashString(id)
      const isOrnament = i < ornamentIds.length
      const description = giftDescription(id, isOrnament ? 'ornament' : 'present')
      const size = renderer.giftSize(description)
      this.byId.set(id, i)
      this.descriptions[i] = description
      this.width[i] = size.width
      this.height[i] = size.height
      if (isOrnament) {
        const p = ornamentWorld(ornamentPosition(id), this.layout)
        const half = Math.max(1, branchHalfWidth(this.layout, p.y))
        this.across[i] = Math.max(-1, Math.min(1, p.x / half))
        this.reach[i] = half
        this.kind[i] = KIND_ORNAMENT
        this.left[i] = Math.round(this.ornamentX(i, 1)) - (size.width >> 1)
        this.top[i] = p.y - 1
        sortY[i] = p.y
      }
      else {
        const p = presentWorld(presentPosition(id), this.layout)
        this.kind[i] = KIND_PRESENT
        this.left[i] = p.x - (size.width >> 1)
        this.top[i] = p.y - size.height
        sortY[i] = 1e7 + p.y + (this.seed[i]! / 4294967296) * 0.5
      }
    }

    this.settlePresents(sortY)
    this.order = new Int32Array(n)
    for (let i = 0; i < n; i++) this.order[i] = i
    const ids = this.ids
    this.order.sort((a, b) => sortY[a]! - sortY[b]! || (ids[a]! < ids[b]! ? -1 : ids[a]! > ids[b]! ? 1 : 0))
    this.rank = new Int32Array(n)
    for (let r = 0; r < n; r++) {
      const i = this.order[r]!
      this.rank[i] = r
      const key = cellKey(Math.floor(this.left[i]! / CELL), Math.floor(this.top[i]! / CELL))
      let list = this.cells.get(key)
      if (!list) {
        list = []
        this.cells.set(key, list)
      }
      list.push(i)
    }

    this.rasteriser = renderer.createRasteriser(this)
  }

  get size(): number {
    return this.ids.length
  }

  /**
   * Lowers any present above the ground line that has nothing under it until
   * it rests on the top of the nearest present below, or on the ground.
   * Presents are settled from the ground up, in an order that depends only on
   * where they are, so the result does not depend on the order of the IDs.
   */
  private settlePresents(sortY: Float64Array): void {
    const { left, top, width, height, ids } = this
    const groundY = this.layout.groundY
    const presents: number[] = []
    for (let i = 0; i < this.size; i++) if (this.kind[i] === KIND_PRESENT) presents.push(i)
    const base = (i: number) => top[i]! + height[i]!
    presents.sort((a, b) => base(b) - base(a) || (ids[a]! < ids[b]! ? -1 : 1))
    const settled = new Map<number, number[]>()
    const covers = (j: number, x: number) => Math.abs(x - (left[j]! + width[j]! / 2)) <= width[j]! / 2 - 1
    for (const i of presents) {
      let b = base(i)
      const x = left[i]! + width[i]! / 2
      const column = Math.floor(x / SETTLE_CELL)
      if (b < groundY - 2) {
        const here = settled.get(cellKey(column, Math.floor(b / SETTLE_CELL))) ?? []
        if (!here.some(j => covers(j, x) && top[j]! <= b && b <= top[j]! + height[j]! / 2)) {
          let rest = groundY
          for (let row = Math.floor(b / SETTLE_CELL); row * SETTLE_CELL <= groundY; row++) {
            for (const j of settled.get(cellKey(column, row)) ?? []) {
              if (covers(j, x) && top[j]! > b && top[j]! < rest) rest = top[j]!
            }
          }
          b = rest
          top[i] = b - height[i]!
          sortY[i] = 1e7 + b + (this.seed[i]! / 4294967296) * 0.5
        }
      }
      for (let cx = Math.floor(left[i]! / SETTLE_CELL); cx <= Math.floor((left[i]! + width[i]! - 1) / SETTLE_CELL); cx++) {
        for (let cy = Math.floor(top[i]! / SETTLE_CELL); cy <= Math.floor((b - 1) / SETTLE_CELL); cy++) {
          const key = cellKey(cx, cy)
          const list = settled.get(key)
          if (list) list.push(i)
          else settled.set(key, [i])
        }
      }
    }
  }

  /**
   * The x of an ornament's hook when its image is drawn `enlarged` times its
   * size. Each row of ornaments is drawn in towards the trunk by half an
   * image, so every image stays on the branches and the row keeps its even
   * spacing. The smaller the images, the closer they hang to the edge.
   */
  ornamentX(index: number, enlarged: number): number {
    const half = this.reach[index]!
    const room = Math.max(0, half - (this.width[index]! / 2) * enlarged)
    return this.across[index]! * room
  }

  indexOf(id: string): number {
    return this.byId.get(id) ?? -1
  }

  /** Centre of a gift's image, in world pixels. */
  centreOf(index: number): { x: number, y: number } {
    return { x: this.left[index]! + this.width[index]! / 2, y: this.top[index]! + this.height[index]! / 2 }
  }

  /** Gifts whose cell lies in the world rectangle, in draw order. */
  itemsIn(x0: number, y0: number, x1: number, y1: number): Int32Array {
    const cx0 = Math.floor((x0 - MAX_IMAGE) / CELL)
    const cy0 = Math.floor((y0 - MAX_IMAGE) / CELL)
    const cx1 = Math.floor(x1 / CELL)
    const cy1 = Math.floor(y1 / CELL)
    if ((cx1 - cx0 + 1) * (cy1 - cy0 + 1) > this.cells.size) {
      const out: number[] = []
      for (const i of this.order) {
        if (this.left[i]! + this.width[i]! >= x0 && this.left[i]! < x1 && this.top[i]! + this.height[i]! >= y0 && this.top[i]! < y1) out.push(i)
      }
      return Int32Array.from(out)
    }
    const found: number[] = []
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const list = this.cells.get(cellKey(cx, cy))
        if (list) for (const i of list) found.push(i)
      }
    }
    const out = Int32Array.from(found)
    const rank = this.rank
    out.sort((a, b) => rank[a]! - rank[b]!)
    return out
  }

  /** The front-most gift under a world point, or the nearest one within `slop` pixels. */
  hitTest(x: number, y: number, slop = 0): number {
    const items = this.itemsIn(x - slop, y - slop, x + slop, y + slop)
    let best = -1
    let bestDistance = Infinity
    for (let k = items.length - 1; k >= 0; k--) {
      const i = items[k]!
      const l = this.left[i]!
      const t = this.top[i]!
      const dx = x < l ? l - x : x >= l + this.width[i]! ? x - (l + this.width[i]! - 1) : 0
      const dy = y < t ? t - y : y >= t + this.height[i]! ? y - (t + this.height[i]! - 1) : 0
      if (dx === 0 && dy === 0) {
        if (slop === 0 && !this.rasteriser.covers(i, x - l, y - t)) continue
        return i
      }
      const d = dx * dx + dy * dy
      if (d <= slop * slop && d < bestDistance) {
        best = i
        bestDistance = d
      }
    }
    return best
  }

  /**
   * The gift nearest to `from` in a direction, preferring gifts close to the
   * line of travel. `dx` and `dy` are -1, 0 or 1.
   */
  neighbour(from: number, dx: number, dy: number): number {
    const origin = this.centreOf(from)
    let radius = 48
    while (radius < 8192) {
      const items = this.itemsIn(
        dx > 0 ? origin.x : origin.x - radius,
        dy > 0 ? origin.y : origin.y - radius,
        dx < 0 ? origin.x : origin.x + radius,
        dy < 0 ? origin.y : origin.y + radius,
      )
      let best = -1
      let bestScore = Infinity
      for (const i of items) {
        if (i === from) continue
        const c = this.centreOf(i)
        const along = (c.x - origin.x) * dx + (c.y - origin.y) * dy
        if (along <= 0) continue
        const across = Math.abs((c.x - origin.x) * dy - (c.y - origin.y) * dx)
        if (across > along * 1.5) continue
        const score = along + across * 2
        if (score < bestScore) {
          bestScore = score
          best = i
        }
      }
      if (best !== -1) return best
      radius *= 2
    }
    return from
  }

  /** The gift closest to a world point. */
  nearest(x: number, y: number): number {
    for (let radius = 32; radius < 16384; radius *= 2) {
      const hit = this.hitTest(x, y, radius)
      if (hit !== -1) return hit
    }
    return -1
  }

  /**
   * Draws a `width` by `height` pixel rectangle of the world at `1 / step`
   * of full size, in square chunks, into one buffer.
   */
  rasteriseRect(x0: number, y0: number, width: number, height: number, step: number, gifts = true): Uint32Array<ArrayBuffer> {
    const out = new Uint32Array(width * height)
    const chunk = 256
    const buffer = new Uint32Array(chunk * chunk)
    for (let cy = 0; cy < height; cy += chunk) {
      for (let cx = 0; cx < width; cx += chunk) {
        this.rasterise(buffer, x0 + cx * step, y0 + cy * step, chunk, step, gifts)
        const w = Math.min(chunk, width - cx)
        for (let y = 0; y < Math.min(chunk, height - cy); y++) {
          out.set(buffer.subarray(y * chunk, y * chunk + w), (cy + y) * width + cx)
        }
      }
    }
    return out
  }

  /** Draws a square of the world. See {@link SceneRasteriser.rasterise}. */
  rasterise(out: Uint32Array, x0: number, y0: number, size: number, step: number, gifts = true, clear?: Rect): void {
    this.rasteriser.rasterise(out, x0, y0, size, step, gifts, clear)
  }
}

function cellKey(cx: number, cy: number): number {
  return (cx + 32768) * 65536 + (cy + 32768)
}
