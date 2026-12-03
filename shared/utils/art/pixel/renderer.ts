import type { ArtRenderer, GiftImage, Rect } from '../renderer'
import type { TreeScene } from '../scene'
import { pixelGiftSize, pixelGiftSprite } from './gift'
import { INK } from './palette'
import { PixelRasteriser } from './rasteriser'
import { spritePaths } from './sprite'
import { pixelStatIcon, santaHatSprite } from './stat-icons'
import type { Sprite } from './sprite'

function toImage(sprite: Sprite): GiftImage {
  return { width: sprite.width, height: sprite.height, paths: spritePaths(sprite), crisp: true }
}

/** Part of a scene as a sprite, one sprite pixel for every `step` by `step` world pixels. */
function sceneSprite(scene: TreeScene, step: number, area: { x: number, y: number, width: number, height: number }, clear?: Rect): Sprite {
  const width = Math.ceil(area.width / step)
  const height = Math.ceil(area.height / step)
  const size = Math.max(width, height)
  const packed = new Uint32Array(size * size)
  scene.rasterise(packed, area.x, area.y, size, step, true, clear)
  const colors: string[] = []
  const lookup = new Map<number, number>()
  const pixels = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = packed[y * size + x]!
      let index = lookup.get(c)
      if (index === undefined) {
        colors.push(`#${[c & 0xFF, (c >> 8) & 0xFF, (c >> 16) & 0xFF].map(v => v.toString(16).padStart(2, '0')).join('')}`)
        index = colors.length
        lookup.set(c, index)
      }
      pixels[y * width + x] = index
    }
  }
  return { width, height, colors, pixels }
}

/** Pixel art: sprites on a small grid, meant to be scaled by whole numbers. */
export const pixelRenderer: ArtRenderer = {
  name: 'pixel',
  canvas: {
    background: INK.night0,
    snow: INK.snow0,
    sparkle: INK.gold3,
    hover: INK.snow0,
    selection: INK.gold3,
    outline: INK.ink,
    flash: INK.red2,
  },
  giftSize: pixelGiftSize,
  giftImage: d => toImage(pixelGiftSprite(d)),
  statIcon: icon => toImage(pixelStatIcon(icon)),
  santaImage: () => toImage(santaHatSprite()),
  createRasteriser: scene => new PixelRasteriser(scene),
  sceneImage: (scene, area, detail, clear) => toImage(sceneSprite(scene, Math.max(1, Math.round(detail)), area, clear)),
}
