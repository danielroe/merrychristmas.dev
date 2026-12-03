import { branchHalfWidth, tierHalfWidth, tipDroop } from '../layout'
import type { TreeLayout } from '../layout'
import { descriptionKey } from '../description'
import { mix32 } from '../random'
import type { Rect, SceneRasteriser } from '../renderer'
import { KIND_ORNAMENT, KIND_PRESENT } from '../scene'
import type { TreeScene } from '../scene'
import { pixelGiftSprite } from './gift'
import { INK, ORNAMENT_PALETTES, PRESENT_PALETTES } from './palette'
import { packColor, spriteToPacked } from './sprite'

const CELL = 128

interface PackedSprite {
  width: number
  height: number
  data: Uint32Array
}

const C = Object.fromEntries(Object.entries(INK).map(([k, v]) => [k, packColor(v)])) as Record<keyof typeof INK, number>
const BULB_COLOURS = [C.red2, C.gold2, C.blue2, C.rose2, C.gold3]
/** A lit bulb: a three by three diamond in its colour, inside a ring of glow on the branches. */
const BULB: [number, number][] = [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]]
const GLOW: [number, number][] = [[0, -1], [1, -1], [2, -1], [-1, 0], [0, 0], [2, 0], [3, 0], [-1, 1], [3, 1], [-1, 2], [0, 2], [2, 2], [3, 2], [0, 3], [1, 3], [2, 3]]
/** Smallest gap between bulb centres drawn at a reduced level of detail, in tile pixels. */
const BULB_CELL = 5
const MAX_BULB_LEVEL = 8
const LIGHT_CHECKS = 200
const PRESENT_BASES = new Map(PRESENT_PALETTES.map(p => [p.name, [packColor(p.wrap[1]), packColor(p.ribbon[1])] as const]))
const ORNAMENT_BASES = new Map(ORNAMENT_PALETTES.map(p => [p.name, [packColor(p.wrap[1]), packColor(p.wrap[2])] as const]))

function hash2(x: number, y: number): number {
  return mix32(Math.imul(x, 0x27D4EB2D) ^ Math.imul(y, 0x165667B1))
}

/** Whether a world point is inside a rectangle, when there is one. */
function within(rect: Rect | undefined, x: number, y: number): boolean {
  return rect !== undefined && x >= rect.x && y >= rect.y && x < rect.x + rect.width && y < rect.y + rect.height
}

function cellKey(cx: number, cy: number): number {
  return (cx + 32768) * 65536 + (cy + 32768)
}

/** Draws a tree scene as pixel art: dithered night sky, snow, pine tiers, lights and gift sprites. */
export class PixelRasteriser implements SceneRasteriser {
  private readonly layout: TreeLayout
  private readonly base: Uint32Array
  private readonly accent: Uint32Array
  private readonly bulbs: { x: Int32Array, y: Int32Array, colour: Uint32Array }
  /** For each lit bulb, the coarsest level of detail it is drawn at. */
  private readonly bulbLevels: Uint8Array
  private readonly bulbCells = new Map<number, number[]>()
  private readonly wire: { x0: number, y0: number, x1: number, y1: number }[] = []
  private readonly wireCells = new Map<number, number[]>()
  /** For each lit bulb: 0 until it is checked, then 1 when no gift covers it and 2 when one does. */
  private readonly bulbShown: Uint8Array
  private readonly sprites = new Map<string, PackedSprite>()
  private readonly halfSprites = new Map<string, PackedSprite>()
  private readonly spriteByIndex: (PackedSprite | undefined)[] = []

  constructor(private readonly scene: TreeScene) {
    this.layout = scene.layout
    const n = scene.size
    this.base = new Uint32Array(n)
    this.accent = new Uint32Array(n)
    for (let i = 0; i < n; i++) {
      const d = scene.descriptions[i]!
      const colours = (d.kind === 'present' ? PRESENT_BASES : ORNAMENT_BASES).get(d.palette)!
      this.base[i] = colours[0]
      this.accent[i] = colours[1]
    }
    this.bulbs = this.placeBulbs()
    this.bulbLevels = this.thinBulbs()
    this.bulbShown = new Uint8Array(this.bulbs.x.length)
  }

  /**
   * The coarsest level of detail each bulb is drawn at. Level `k` keeps
   * bulbs at least `BULB_CELL * 2 ** k` world pixels apart, starting from
   * the bulbs kept at level `k + 1`, so a bulb drawn far out is drawn at
   * every nearer level.
   */
  private thinBulbs(): Uint8Array {
    const { x, y } = this.bulbs
    const levels = new Uint8Array(x.length)
    const byPriority = Array.from(x, (_, i) => i).sort((a, b) => mix32(Math.imul(x[a]!, 0x9E3779B1) ^ y[a]!) - mix32(Math.imul(x[b]!, 0x9E3779B1) ^ y[b]!) || a - b)
    const kept: number[] = []
    for (let k = MAX_BULB_LEVEL; k >= 1; k--) {
      const gap = BULB_CELL * 2 ** k
      const grid = new Map<number, number[]>()
      const add = (i: number) => {
        const key = cellKey(Math.floor(x[i]! / gap), Math.floor(y[i]! / gap))
        const list = grid.get(key)
        if (list) list.push(i)
        else grid.set(key, [i])
      }
      const clear = (i: number) => {
        const cx = Math.floor(x[i]! / gap)
        const cy = Math.floor(y[i]! / gap)
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            for (const j of grid.get(cellKey(cx + dx, cy + dy)) ?? []) {
              if (Math.max(Math.abs(x[j]! - x[i]!), Math.abs(y[j]! - y[i]!)) < gap) return false
            }
          }
        }
        return true
      }
      for (const i of kept) add(i)
      for (const i of byPriority) {
        if (levels[i] !== 0 || !clear(i)) continue
        levels[i] = k
        kept.push(i)
        add(i)
      }
    }
    return levels
  }

  private placeBulbs() {
    const { slots, lit } = this.scene.lights
    for (let i = 1; i < slots.length; i++) {
      const a = slots[i - 1]!
      const b = slots[i]!
      if (a.tier !== b.tier) continue
      const index = this.wire.push({ x0: a.x + 1, y0: a.y, x1: b.x + 1, y1: b.y }) - 1
      const key = cellKey(Math.floor(a.x / CELL), Math.floor(a.y / CELL))
      const list = this.wireCells.get(key) ?? []
      list.push(index)
      this.wireCells.set(key, list)
    }
    const xs = lit.map(i => slots[i]!.x)
    const ys = lit.map(i => slots[i]!.y)
    const colours = lit.map(i => BULB_COLOURS[i % BULB_COLOURS.length]!)
    const bulbs = { x: Int32Array.from(xs), y: Int32Array.from(ys), colour: Uint32Array.from(colours) }
    for (let i = 0; i < xs.length; i++) {
      const key = cellKey(Math.floor(xs[i]! / CELL), Math.floor(ys[i]! / CELL))
      let list = this.bulbCells.get(key)
      if (!list) {
        list = []
        this.bulbCells.set(key, list)
      }
      list.push(i)
    }
    return bulbs
  }

  private bulbsIn(x0: number, y0: number, x1: number, y1: number): number[] {
    const found: number[] = []
    for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) {
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
        const list = this.bulbCells.get(cellKey(cx, cy))
        if (list) for (const i of list) found.push(i)
      }
    }
    return found
  }

  /**
   * Lit bulbs that no gift covers, so twinkling never draws over an ornament.
   * Each call checks at most `LIGHT_CHECKS` bulbs that no earlier call
   * checked, and leaves out any still unchecked.
   */
  lightsIn(x0: number, y0: number, x1: number, y1: number): { x: number, y: number }[] {
    const out: { x: number, y: number }[] = []
    let checks = LIGHT_CHECKS
    for (const i of this.bulbsIn(x0 - 1, y0 - 1, x1, y1)) {
      const x = this.bulbs.x[i]! + 1
      const y = this.bulbs.y[i]! + 1
      if (x < x0 || x > x1 || y < y0 || y > y1) continue
      if (this.bulbShown[i] === 0) {
        if (checks-- <= 0) continue
        let covered = false
        for (let dy = -1; dy <= 1 && !covered; dy++) {
          for (let dx = -1; dx <= 1 && !covered; dx++) covered = this.scene.hitTest(x + dx, y + dy) !== -1
        }
        this.bulbShown[i] = covered ? 2 : 1
      }
      if (this.bulbShown[i] === 1) out.push({ x, y })
    }
    return out
  }

  covers(index: number, x: number, y: number): boolean {
    const sprite = this.spriteOf(index)
    return x >= 0 && y >= 0 && x < sprite.width && y < sprite.height && sprite.data[y * sprite.width + x] !== 0
  }

  giftPixels(index: number): PackedSprite {
    return this.spriteOf(index)
  }

  private spriteOf(index: number): PackedSprite {
    const known = this.spriteByIndex[index]
    if (known) return known
    const d = this.scene.descriptions[index]!
    const key = descriptionKey(d)
    let sprite = this.sprites.get(key)
    if (!sprite) {
      const s = pixelGiftSprite(d)
      sprite = { width: s.width, height: s.height, data: spriteToPacked(s) }
      this.sprites.set(key, sprite)
    }
    this.spriteByIndex[index] = sprite
    return sprite
  }

  private halfSpriteOf(index: number): PackedSprite {
    const key = descriptionKey(this.scene.descriptions[index]!)
    let half = this.halfSprites.get(key)
    if (!half) {
      half = downsample(this.spriteOf(index))
      this.halfSprites.set(key, half)
    }
    return half
  }

  rasterise(out: Uint32Array, x0: number, y0: number, size: number, step: number, gifts = true, clear?: Rect): void {
    const half = step / 2
    this.drawBackground(out, x0, y0, size, step, half, clear)
    const x1 = x0 + size * step
    const y1 = y0 + size * step
    this.drawBulbs(out, x0, y0, x1, y1, size, step)
    if (!gifts) return
    const { left, top, width, height, kind } = this.scene
    const items = this.scene.itemsIn(x0, y0, x1, y1)
    if (step === 1) {
      for (const i of items) this.blit(out, size, this.spriteOf(i), left[i]! - x0, top[i]! - y0)
    }
    else if (step === 2) {
      for (const i of items) {
        this.blit(out, size, this.halfSpriteOf(i), Math.floor((left[i]! - x0) / 2), Math.floor((top[i]! - y0) / 2))
      }
    }
    else {
      for (const i of items) {
        const w = Math.max(1, Math.round(width[i]! / step))
        const h = Math.max(1, Math.round(height[i]! / step))
        const px = Math.floor((left[i]! - x0) / step)
        const py = Math.floor((top[i]! - y0) / step)
        const accentColumn = w >= 3 && kind[i] === KIND_PRESENT ? px + (w >> 1) : -1
        for (let y = Math.max(0, py); y < Math.min(size, py + h); y++) {
          const row = y * size
          for (let x = Math.max(0, px); x < Math.min(size, px + w); x++) {
            out[row + x] = x === accentColumn || (h >= 3 && y === py && kind[i] === KIND_ORNAMENT) ? this.accent[i]! : this.base[i]!
          }
        }
      }
    }
  }

  private blit(out: Uint32Array, size: number, sprite: PackedSprite, px: number, py: number): void {
    const { width, height, data } = sprite
    const sx0 = Math.max(0, -px)
    const sy0 = Math.max(0, -py)
    const sx1 = Math.min(width, size - px)
    const sy1 = Math.min(height, size - py)
    for (let sy = sy0; sy < sy1; sy++) {
      const src = sy * width
      const dst = (py + sy) * size + px
      for (let sx = sx0; sx < sx1; sx++) {
        const c = data[src + sx]!
        if (c !== 0) out[dst + sx] = c
      }
    }
  }

  private drawWire(out: Uint32Array, x0: number, y0: number, x1: number, y1: number, size: number, step: number): void {
    for (let cy = Math.floor((y0 - 16) / CELL); cy <= Math.floor(y1 / CELL); cy++) {
      for (let cx = Math.floor((x0 - 16) / CELL); cx <= Math.floor(x1 / CELL); cx++) {
        for (const i of this.wireCells.get(cellKey(cx, cy)) ?? []) {
          const w = this.wire[i]!
          const n = Math.max(Math.abs(w.x1 - w.x0), Math.abs(w.y1 - w.y0), 1)
          for (let k = 0; k <= n; k += step) {
            const wx = w.x0 + ((w.x1 - w.x0) * k) / n
            const wy = w.y0 + ((w.y1 - w.y0) * k) / n + 1
            const px = Math.floor((wx - x0) / step)
            const py = Math.floor((wy - y0) / step)
            if (px >= 0 && py >= 0 && px < size && py < size) out[py * size + px] = C.pine0
          }
        }
      }
    }
  }

  /**
   * Draws the lit bulbs. Below full size each is a small diamond in tile
   * pixels, thinned so neighbours never merge into a line.
   */
  private drawBulbs(out: Uint32Array, x0: number, y0: number, x1: number, y1: number, size: number, step: number): void {
    const full = step === 1
    if (step <= 2) this.drawWire(out, x0, y0, x1, y1, size, step)
    const { x, y, colour } = this.bulbs
    const level = Math.min(MAX_BULB_LEVEL, Math.ceil(Math.log2(step)))
    const set = (xx: number, yy: number, c: number) => {
      if (xx >= 0 && yy >= 0 && xx < size && yy < size) out[yy * size + xx] = c
    }
    const margin = 4 + step * 2
    for (const i of this.bulbsIn(x0 - margin, y0 - margin, x1 + margin, y1 + margin)) {
      if (!full) {
        if (this.bulbLevels[i]! < level) continue
        const cx = Math.floor((x[i]! + 1 - x0) / step)
        const cy = Math.floor((y[i]! + 1 - y0) / step)
        for (const [dx, dy] of BULB) set(cx + dx - 1, cy + dy - 1, colour[i]!)
        set(cx, cy - 1, C.white)
        continue
      }
      const px = Math.floor((x[i]! - x0) / step)
      const py = Math.floor((y[i]! - y0) / step)
      for (const [dx, dy] of GLOW) set(px + dx, py + dy, C.pine4)
      for (const [dx, dy] of BULB) set(px + dx, py + dy, colour[i]!)
      set(px + 1, py, C.white)
    }
  }

  private drawBackground(out: Uint32Array, x0: number, y0: number, size: number, step: number, half: number, clear?: Rect): void {
    const layout = this.layout
    const tiers = layout.tiers
    const groundY = layout.groundY
    const sceneTop = layout.bounds.minY
    const skySpan = Math.max(160, groundY - sceneTop)
    const trunkHalf = layout.trunkWidth / 2
    const lastBottom = tiers.at(-1)!.bottom
    const star = layout.starRadius
    const shadowDepth = Math.max(2, Math.round((tiers[1] ? tiers[1].bottom - tiers[0]!.bottom : 40) * 0.07))
    const stripe = 9
    const shadowHalf = branchHalfWidth(layout, layout.branchHeight) * 0.9
    const surfaces = new Float64Array(size)
    const hills = new Float64Array(size)
    for (let px = 0; px < size; px++) {
      const wx = x0 + px * step + (step > 1 ? half : 0)
      surfaces[px] = groundY - 2 + Math.round(1.5 * Math.sin(wx / 37) + Math.sin(wx / 13))
      hills[px] = groundY - 2 - Math.max(0, skySpan * 0.05 + skySpan * 0.035 * Math.sin(wx / (skySpan * 0.13)) + skySpan * 0.02 * Math.sin(wx / (skySpan * 0.05) + 1))
    }

    for (let py = 0; py < size; py++) {
      const wy = y0 + py * step + (step > 1 ? half : 0)
      const row = py * size
      const covering: number[] = []
      for (let t = 0; t < tiers.length; t++) {
        const tier = tiers[t]!
        if (wy >= tier.top && wy <= tier.bottom + Math.max(2, tier.half / 5)) covering.push(t)
      }
      for (let px = 0; px < size; px++) {
        const wx = x0 + px * step + (step > 1 ? half : 0)
        let colour = 0
        const sd = wx > star || wx < -star || wy > star || wy < -star ? 2 : this.starDistance(wx, wy, star)
        if (sd <= 1) {
          colour = sd > 0.78 ? C.ink : wx + wy < -star * 0.2 ? C.gold3 : wx - wy > star * 0.3 ? C.gold1 : C.gold2
        }
        else {
          for (const t of covering) {
            const tier = tiers[t]!
            const ax = Math.abs(wx)
            const hw = tierHalfWidth(tier, t, wy)
            const droop = tipDroop(wx, tier)
            const inside = (hw >= 0 && ax <= hw) || (wy > tier.bottom && ax <= tier.half && wy - tier.bottom <= droop)
            if (!inside) continue
            const edgeBottom = tier.bottom + droop
            const width = Math.max(hw, tier.topHalf, 1)
            const s = wx / width
            if (ax >= (hw >= 0 ? hw : tier.half) - step && step < 4) {
              colour = C.ink
              break
            }
            if (wy >= edgeBottom - step + 1 && step < 4) {
              colour = C.ink
              break
            }
            if (wy >= edgeBottom - 2 * step && ax > width * 0.25) {
              colour = s < 0 ? C.snow0 : C.snow2
              break
            }
            const prev = t > 0 ? tiers[t - 1]! : undefined
            if (prev && ax <= prev.half && wy > prev.bottom && wy - (prev.bottom + tipDroop(wx, prev)) <= shadowDepth) {
              colour = C.pine0
              break
            }
            let shade = s < -0.42 ? 3 : s > 0.45 ? 1 : 2
            const stroke = (((wy - ax * 0.6) % stripe) + stripe) % stripe
            if (stroke < 1.2 * step && ((ax / 7) | 0) % 3 !== 0) shade += s < 0 ? 1 : -1
            const noise = hash2(Math.floor(wx), Math.floor(wy)) & 31
            if (noise === 0) shade += 1
            else if (noise === 1) shade -= 1
            colour = shade <= 0 ? C.pine0 : shade === 1 ? C.pine1 : shade === 2 ? C.pine2 : shade === 3 ? C.pine3 : C.pine4
            break
          }
        }
        if (colour === 0 && Math.abs(wx) < trunkHalf && wy >= lastBottom - 4 && wy <= groundY + 3) {
          const edge = Math.abs(wx) >= trunkHalf - step
          colour = edge ? C.ink : wx < -trunkHalf * 0.3 ? C.bark2 : (Math.floor(wx) & 3) === 0 ? C.bark0 : C.bark1
        }
        if (colour === 0) colour = this.groundOrSky(wx, wy, groundY, skySpan, step, surfaces[px]!, hills[px]!, shadowHalf, clear)
        out[row + px] = colour
      }
    }
  }

  private starDistance(x: number, y: number, radius: number): number {
    const r = Math.hypot(x, y)
    if (r > radius) return 2
    const angle = Math.atan2(y, x) + Math.PI / 2
    const sector = ((angle % (Math.PI * 0.4)) + Math.PI * 0.4) % (Math.PI * 0.4)
    const t = Math.abs(sector - Math.PI * 0.2) / (Math.PI * 0.2)
    const edge = radius * (0.45 + 0.55 * t * t)
    return r / edge
  }

  private groundOrSky(x: number, y: number, groundY: number, skySpan: number, step: number, surface: number, hill: number, shadowHalf: number, clear?: Rect): number {
    if (y >= surface) {
      const depth = y - surface
      if (depth < step) return C.snow0
      if (depth < 10 && Math.abs(x) < shadowHalf) return (hash2(x | 0, y | 0) & 3) === 0 ? C.snow1 : C.snow2
      const n = hash2(x | 0, y | 0)
      if ((n & 255) === 0) return C.white
      const band = depth / Math.max(24, skySpan * 0.04)
      if (band < 1) return (n & 7) === 0 ? C.snow0 : C.snow1
      if (band < 1.5) return (n & 1) === 0 ? C.snow1 : C.snow2
      if (band < 2.2) return (n & 1) === 0 ? C.snow2 : C.snow3
      return (n & 15) === 0 ? C.snow2 : C.snow3
    }
    if (y >= hill) return y - hill < step ? C.snow3 : (hash2(x | 0, y | 0) & 15) === 0 ? C.snow3 : C.night3
    const h = (groundY - y) / skySpan
    const n = hash2((x / 2) | 0, (y / 2) | 0)
    if ((n & 1023) < 2 && step <= 4 && !within(clear, x, y)) return (n & 1024) ? C.gold3 : C.snow1
    const bands = [C.night2, C.night1, C.night0]
    const pos = Math.min(bands.length - 1, Math.max(0, h * 2.6))
    const index = Math.floor(pos)
    const frac = pos - index
    if (frac > 0.82 && index < bands.length - 1) {
      const checker = ((Math.floor(x / step) + Math.floor(y / step)) & 1) === 0
      return checker ? bands[index + 1]! : bands[index]!
    }
    return bands[index]!
  }
}

function downsample(sprite: PackedSprite): PackedSprite {
  const width = Math.ceil(sprite.width / 2)
  const height = Math.ceil(sprite.height / 2)
  const data = new Uint32Array(width * height)
  const counts = new Map<number, number>()
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      counts.clear()
      let opaque = 0
      for (let j = 0; j < 2; j++) {
        for (let i = 0; i < 2; i++) {
          const sx = x * 2 + i
          const sy = y * 2 + j
          if (sx >= sprite.width || sy >= sprite.height) continue
          const c = sprite.data[sy * sprite.width + sx]!
          if (c === 0) continue
          opaque++
          if (c !== C.ink) counts.set(c, (counts.get(c) ?? 0) + 1)
        }
      }
      if (opaque < 2) continue
      let best = C.ink
      let bestCount = 0
      for (const [c, n] of counts) {
        if (n > bestCount) {
          best = c
          bestCount = n
        }
      }
      data[y * width + x] = best
    }
  }
  return { width, height, data }
}
