import type { GiftImage } from '../renderer'
import { INK } from './palette'
import { SpriteCanvas, spritePaths } from './sprite'
import type { Sprite } from './sprite'

/**
 * A plain parcel in brown paper tied with string, filling `width` by `height` art pixels so it
 * can stand in for a present of that size. It has no generated wrapping, pattern or bow.
 */
export function pixelParcelSprite(width: number, height: number): Sprite {
  const w = Math.max(7, width)
  const h = Math.max(7, height)
  const c = new SpriteCanvas(w, h)
  const knot = 2
  const top = 1 + knot
  const left = 1
  const right = w - 2
  const bottom = h - 2
  c.rect(left, top, right - left + 1, bottom - top + 1, INK.kraft1)
  c.rect(left, top, right - left + 1, 1, INK.kraft2)
  c.rect(left, top, 1, bottom - top + 1, INK.kraft2)
  c.rect(right, top + 1, 1, bottom - top, INK.kraft0)
  c.rect(left + 1, bottom, right - left, 1, INK.kraft0)
  const sx = Math.floor((left + right) / 2)
  const sy = Math.floor((top + bottom) / 2)
  c.rect(sx, top, 1, bottom - top + 1, INK.cream)
  c.rect(left, sy, right - left + 1, 1, INK.cream)
  c.set(sx - 1, top - 1, INK.cream)
  c.set(sx + 1, top - 1, INK.cream)
  c.set(sx - 2, top - 2, INK.cream)
  c.set(sx + 2, top - 2, INK.cream)
  c.set(sx, top - 1, INK.kraft2)
  c.outline(INK.ink)
  c.set(left + 1, top + 1, INK.white)
  return c.toSprite()
}

/** The plain parcel as vector paths, at the size of the present it stands in for. */
export function pixelParcelImage(size: { width: number, height: number }): GiftImage {
  const sprite = pixelParcelSprite(size.width, size.height)
  return { width: sprite.width, height: sprite.height, paths: spritePaths(sprite), crisp: true }
}
