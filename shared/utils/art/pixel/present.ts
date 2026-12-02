import type { PresentBow, PresentDescription, PresentPattern, PresentShape } from '../description'
import { INK, PRESENT_PALETTES } from './palette'
import type { GiftPalette } from './palette'
import { SpriteCanvas } from './sprite'
import type { Sprite } from './sprite'

const SHAPE_SIZES: Record<PresentShape, { w: [number, number], h: [number, number] }> = {
  cube: { w: [9, 11], h: [8, 10] },
  tall: { w: [7, 9], h: [12, 15] },
  wide: { w: [13, 16], h: [6, 8] },
  flat: { w: [12, 15], h: [4, 5] },
  tiny: { w: [6, 7], h: [5, 6] },
  hatbox: { w: [10, 12], h: [7, 9] },
}

function within([min, max]: [number, number], t: number): number {
  return Math.min(max, min + Math.floor(t * (max - min + 1)))
}

/** Code glyphs for the developer wrapping papers, tiled with a gap and a half-step offset on alternate rows. */
const GLYPHS: Record<string, string[]> = {
  braces: ['.xx.xx.', '.x...x.', 'x.....x', '.x...x.', '.xx.xx.'],
  brackets: ['xx.xx', 'x...x', 'x...x', 'x...x', 'xx.xx'],
  semicolons: ['.xx', '.xx', '...', '.xx', '.x.', 'x..'],
  arrows: ['...x..', 'xxx.x.', '.....x', 'xxx.x.', '...x..'],
  angles: ['..x.x..', '.x...x.', 'x.....x', '.x...x.', '..x.x..'],
  hashes: ['.x.x.', 'xxxxx', '.x.x.', 'xxxxx', '.x.x.'],
  asterisks: ['..x..', 'x.x.x', '.xxx.', 'x.x.x', '..x..'],
}

function glyphAt(glyph: string[], x: number, y: number): boolean {
  const w = glyph[0]!.length + 1
  const h = glyph.length + 1
  const row = Math.floor(y / h)
  const gx = (((x + (row % 2) * Math.floor(w / 2)) % w) + w) % w
  const gy = y % h
  return glyph[gy]?.[gx] === 'x'
}

function patternAt(pattern: PresentPattern, x: number, y: number): boolean {
  const glyph = GLYPHS[pattern]
  if (glyph) return glyphAt(glyph, x, y)
  switch (pattern) {
    case 'plain': return false
    case 'stripes': return x % 3 === 1
    case 'bands': return y % 3 === 1
    case 'diagonal': return (x + y) % 4 === 0
    case 'dots': return (x % 4 === 1 && y % 4 === 1) || (x % 4 === 3 && y % 4 === 3)
    case 'checks': return ((x >> 1) + (y >> 1)) % 2 === 0
    case 'zigzag': return y % 4 === [0, 1, 2, 1][x % 4]
    case 'stars': {
      const ox = (x + (Math.floor(y / 6) % 2) * 3) % 6
      const oy = y % 6
      return (ox === 2 && oy >= 1 && oy <= 3) || (oy === 2 && ox >= 1 && ox <= 3)
    }
    default: return false
  }
}

const BOW_MASKS: Record<Exclude<PresentBow, 'none'>, string[]> = {
  loops: [
    '.rr.rr.',
    'r.srs.r',
    '.rrkrr.',
    '..s.s..',
  ],
  rosette: [
    '.rsr.',
    'rsrsr',
    'srksr',
    '.rsr.',
  ],
  star: [
    '..g..',
    '.ggg.',
    'ggGgg',
    '.g.g.',
  ],
  tails: [
    'r...r',
    '.rkr.',
    'r.r.r',
  ],
  sprig: [
    'pp.pp',
    'PpRpP',
    '..R..',
  ],
}

function bowColor(code: string, palette: GiftPalette): string | undefined {
  switch (code) {
    case 'r': return palette.ribbon[1]
    case 's':
    case 'k': return palette.ribbon[0]
    case 'g': return INK.gold2
    case 'G': return INK.gold3
    case 'p': return INK.pine3
    case 'P': return INK.pine1
    case 'R': return INK.red2
  }
}

function presentGeometry(traits: PresentDescription) {
  const faceWidth = within(SHAPE_SIZES[traits.shape].w, traits.width)
  const faceHeight = within(SHAPE_SIZES[traits.shape].h, traits.height)
  const round = traits.shape === 'hatbox'
  const depth = round ? 0 : traits.shape === 'cube' || traits.shape === 'wide' ? 3 : 2
  const topRows = round ? 3 : depth
  const bow = traits.bow === 'none' ? undefined : BOW_MASKS[traits.bow]
  const bowRows = bow ? bow.length - 1 : 0
  return {
    round,
    depth,
    topRows,
    bow,
    bowRows,
    faceWidth,
    faceHeight,
    width: faceWidth + depth + 2,
    height: 1 + bowRows + topRows + faceHeight + 1,
  }
}

/** Sprite dimensions, without drawing it. */
export function presentSize(traits: PresentDescription): { width: number, height: number } {
  const { width, height } = presentGeometry(traits)
  return { width, height }
}

export function presentSprite(traits: PresentDescription): Sprite {
  const palette = PRESENT_PALETTES.find(p => p.name === traits.palette)!
  const [shadow, base, light] = palette.wrap
  const { round, depth, topRows, bow, bowRows, width, height, faceWidth: fw, faceHeight: fh } = presentGeometry(traits)
  const canvas = new SpriteCanvas(width, height)
  const ox = 1
  const oy = 1 + bowRows
  const faceTop = oy + topRows
  const vertical = traits.ribbon === 'cross' || traits.ribbon === 'vertical'
  const horizontal = traits.ribbon === 'cross' || traits.ribbon === 'horizontal'
  const ribbonWidth = fw >= 9 ? 2 : 1
  const ribbonX = Math.floor((fw - ribbonWidth) / 2)
  const ribbonY = Math.floor((fh - 2) / 2)
  const onVertical = (fx: number) => vertical && fx >= ribbonX && fx < ribbonX + ribbonWidth
  const onHorizontal = (fy: number) => horizontal && fy >= ribbonY && fy < ribbonY + 2

  for (let fy = 0; fy < fh; fy++) {
    for (let fx = 0; fx < fw; fx++) {
      if (round && fy === fh - 1 && (fx === 0 || fx === fw - 1)) continue
      let color: string = base
      if (round && fx >= fw - 2) color = shadow
      else if (round && fx === 0) color = light
      else if (traits.lid && fy === 2) color = shadow
      else if (patternAt(traits.pattern, fx, fy)) color = palette.pattern
      if (onVertical(fx)) color = fx === ribbonX + ribbonWidth - 1 && ribbonWidth > 1 ? palette.ribbon[0] : palette.ribbon[1]
      else if (onHorizontal(fy)) color = fy === ribbonY + 1 ? palette.ribbon[0] : palette.ribbon[1]
      canvas.set(ox + fx, faceTop + fy, color)
    }
  }

  if (round) {
    for (let y = 0; y < topRows; y++) {
      const inset = Math.max(0, 2 - y)
      for (let fx = inset; fx < fw - inset; fx++) {
        const rim = y === topRows - 1
        let color: string = rim ? base : light
        if (onVertical(fx)) color = palette.ribbon[1]
        canvas.set(ox + fx, oy + y, color)
      }
    }
  }
  else {
    for (let y = 0; y < depth; y++) {
      const shift = depth - y
      for (let fx = 0; fx < fw; fx++) {
        let color: string = light
        if (onVertical(fx)) color = palette.ribbon[1]
        if (horizontal && y === Math.floor(depth / 2)) color = palette.ribbon[1]
        canvas.set(ox + fx + shift, oy + y, color)
      }
    }
    for (let c = 0; c < depth; c++) {
      const top = faceTop - c - 1
      for (let fy = 0; fy < fh; fy++) {
        let color: string = shadow
        if (onHorizontal(fy)) color = palette.ribbon[0]
        if (traits.lid && fy === 2) color = INK.ink
        canvas.set(ox + fw + c, top + fy, color)
      }
    }
  }

  if (bow) {
    const bowWidth = bow[0]!.length
    const centre = ox + Math.floor(fw / 2) + Math.floor(depth / 2)
    const left = Math.min(Math.max(1, centre - Math.floor(bowWidth / 2)), width - 1 - bowWidth)
    const top = oy + Math.floor(topRows / 2) - bowRows
    bow.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        const color = bowColor(row[i]!, palette)
        if (color) canvas.set(left + i, top + j, color)
      }
    })
  }

  canvas.outline(INK.ink)
  return canvas.toSprite()
}
