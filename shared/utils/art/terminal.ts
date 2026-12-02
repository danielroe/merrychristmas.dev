import type { TreeSnapshot } from '../../types/gift'
import { descriptionKey } from './description'
import { farLevels, MAX_FAR_LEVEL, ORNAMENT_CELL } from './far'
import { branchHalfWidth } from './layout'
import { KIND_PRESENT, TreeScene } from './scene'
import { artRenderer } from './style'
import { statRows } from './stats'
import { DEFAULT_LOCALE } from './units'

export interface TerminalTreeOptions {
  /** Width of the output in columns. Defaults to 80. */
  columns?: number
  /** Truecolor half blocks when true (the default), plain characters when false. */
  colour?: boolean
  /** Locale for numbers and the height unit. Defaults to British English. */
  locale?: string
  /** Site address printed under the stats. */
  address?: string
}

const RESET = '\x1B[0m'

function rgb(packed: number): [number, number, number] {
  return [packed & 0xFF, (packed >> 8) & 0xFF, (packed >> 16) & 0xFF]
}

function hexToPacked(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16)
  return ((0xFF << 24) | ((n & 0xFF) << 16) | (n & 0xFF00) | ((n >> 16) & 0xFF)) >>> 0
}

function centre(line: string, columns: number): string {
  return ' '.repeat(Math.max(0, Math.floor((columns - line.length) / 2))) + line
}

/** The stats as lines no wider than `columns`. */
function statLines(snapshot: TreeSnapshot, columns: number, locale: string): string[] {
  const parts = statRows(snapshot.stats, locale).map(row => `${row.value} ${row.label}`)
  const lines: string[] = []
  let line = ''
  for (const part of parts) {
    const next = line ? `${line} · ${part}` : part
    if (next.length > columns && line) {
      lines.push(line)
      line = part
    }
    else {
      line = next
    }
  }
  lines.push(line)
  return lines
}

/** The colour that covers most of a gift's image. */
function mainColour(scene: TreeScene, index: number, cache: Map<string, number>): number {
  const d = scene.descriptions[index]!
  const key = descriptionKey(d)
  let colour = cache.get(key)
  if (colour === undefined) {
    let best = ''
    let most = -1
    for (const path of artRenderer.giftImage(d).paths) {
      const runs = path.d.split('z').length
      if (runs > most && path.color !== '#10142b') {
        most = runs
        best = path.color
      }
    }
    colour = hexToPacked(best || '#ffffff')
    cache.set(key, colour)
  }
  return colour
}

/**
 * The tree drawn as text for a terminal, from a snapshot: the tree and its
 * gifts, the four stats and the site address. With colour, each character is
 * a half block carrying two pixels in truecolor; without, one plain character
 * per cell. When the tree is too big for every gift to show, one gift stands
 * for those around it, as in the far view of the canvas. Deterministic, and
 * needs no canvas or DOM.
 */
export function renderTreeForTerminal(snapshot: TreeSnapshot, options: TerminalTreeOptions = {}): string {
  const columns = Math.max(20, Math.floor(options.columns ?? 80))
  const colour = options.colour ?? true
  const locale = options.locale ?? DEFAULT_LOCALE
  const address = options.address ?? 'merrychristmas.dev'
  const scene = new TreeScene(snapshot.presents, snapshot.ornaments, artRenderer, { newThisChristmas: snapshot.stats.newThisChristmas })
  const layout = scene.layout
  const halfWidth = Math.max(layout.pileRadius, layout.tiers.at(-1)!.half) + 8
  const top = -layout.starRadius * 2 - 4
  const bottom = layout.groundY + layout.pileDepth + 4
  const step = Math.max(1, Math.ceil((halfWidth * 2) / columns))
  const x0 = -Math.round((columns * step) / 2)
  const rows = Math.ceil((bottom - top) / (step * 2))
  const cellHeight = colour ? step : step * 2
  const level = Math.min(MAX_FAR_LEVEL, Math.ceil(Math.log2((2 * step) / ORNAMENT_CELL.width)))
  const shown = level >= 1 ? farLevels(scene).shown[level]! : null
  const lines: string[] = []

  if (colour) {
    const size = Math.max(columns, rows * 2)
    const pixels = new Uint32Array(size * size)
    scene.rasterise(pixels, x0, top, size, step, !shown)
    if (shown) {
      const cache = new Map<string, number>()
      for (const i of shown) {
        const px = Math.floor((scene.left[i]! + scene.width[i]! / 2 - x0) / step)
        const py = Math.floor((scene.top[i]! + scene.height[i]! / 2 - top) / step)
        if (px >= 0 && py >= 0 && px < size && py < size) pixels[py * size + px] = mainColour(scene, i, cache)
      }
    }
    for (let row = 0; row < rows; row++) {
      let line = ''
      let last = ''
      for (let col = 0; col < columns; col++) {
        const [ur, ug, ub] = rgb(pixels[row * 2 * size + col]!)
        const [lr, lg, lb] = rgb(pixels[(row * 2 + 1) * size + col]!)
        const code = `\x1B[38;2;${ur};${ug};${ub}m\x1B[48;2;${lr};${lg};${lb}m`
        line += (code === last ? '' : code) + '▀'
        last = code
      }
      lines.push(line + RESET)
    }
  }
  else {
    const gifts = new Map<number, string>()
    if (shown) {
      for (const i of shown) {
        const col = Math.floor((scene.left[i]! + scene.width[i]! / 2 - x0) / step)
        const row = Math.floor((scene.top[i]! + scene.height[i]! / 2 - top) / cellHeight)
        gifts.set(row * columns + col, scene.kind[i] === KIND_PRESENT ? '#' : 'o')
      }
    }
    for (let row = 0; row < rows; row++) {
      let line = ''
      const y = top + row * cellHeight + cellHeight / 2
      for (let col = 0; col < columns; col++) {
        const x = x0 + col * step + step / 2
        let char = ' '
        const gift = shown ? -1 : scene.hitTest(Math.floor(x), Math.floor(y), Math.floor(step / 2))
        if (Math.hypot(x, y) <= layout.starRadius) char = '*'
        else if (gifts.has(row * columns + col)) char = gifts.get(row * columns + col)!
        else if (gift !== -1) char = scene.kind[gift] === KIND_PRESENT ? '#' : 'o'
        else if (y <= layout.branchHeight && Math.abs(x) <= branchHalfWidth(layout, y)) char = '^'
        else if (y > layout.branchHeight && y < layout.groundY && Math.abs(x) <= layout.trunkWidth / 2) char = '|'
        else if (y >= layout.groundY - cellHeight / 2 && y < layout.groundY + cellHeight / 2) char = '_'
        line += char
      }
      lines.push(line.trimEnd())
    }
    while (lines.length && lines.at(-1) === '') lines.pop()
  }

  lines.push('')
  for (const line of statLines(snapshot, columns, locale)) lines.push(centre(line, columns))
  lines.push(centre(address, columns))
  return `${lines.join('\n')}\n`
}
