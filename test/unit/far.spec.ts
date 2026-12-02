import { describe, expect, it } from 'vitest'
import { farAnchor, farLevelFor, farLevels, MAX_FAR_LEVEL, ORNAMENT_CELL, PRESENT_CELL } from '../../shared/utils/art/far'
import { branchHalfWidth } from '../../shared/utils/art/layout'
import { hashString } from '../../shared/utils/art/random'
import { KIND_PRESENT, TreeScene } from '../../shared/utils/art/scene'
import { artRenderer } from '../../shared/utils/art/style'

const id = (n: number) => [0, 1, 2].map(k => hashString(`far:${n}:${k}`).toString(16).padStart(8, '0')).join('').slice(0, 20)
const presents = Array.from({ length: 6000 }, (_, i) => id(i))
const ornaments = Array.from({ length: 2500 }, (_, i) => id(10_000 + i))
const scene = new TreeScene(presents, ornaments, artRenderer)
const levels = farLevels(scene)

describe('far view', () => {
  it('shows at most one gift of each kind per cell at every level', () => {
    for (let k = 1; k <= MAX_FAR_LEVEL; k++) {
      const seen = new Set<string>()
      for (const i of levels.shown[k]!) {
        const present = scene.kind[i] === KIND_PRESENT
        const cell = present ? PRESENT_CELL : ORNAMENT_CELL
        const a = farAnchor(scene, i)
        const key = `${present}:${Math.floor(a.x / (cell.width * 2 ** k))}:${Math.floor(a.y / (cell.height * 2 ** k))}`
        expect(seen.has(key), key).toBe(false)
        seen.add(key)
      }
    }
  })

  it('keeps every gift shown far away when zooming in', () => {
    for (let k = 2; k <= MAX_FAR_LEVEL; k++) {
      const nearer = new Set(levels.shown[k - 1])
      for (const i of levels.shown[k]!) expect(nearer.has(i)).toBe(true)
      expect(levels.shown[k]!.length).toBeLessThanOrEqual(levels.shown[k - 1]!.length)
    }
    for (const i of levels.shown[3]!) expect(levels.level[i]).toBeGreaterThanOrEqual(3)
  })

  it('keeps the draw order of the full scene', () => {
    const rank = (i: number) => scene.rank[i]!
    for (let k = 1; k <= 4; k++) {
      const list = Array.from(levels.shown[k]!)
      expect(list.map(rank)).toEqual([...list.map(rank)].sort((a, b) => a - b))
    }
  })

  it('chooses the same gifts whatever order the IDs arrive in', () => {
    const shuffled = new TreeScene([...presents].reverse(), [...ornaments].sort(), artRenderer)
    const other = farLevels(shuffled)
    for (let k = 1; k <= 5; k++) {
      expect(new Set(Array.from(other.shown[k]!, i => shuffled.ids[i]))).toEqual(new Set(Array.from(levels.shown[k]!, i => scene.ids[i])))
    }
  })

  it('spreads ornaments evenly over the branches with no pile-up at the edge, at every level', () => {
    const big = new TreeScene(presents.slice(0, 2000), Array.from({ length: 20_000 }, (_, i) => id(50_000 + i)), artRenderer)
    const bigLevels = farLevels(big)
    const layout = big.layout
    const bins = 10
    for (let k = 0; k <= 5; k++) {
      const enlarged = 2 ** k
      const list = k === 0 ? Array.from({ length: 20_000 }, (_, i) => i) : Array.from(bigLevels.shown[k]!).filter(i => big.kind[i] !== KIND_PRESENT)
      const counts = Array.from({ length: bins }, () => 0)
      for (const i of list) {
        const y = farAnchor(big, i).y
        if (y < layout.branchHeight * 0.3 || y > layout.branchHeight * 0.9) continue
        const half = branchHalfWidth(layout, y)
        const reach = (big.width[i]! / 2) * enlarged
        const x = big.ornamentX(i, enlarged)
        expect(Math.abs(x) + reach, `level ${k}: image off the branches`).toBeLessThanOrEqual(half + 1)
        counts[Math.min(bins - 1, Math.floor((Math.abs(x) / Math.max(1, half - reach)) * bins))]!++
      }
      const mean = counts.reduce((a, b) => a + b, 0) / bins
      if (k <= 3) {
        for (const n of counts) {
          expect(n, `level ${k}: ${counts.join(',')}`).toBeLessThan(mean * 1.6)
          expect(n, `level ${k}: ${counts.join(',')}`).toBeGreaterThan(mean * 0.5)
        }
      }
      expect(counts.at(-1)!, `level ${k}: ${counts.join(',')}`).toBeLessThan(mean * 1.6)
    }
  })

  it('hangs ornaments closer to the edge the smaller they are drawn, keeping a small tree full to its edge', () => {
    const small = new TreeScene(presents.slice(0, 120), ornaments.slice(0, 80), artRenderer)
    for (const s of [scene, small]) {
      for (let i = 0; i < s.size; i++) {
        if (s.kind[i] === KIND_PRESENT) continue
        expect(Math.abs(s.ornamentX(i, 1))).toBeGreaterThanOrEqual(Math.abs(s.ornamentX(i, 2)))
        expect(Math.abs(s.ornamentX(i, 2))).toBeGreaterThanOrEqual(Math.abs(s.ornamentX(i, 4)))
        expect(Math.abs(s.left[i]! + s.width[i]! / 2 - s.ornamentX(i, 1))).toBeLessThanOrEqual(1)
      }
    }
    const outer = Array.from({ length: small.size }, (_, i) => i).filter((i) => {
      if (small.kind[i] === KIND_PRESENT) return false
      const y = small.top[i]! + 1
      return Math.abs(small.ornamentX(i, 2)) + small.width[i]! > branchHalfWidth(small.layout, y) * 0.9
    })
    expect(outer.length).toBeGreaterThan(0)
  })

  it('draws the pile as a heap with little bare ground between its presents', () => {
    const { groundY, pileRadius: r, pileDepth, pileHeight } = scene.layout
    for (const s of [1 / 2, 1 / 3, 1 / 4, 1 / 6]) {
      const k = farLevelFor(s, 1)
      const x0 = Math.floor(-r * s)
      const y0 = Math.floor((groundY - pileHeight - 16) * s)
      const width = Math.ceil(2 * r * s) + 1
      const height = Math.ceil((pileHeight + 16 + pileDepth) * s) + 1
      const covered = new Uint8Array(width * height)
      for (const i of levels.shown[k]!) {
        if (scene.kind[i] !== KIND_PRESENT) continue
        const a = farAnchor(scene, i)
        const left = Math.round(a.x * s - scene.width[i]! / 2) - x0
        const top = Math.round(a.y * s - scene.height[i]!) - y0
        for (let y = 0; y < scene.height[i]!; y++) {
          for (let x = 0; x < scene.width[i]!; x++) {
            const px = left + x
            const py = top + y
            if (px >= 0 && py >= 0 && px < width && py < height && scene.rasteriser.covers(i, x, y)) covered[py * width + px] = 1
          }
        }
      }
      let ground = 0
      let bare = 0
      for (let py = 0; py < height; py++) {
        for (let px = 0; px < width; px++) {
          const u = (px + x0 + 0.5) / s / r
          const y = (py + y0 + 0.5) / s
          if (Math.abs(u) > 1 || y < groundY - pileHeight * (1 - u * u) || y > groundY + pileDepth * Math.sqrt(1 - u * u)) continue
          ground++
          if (!covered[py * width + px]) bare++
        }
      }
      expect(bare / ground, `scale ${s}`).toBeLessThan(0.15)
    }
  })

  it('switches to the far view only below the readable scale', () => {
    expect(farLevelFor(1, 1)).toBe(-1)
    expect(farLevelFor(4, 2)).toBe(-1)
    expect(farLevelFor(1 / 2, 1)).toBe(1)
    expect(farLevelFor(1 / 3, 1)).toBe(2)
    expect(farLevelFor(1, 2)).toBe(1)
    expect(farLevelFor(1 / 32, 1)).toBe(5)
  })
})
