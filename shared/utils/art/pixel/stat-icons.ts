import type { OrnamentDescription, PresentDescription } from '../description'
import type { StatIcon } from '../renderer'
import { pixelGiftSprite } from './gift'
import { INK } from './palette'
import { SpriteCanvas } from './sprite'
import type { Sprite } from './sprite'

const PRESENT: PresentDescription = { kind: 'present', shape: 'cube', pattern: 'plain', palette: 'holly', ribbon: 'cross', bow: 'loops', lid: false, size: 'medium', width: 0.5, height: 0.5 }
const ORNAMENT: OrnamentDescription = { kind: 'ornament', shape: 'bauble', pattern: 'band', palette: 'midnight', cap: 'gold', size: 'large' }

/** A lit bulb on a sprig of branch, as the lights on the tree are drawn. */
function lightSprite(): Sprite {
  const c = new SpriteCanvas(9, 7)
  c.rect(0, 3, 9, 1, INK.pine3)
  for (const [x, y] of [[3, 1], [4, 1], [5, 1], [2, 2], [6, 2], [2, 3], [6, 3], [2, 4], [6, 4], [3, 5], [4, 5], [5, 5]] as const) c.set(x, y, INK.pine4)
  for (const [x, y] of [[4, 2], [3, 3], [4, 3], [5, 3], [4, 4]] as const) c.set(x, y, INK.gold2)
  c.set(4, 2, INK.white)
  return c.toSprite()
}

/** A small tree with a star, three tiers and a trunk. */
function treeSprite(): Sprite {
  const c = new SpriteCanvas(15, 15)
  const rows = [[1, false], [2, false], [3, true], [2, false], [3, false], [4, true], [3, false], [4, false], [5, false], [6, true]] as const
  rows.forEach(([half, edge], k) => {
    const y = k + 2
    for (let x = 7 - half; x <= 7 + half; x++) {
      const shade = x < 7 - half / 2 ? INK.pine3 : x > 7 + half / 2 ? INK.pine1 : INK.pine2
      c.set(x, y, edge && (x - half) % 2 === 0 ? INK.snow1 : shade)
    }
  })
  c.rect(6, 12, 3, 2, INK.bark1)
  c.outline(INK.ink)
  c.set(7, 0, INK.gold3)
  c.set(6, 1, INK.gold2)
  c.set(7, 1, INK.gold3)
  c.set(8, 1, INK.gold2)
  return c.toSprite()
}

/** A Santa hat: a red cone flopped to one side, a white brim and a white bobble. */
export function santaHatSprite(): Sprite {
  const c = new SpriteCanvas(12, 10)
  const rows: [number, number][] = [[6, 7], [5, 8], [4, 8], [3, 8], [2, 9]]
  rows.forEach(([from, to], k) => {
    for (let x = from; x <= to; x++) c.set(x, k + 2, x === from ? INK.red2 : x === to ? INK.red0 : INK.red1)
  })
  c.rect(7, 1, 2, 1, INK.red1)
  c.rect(9, 1, 1, 2, INK.red0)
  c.rect(1, 7, 10, 2, INK.snow0)
  c.rect(1, 8, 10, 1, INK.snow1)
  c.rect(9, 3, 2, 2, INK.snow0)
  c.set(10, 4, INK.snow1)
  c.outline(INK.ink)
  return c.toSprite()
}

export function pixelStatIcon(icon: StatIcon): Sprite {
  switch (icon) {
    case 'light': return lightSprite()
    case 'present': return pixelGiftSprite(PRESENT)
    case 'ornament': return pixelGiftSprite(ORNAMENT)
    case 'tree': return treeSprite()
  }
}
