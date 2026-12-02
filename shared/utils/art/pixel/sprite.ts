/**
 * A pixel sprite. `pixels[y * width + x]` is 0 for a transparent pixel, or
 * `n` for `colors[n - 1]`.
 */
export interface Sprite {
  width: number
  height: number
  colors: string[]
  pixels: Uint8Array
}

export class SpriteCanvas {
  readonly width: number
  readonly height: number
  readonly pixels: Uint8Array
  private readonly colors: string[] = []

  constructor(width: number, height: number) {
    this.width = width
    this.height = height
    this.pixels = new Uint8Array(width * height)
  }

  private index(color: string): number {
    let i = this.colors.indexOf(color)
    if (i === -1) {
      i = this.colors.length
      this.colors.push(color)
    }
    return i + 1
  }

  inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height
  }

  set(x: number, y: number, color: string): void {
    if (this.inside(x, y)) this.pixels[y * this.width + x] = this.index(color)
  }

  filled(x: number, y: number): boolean {
    return this.inside(x, y) && this.pixels[y * this.width + x] !== 0
  }

  rect(x: number, y: number, w: number, h: number, color: string): void {
    for (let j = y; j < y + h; j++) {
      for (let i = x; i < x + w; i++) this.set(i, j, color)
    }
  }

  /** Draws a one-pixel outline around every filled region. */
  outline(color: string): void {
    const edge: number[] = []
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        if (this.filled(x, y)) continue
        if (this.filled(x - 1, y) || this.filled(x + 1, y) || this.filled(x, y - 1) || this.filled(x, y + 1)) {
          edge.push(x, y)
        }
      }
    }
    for (let i = 0; i < edge.length; i += 2) this.set(edge[i]!, edge[i + 1]!, color)
  }

  toSprite(): Sprite {
    return { width: this.width, height: this.height, colors: [...this.colors], pixels: this.pixels.slice() }
  }
}

export interface SpriteRun {
  x: number
  y: number
  width: number
  color: string
}

/** Horizontal runs of same-coloured pixels, for rendering a sprite as rectangles. */
export function spriteRuns(sprite: Sprite): SpriteRun[] {
  const runs: SpriteRun[] = []
  for (let y = 0; y < sprite.height; y++) {
    let x = 0
    while (x < sprite.width) {
      const value = sprite.pixels[y * sprite.width + x]!
      let end = x + 1
      while (end < sprite.width && sprite.pixels[y * sprite.width + end] === value) end++
      if (value !== 0) runs.push({ x, y, width: end - x, color: sprite.colors[value - 1]! })
      x = end
    }
  }
  return runs
}

/** Paths per colour, in sprite pixel units. */
export function spritePaths(sprite: Sprite): { color: string, d: string }[] {
  const byColor = new Map<string, string[]>()
  for (const run of spriteRuns(sprite)) {
    const parts = byColor.get(run.color) ?? []
    parts.push(`M${run.x} ${run.y}h${run.width}v1h-${run.width}z`)
    byColor.set(run.color, parts)
  }
  return [...byColor].map(([color, parts]) => ({ color, d: parts.join('') }))
}

/** RGBA packed for a little-endian `Uint32Array` view of `ImageData`. */
export function packColor(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16)
  const r = (n >> 16) & 0xFF
  const g = (n >> 8) & 0xFF
  const b = n & 0xFF
  return ((0xFF << 24) | (b << 16) | (g << 8) | r) >>> 0
}

/** The sprite as packed pixels, 0 where transparent. */
export function spriteToPacked(sprite: Sprite): Uint32Array {
  const palette = sprite.colors.map(packColor)
  const out = new Uint32Array(sprite.width * sprite.height)
  for (let i = 0; i < out.length; i++) {
    const value = sprite.pixels[i]!
    out[i] = value === 0 ? 0 : palette[value - 1]!
  }
  return out
}
