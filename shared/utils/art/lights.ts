import { tierHalfWidth } from './layout'
import type { TreeLayout } from './layout'
import { mix32 } from './random'

/** Distance between bulbs along the string, in world pixels. */
const SPACING = 9

export interface FairyLights {
  /** Every place on the string a bulb can hang, in world pixels, tier by tier. */
  slots: { x: number, y: number, tier: number }[]
  /** Slots with a lit bulb. */
  lit: number[]
  /** New sponsorships each lit bulb represents. */
  per: number
  count: number
}

/**
 * The string of fairy lights on a tree, with one bulb per new sponsorship
 * this Christmas. When there are more sponsorships than places on the
 * string, each bulb represents several, the last one what is left. Slots light up
 * in a fixed order, so a bulb stays where it is when more are added.
 */
export function fairyLights(layout: TreeLayout, count: number): FairyLights {
  const slots: FairyLights['slots'] = []
  layout.tiers.forEach((tier, index) => {
    const y0 = tier.top + (tier.bottom - tier.top) * 0.55
    const half = tierHalfWidth(tier, index, Math.round(y0))
    const sag = Math.max(3, (tier.bottom - tier.top) * 0.18)
    for (let x = -half * 0.82; x <= half * 0.82; x += SPACING) {
      const t = x / half
      slots.push({ x: Math.round(x), y: Math.round(y0 + sag * (1 - t * t) - t * sag * 0.4), tier: index })
    }
  })
  const n = Math.max(0, Math.floor(count))
  const per = slots.length === 0 || n <= slots.length ? 1 : Math.ceil(n / slots.length)
  const bulbs = Math.min(slots.length, Math.ceil(n / per))
  const order = slots.map((_, i) => i).sort((a, b) => mix32(a * 2654435761) - mix32(b * 2654435761) || a - b)
  return { slots, lit: order.slice(0, bulbs).sort((a, b) => a - b), per, count: n }
}
