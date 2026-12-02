import { describe, expect, it } from 'vitest'
import { branchHalfWidth, treeLayout } from '../../shared/utils/art/layout'
import { fairyLights } from '../../shared/utils/art/lights'
import { INK } from '../../shared/utils/art/pixel/palette'
import { packColor } from '../../shared/utils/art/pixel/sprite'
import { hashString } from '../../shared/utils/art/random'
import { TreeScene } from '../../shared/utils/art/scene'
import { artRenderer } from '../../shared/utils/art/style'

describe('fairy lights', () => {
  const small = treeLayout(120, 80)
  const large = treeLayout(50_000, 20_000)

  it('hangs an unlit string when there are no new sponsorships', () => {
    const lights = fairyLights(small, 0)
    expect(lights.slots.length).toBeGreaterThan(20)
    expect(lights.lit).toEqual([])
  })

  it('lights one bulb per new sponsorship while there is room', () => {
    const lights = fairyLights(small, 16)
    expect(lights.lit).toHaveLength(16)
    expect(lights.per).toBe(1)
  })

  it('lets each bulb stand for several when the string is full', () => {
    const lights = fairyLights(small, 8000)
    expect(lights.lit.length).toBeLessThanOrEqual(lights.slots.length)
    expect(lights.lit.length * lights.per).toBeGreaterThanOrEqual(8000)
    expect((lights.lit.length - 1) * lights.per).toBeLessThan(8000)
    const big = fairyLights(large, 8000)
    expect(big.per).toBeLessThan(lights.per)
  })

  it('keeps lit bulbs in place as more arrive', () => {
    const before = new Set(fairyLights(small, 10).lit)
    const after = new Set(fairyLights(small, 11).lit)
    for (const slot of before) expect(after.has(slot)).toBe(true)
  })

  it('hangs every bulb on the branches', () => {
    for (const layout of [small, large, treeLayout(1, 0)]) {
      for (const slot of fairyLights(layout, 0).slots) {
        expect(Math.abs(slot.x)).toBeLessThanOrEqual(branchHalfWidth(layout, slot.y) + 1)
      }
    }
  })

  describe('at every level of detail', () => {
    const ids = Array.from({ length: 3000 }, (_, i) => hashString(`lights:${i}`).toString(16).padStart(8, '0').repeat(3).slice(0, 20))
    const white = packColor(INK.white)
    /** Bulb highlights in the bare tree, as one tile pixel per `step` world pixels. */
    const highlights = (lit: number, step: number) => {
      const scene = new TreeScene([], ids, artRenderer, { newThisChristmas: lit })
      const { branchHeight, tiers } = scene.layout
      const size = Math.ceil((tiers.at(-1)!.half * 2) / step)
      const out = new Uint32Array(size * size)
      scene.rasterise(out, -tiers.at(-1)!.half, 0, size, step, false)
      const found = new Set<string>()
      for (let i = 0; i < out.length; i++) {
        if (out[i] === white && Math.floor(i / size) * step <= branchHeight) found.add(`${(i % size) * step},${Math.floor(i / size) * step}`)
      }
      return found
    }

    it('shows the lights however far out the tree is drawn', () => {
      for (const step of [1, 2, 4, 8, 16]) {
        expect(highlights(8000, step).size, `step ${step}`).toBeGreaterThan(10)
        expect(highlights(0, step).size, `step ${step}`).toBe(0)
      }
    })

    it('draws fewer bulbs further out, never so close that they merge', () => {
      expect(highlights(8000, 16).size).toBeLessThan(highlights(8000, 4).size)
      for (const step of [2, 4, 8, 16]) {
        const points = [...highlights(8000, step)].map(p => p.split(',').map(Number) as [number, number])
        for (const [x, y] of points) {
          const close = points.filter(([a, b]) => Math.max(Math.abs(a - x), Math.abs(b - y)) < 3 * step)
          expect(close).toHaveLength(1)
        }
      }
    })
  })
})
