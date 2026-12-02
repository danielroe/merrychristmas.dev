import { describe, expect, it } from 'vitest'
import { giftDescription } from '../../shared/utils/art/description'
import { parcelImage } from '../../shared/utils/art/parcel'
import { INK, PRESENT_PALETTES } from '../../shared/utils/art/pixel/palette'
import { artRenderer } from '../../shared/utils/art/style'

const ids = Array.from({ length: 40 }, (_, i) => (i * 2654435761 >>> 0).toString(16).padStart(20, 'a').slice(-20))

describe('the plain parcel', () => {
  it('is exactly the size of the present it stands in for', () => {
    for (const id of ids) {
      const size = artRenderer.giftSize(giftDescription(id, 'present'))
      const parcel = parcelImage(size)
      expect({ width: parcel.width, height: parcel.height }).toEqual(size)
    }
  })

  it('is plain brown paper and string, in none of the generated wrappings', () => {
    const colors = new Set(parcelImage({ width: 14, height: 16 }).paths.map(path => path.color))
    expect(colors).toEqual(new Set([INK.ink, INK.kraft0, INK.kraft1, INK.kraft2, INK.cream, INK.white]))
    for (const palette of PRESENT_PALETTES) {
      expect(palette.wrap.every(color => colors.has(color)) && colors.has(palette.ribbon[1])).toBe(false)
    }
  })
})
