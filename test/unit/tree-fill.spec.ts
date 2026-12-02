import { describe, expect, it } from 'vitest'
import { fillScale } from '../../app/composables/useTreeView'

describe('whole-tree fill scale', () => {
  it('steps by sixteenths above 1', () => {
    expect(fillScale(2.2)).toBe(2.1875)
    expect(fillScale(1.0624)).toBe(1)
    expect(fillScale(1.0625)).toBe(1.0625)
    expect(fillScale(3.99)).toBe(3.9375)
  })

  it('keeps one over a multiple of 1/64 below 1', () => {
    expect(fillScale(0.5)).toBe(0.5)
    expect(fillScale(0.7)).toBe(64 / 92)
    expect(fillScale(0.999)).toBe(64 / 65)
  })

  it('is never above the scale asked for, and never below the quarter under it', () => {
    for (let scale = 1; scale <= 16; scale += 1 / 256) {
      expect(fillScale(scale)).toBeLessThanOrEqual(scale)
      expect(fillScale(scale)).toBeGreaterThanOrEqual(Math.floor(scale * 4) / 4)
      expect(fillScale(scale) * 16 % 1).toBe(0)
    }
  })
})
