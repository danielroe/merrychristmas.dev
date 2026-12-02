import { describe, expect, it } from 'vitest'
import type { TagBox } from '../../app/composables/useTreeTagPlacement'
import { placeTreeTag, tagUnder, treeTagShift } from '../../app/composables/useTreeTagPlacement'

const view = { width: 1280, height: 656 }
const tag = { width: 288, height: 220 }
const controls: TagBox = { x: 950, y: 596, width: 314, height: 44 }
const stats: TagBox = { x: 16, y: 392, width: 300, height: 248 }
const intro: TagBox = { x: 16, y: 16, width: 384, height: 160 }

function overlaps(a: TagBox, b: TagBox) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

function boxOf(placement: { left: number, top: number }): TagBox {
  return { x: placement.left, y: placement.top, ...tag }
}

describe('tree tag placement', () => {
  it('puts the tag to the right of a gift with room', () => {
    const gift = { x: 600, y: 300, width: 24, height: 24 }
    expect(placeTreeTag(gift, tag, view, [controls, stats, intro])).toEqual({ left: 640, top: 202, side: 'right', clear: true })
  })

  it('keeps the whole tag off the controls, the panels and the edges for a gift in each corner', () => {
    const corners = [{ x: 4, y: 4 }, { x: 1252, y: 4 }, { x: 4, y: 628 }, { x: 1252, y: 628 }, { x: 900, y: 600 }, { x: 330, y: 600 }]
    for (const corner of corners) {
      const gift = { ...corner, width: 24, height: 24 }
      const obstacles = [controls, stats, intro]
      let placement = placeTreeTag(gift, tag, view, obstacles)
      let moved = gift
      if (!placement.clear) {
        const shift = treeTagShift(gift, tag, view, obstacles)
        expect(shift, `a move for ${JSON.stringify(corner)}`).not.toBeNull()
        moved = { ...gift, x: gift.x + shift!.dx, y: gift.y + shift!.dy }
        placement = placeTreeTag(moved, tag, view, obstacles)
      }
      const box = boxOf(placement)
      expect(placement.clear).toBe(true)
      expect(box.x).toBeGreaterThanOrEqual(8)
      expect(box.y).toBeGreaterThanOrEqual(8)
      expect(box.x + box.width).toBeLessThanOrEqual(view.width - 8)
      expect(box.y + box.height).toBeLessThanOrEqual(view.height - 8)
      for (const obstacle of [...obstacles, moved]) expect(overlaps(box, obstacle)).toBe(false)
    }
  })

  it('moves the camera as little as it can', () => {
    const gift = { x: 1000, y: 610, width: 24, height: 24 }
    const shift = treeTagShift(gift, tag, view, [controls])!
    expect(Math.hypot(shift.dx, shift.dy)).toBeLessThan(120)
  })

  it('moves the gift out from under the boxes it is given as under, where the view has room', () => {
    const phone = { width: 320, height: 568 }
    const small = { width: 288, height: 197 }
    const hidden = { x: 16, y: 8, width: 288, height: 205 }
    const shown = [{ x: 212, y: 14, width: 86, height: 54 }, { x: 33, y: 508, width: 271, height: 44 }, { x: 16, y: 356, width: 288, height: 140 }]
    const gift = { x: 150, y: 200, width: 24, height: 24 }
    const shift = treeTagShift(gift, small, phone, shown, [hidden])
    expect(shift).not.toBeNull()
    const moved = { ...gift, x: gift.x + shift!.dx, y: gift.y + shift!.dy }
    expect(overlaps(moved, hidden)).toBe(false)
    const placement = placeTreeTag(moved, small, phone, shown)
    expect(placement.clear).toBe(true)
    expect(overlaps({ x: placement.left, y: placement.top, ...small }, moved)).toBe(false)
  })

  it('finds no move when nothing in the view has room for the tag', () => {
    const small = { width: 320, height: 504 }
    const gift = { x: 150, y: 200, width: 24, height: 24 }
    const panels = [{ x: 16, y: 16, width: 288, height: 165 }, { x: 16, y: 260, width: 288, height: 172 }, { x: 33, y: 444, width: 271, height: 44 }]
    expect(placeTreeTag(gift, tag, small, panels).clear).toBe(false)
    expect(treeTagShift(gift, tag, small, panels)).toBeNull()
  })

  it('says whether a tag is under any obstacle, edges touching or not', () => {
    const box = { x: 100, y: 100, ...tag }
    expect(tagUnder(box, [stats, controls])).toBe(false)
    expect(tagUnder(box, [{ x: 388, y: 100, width: 10, height: 10 }])).toBe(false)
    expect(tagUnder(box, [stats, { x: 387, y: 319, width: 10, height: 10 }])).toBe(true)
    expect(tagUnder(box, [])).toBe(false)
  })
})
