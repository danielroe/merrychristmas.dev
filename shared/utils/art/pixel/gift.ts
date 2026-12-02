import type { GiftDescription } from '../description'
import { ornamentSize, ornamentSprite } from './ornament'
import { presentSize, presentSprite } from './present'
import type { Sprite } from './sprite'

export function pixelGiftSprite(d: GiftDescription): Sprite {
  return d.kind === 'present' ? presentSprite(d) : ornamentSprite(d)
}

export function pixelGiftSize(d: GiftDescription): { width: number, height: number } {
  return d.kind === 'present' ? presentSize(d) : ornamentSize(d)
}
