import type { OrnamentDescription, OrnamentPattern, OrnamentShape } from '../description'
import { INK, ORNAMENT_PALETTES } from './palette'
import { SpriteCanvas } from './sprite'
import type { Sprite } from './sprite'

const MASKS: Partial<Record<OrnamentShape, string[]>> = {
  star: [
    '....x....',
    '....x....',
    '...xxx...',
    'xxxxxxxxx',
    '.xxxxxxx.',
    '..xxxxx..',
    '..xxxxx..',
    '.xx...xx.',
    '.x.....x.',
  ],
  bell: [
    '...xxx...',
    '..xxxxx..',
    '..xxxxx..',
    '..xxxxx..',
    '.xxxxxxx.',
    '.xxxxxxx.',
    'xxxxxxxxx',
    'xxxxxxxxx',
    '....c....',
  ],
  heart: [
    '.xx...xx.',
    'xxxx.xxxx',
    'xxxxxxxxx',
    'xxxxxxxxx',
    '.xxxxxxx.',
    '..xxxxx..',
    '...xxx...',
    '....x....',
  ],
}

function shapeMask(shape: OrnamentShape, large: boolean): string[] {
  const fixed = MASKS[shape]
  if (fixed) return fixed
  const rows: string[] = []
  const r = large ? 4.5 : 3.5
  const size = Math.round(r * 2)
  if (shape === 'icicle') {
    const h = large ? 13 : 11
    const w = large ? 5 : 4
    for (let y = 0; y < h; y++) {
      const half = (w / 2) * (1 - y / h)
      let row = ''
      for (let x = 0; x < w; x++) row += Math.abs(x + 0.5 - w / 2) <= half + 0.25 ? 'x' : '.'
      rows.push(row)
    }
    return rows
  }
  const ry = shape === 'oval' ? r * 1.35 : r
  const top = shape === 'drop' ? Math.round(r * 1.4) : 0
  const height = Math.round(ry * 2) + top
  for (let y = 0; y < height; y++) {
    let row = ''
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - size / 2
      let inside: boolean
      if (y < top) {
        inside = Math.abs(dx) <= (r * (y + 1)) / (top + 1) * 0.9
      }
      else {
        const dy = y - top + 0.5 - ry
        inside = (dx * dx) / (r * r) + (dy * dy) / (ry * ry) <= 1.05
      }
      row += inside ? 'x' : '.'
    }
    rows.push(row)
  }
  return rows
}

function patternAt(pattern: OrnamentPattern, x: number, y: number, h: number): boolean {
  const mid = Math.floor(h / 2)
  switch (pattern) {
    case 'plain': return false
    case 'band': return y === mid || y === mid - 1
    case 'dots': return (x + y * 2) % 4 === 0 && y % 2 === 0
    case 'stripes': return x % 3 === 1
    case 'zigzag': return y === mid - 1 + (x % 2)
  }
}

const maskCache = new Map<string, string[]>()

function ornamentGeometry(traits: OrnamentDescription) {
  const key = `${traits.shape}:${traits.size}`
  let mask = maskCache.get(key)
  if (!mask) {
    mask = shapeMask(traits.shape, traits.size === 'large')
    maskCache.set(key, mask)
  }
  const capped = traits.shape !== 'star' && traits.shape !== 'heart' && traits.shape !== 'icicle'
  const capRows = capped ? 3 : 1
  const mw = mask[0]!.length
  const mh = mask.length
  return { mask, mw, mh, capped, capRows, width: mw + 2, height: mh + capRows + 2 }
}

/** Sprite dimensions, without drawing it. */
export function ornamentSize(traits: OrnamentDescription): { width: number, height: number } {
  const { width, height } = ornamentGeometry(traits)
  return { width, height }
}

export function ornamentSprite(traits: OrnamentDescription): Sprite {
  const palette = ORNAMENT_PALETTES.find(p => p.name === traits.palette)!
  const [shadow, base, light] = palette.wrap
  const metal = traits.cap === 'gold' ? [INK.gold1, INK.gold2] as const : [INK.silver0, INK.silver1] as const
  const { mask, mw, mh, capped, capRows, width, height } = ornamentGeometry(traits)
  const canvas = new SpriteCanvas(width, height)
  const ox = 1
  const oy = 1 + capRows
  const cx = (mw - 1) / 2
  const cy = (mh - 1) / 2
  const metallic = traits.shape === 'star' || traits.shape === 'bell'

  let highlight: [number, number] | undefined
  let best = Infinity
  for (let y = 0; y < mh; y++) {
    for (let x = 0; x < mw; x++) {
      const code = mask[y]![x]
      if (code === '.') continue
      if (code === 'c') {
        canvas.set(ox + x, oy + y, metal[0])
        continue
      }
      const lx = (x - cx) / Math.max(1, mw / 2)
      const ly = (y - cy) / Math.max(1, mh / 2)
      const light2 = lx + ly
      let color: string = base
      if (light2 < -0.55) color = light
      else if (light2 > 0.5) color = shadow
      if (!metallic && patternAt(traits.pattern, x, y, mh)) color = palette.pattern
      if (metallic && traits.pattern === 'band' && y === Math.floor(mh / 2)) color = palette.pattern
      canvas.set(ox + x, oy + y, color)
      const d = (lx + 0.45) ** 2 + (ly + 0.45) ** 2
      if (d < best) {
        best = d
        highlight = [ox + x, oy + y]
      }
    }
  }
  if (highlight && traits.shape !== 'icicle') canvas.set(highlight[0], highlight[1], INK.white)

  const hookX = ox + Math.floor(mw / 2)
  if (capped) {
    canvas.set(hookX, 1, metal[0])
    canvas.rect(hookX - 1, 2, 3, 2, metal[1])
    canvas.set(hookX + 1, 3, metal[0])
  }
  else {
    canvas.set(hookX, 1, metal[0])
  }

  canvas.outline(INK.ink)
  return canvas.toSprite()
}
