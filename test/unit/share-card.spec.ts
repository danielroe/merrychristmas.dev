import { describe, expect, it } from 'vitest'
import type { Gift } from '../../shared/types/gift'
import { INK } from '../../shared/utils/art/pixel/palette'
import { boldWidth, fitLogin, giftCard, homeCard, MAX_PILE_PRESENTS, personCard, presentsCard, resultCard, SHARE_CARD } from '../../shared/utils/art/share-card'
import type { PiledPresent } from '../../shared/utils/art/share-card'
import type { GiftImage } from '../../shared/utils/art/renderer'
import { CUSTOM_MESSAGE_MAX_LENGTH, ORNAMENT_MESSAGES } from '../../shared/utils/ornament-messages'

const LONGEST_MESSAGE = `“${Object.values(ORNAMENT_MESSAGES).sort((a, b) => b.length - a.length)[0]}”`
const LONG = 'a-maintainer-with-a-very-long-login-nam'
const party = (login: string) => ({ login, type: 'User' as const, avatarUrl: '' })

function gift(id: string, kind: 'present' | 'ornament', to: string, from: string | null): Gift {
  const base = { id, placedAt: '2026-12-02T00:00:00.000Z', to: party(to) }
  if (kind === 'present') return from ? { ...base, kind, anonymous: false, from: party(from), since: 2019, isNew: false } : { ...base, kind, anonymous: true }
  return from ? { ...base, kind, anonymous: false, from: party(from), message: 'time' } : { ...base, kind, anonymous: true, message: 'time' }
}

const ids = Array.from({ length: 40 }, (_, i) => (i * 2654435761 >>> 0).toString(16).padStart(8, '0').repeat(3).slice(0, 20))

/** Each pixel of an image, as its column, row and colour. */
function nightPixels(image: GiftImage): [number, number, string][] {
  const found: [number, number, string][] = []
  for (const { color, d } of image.paths) {
    for (const run of d.matchAll(/M(-?\d+) (-?\d+)h(\d+)v1h-\d+z/g)) {
      for (let i = 0; i < Number(run[3]); i++) found.push([Number(run[1]) + i, Number(run[2]), color])
    }
  }
  return found
}

/** The y of a drawn gift's bottom edge. */
function foot(present: PiledPresent): number {
  return present.y + present.image.height * present.scale
}

/** Whether two drawn gifts share any of the image's pixels. */
function touch(a: PiledPresent, b: PiledPresent): boolean {
  return Math.min(a.x + a.image.width * a.scale, b.x + b.image.width * b.scale) > Math.max(a.x, b.x)
    && Math.min(foot(a), foot(b)) > Math.max(a.y, b.y)
}

describe('fitLogin', () => {
  it('sets a short login on one line at the largest size', () => {
    expect(fitLogin('z', 456, 64, 44, 26)).toEqual({ size: 64, lines: ['z'] })
    expect(fitLogin('snowdrift', 456, 64, 44, 26)).toEqual({ size: 64, lines: ['snowdrift'] })
  })

  it('breaks a long login over two lines at a hyphen, every line within the width', () => {
    const fitted = fitLogin(LONG, 456, 64, 44, 26)
    expect(fitted.lines).toHaveLength(2)
    expect(fitted.lines.join('')).toBe(LONG)
    expect(fitted.lines[0]).toMatch(/-$/)
    expect(fitted.size).toBeGreaterThanOrEqual(40)
    for (const line of fitted.lines) expect(boldWidth(line) * fitted.size).toBeLessThanOrEqual(456)
  })

  it('fits the widest possible logins on two lines of the tag', () => {
    const card = giftCard(gift(ids[0]!, 'present', 'W'.repeat(39), 'M'.repeat(39)), '')
    const content = card.tag.width - card.tag.padStart - card.tag.padEnd
    for (const fitted of [card.to, card.from!]) {
      expect(fitted.size).toBeGreaterThanOrEqual(25)
      expect(fitted.lines).toHaveLength(2)
      for (const line of fitted.lines) expect(boldWidth(line) * fitted.size).toBeLessThanOrEqual(content)
    }
  })
})

describe('giftCard', () => {
  const cases = ids.flatMap(id => [
    gift(id, 'present', LONG, 'a-sender-whose-login-is-also-very-lon'),
    gift(id, 'ornament', 'the-open-source-collective-of-long-nam', null),
    gift(id, 'present', 'z', 'x1'),
    gift(id, 'ornament', 'q', 'mitten'),
  ])

  it('draws every gift whole, at a whole scale, beside its tag and inside the image', () => {
    for (const g of cases) {
      const card = giftCard(g, 'Sponsoring since 2019')
      const { image, x, y, scale } = card.gift
      expect(Number.isInteger(scale)).toBe(true)
      expect(Math.max(image.width, image.height) * scale).toBeGreaterThanOrEqual(280)
      expect(x).toBeGreaterThanOrEqual(0)
      expect(y).toBeGreaterThanOrEqual(0)
      expect(x + image.width * scale).toBeLessThan(card.tag.x)
      expect(y + image.height * scale).toBeLessThanOrEqual(SHARE_CARD.height)
      expect(card.tag.x + card.tag.width).toBeLessThanOrEqual(SHARE_CARD.width)
    }
  })

  it('rests a present on the snow and hangs an ornament from the top edge', () => {
    const bottoms = new Set(ids.map((id) => {
      const { gift: drawn, hanger } = giftCard(gift(id, 'present', 'z', 'x1'), '')
      expect(hanger).toBeNull()
      return drawn.y + drawn.image.height * drawn.scale
    }))
    expect(bottoms.size).toBe(1)
    expect([...bottoms][0]).toBeGreaterThan(SHARE_CARD.height * 0.8)
    const ornament = giftCard(gift(ids[0]!, 'ornament', 'z', 'x1'), '')
    expect(ornament.hanger!.height).toBeGreaterThan(ornament.gift.y)
    expect(ornament.hanger!.x).toBeGreaterThan(ornament.gift.x)
    expect(ornament.hanger!.x).toBeLessThan(ornament.gift.x + ornament.gift.image.width * ornament.gift.scale)
  })

  it('ties the string from behind the gift to the tag at the height of the gift', () => {
    for (const g of cases) {
      const { gift: drawn, string, tag } = giftCard(g, LONGEST_MESSAGE)
      expect(string.x).toBeLessThan(drawn.x + drawn.image.width * drawn.scale)
      expect(string.x + string.width).toBeGreaterThan(tag.x)
      expect(string.y).toBeGreaterThan(drawn.y)
      expect(string.y).toBeLessThan(drawn.y + drawn.image.height * drawn.scale)
    }
  })

  it('sets a long message of the sender\'s own smaller, so the tag stays clear of the wordmark and the bottom edge', () => {
    const own = `“${'Thank you, '.repeat(10).slice(0, CUSTOM_MESSAGE_MAX_LENGTH)}”`
    for (const g of [gift(ids[0]!, 'ornament', LONG, 'a-sender-whose-login-is-also-very-lon'), gift(ids[1]!, 'ornament', 'z', 'x1')]) {
      const card = giftCard(g, own)
      expect(card.tag.middle - card.tag.height / 2).toBeGreaterThanOrEqual(96 - card.unit / 2)
      expect(card.tag.middle + card.tag.height / 2).toBeLessThanOrEqual(SHARE_CARD.height - 24 + card.unit / 2)
    }
    expect(giftCard(gift(ids[0]!, 'ornament', LONG, 'a-sender-whose-login-is-also-very-lon'), own).line).toBeLessThan(30)
    expect(giftCard(gift(ids[0]!, 'ornament', LONG, 'a-sender-whose-login-is-also-very-lon'), LONGEST_MESSAGE).line).toBe(30)
  })

  it('leaves the sender out of a gift from Santa', () => {
    expect(giftCard(gift(ids[0]!, 'present', 'z', null), 'A sponsorship').from).toBeNull()
    expect(giftCard(gift(ids[0]!, 'ornament', 'z', null), LONGEST_MESSAGE).from).toBeNull()
  })

  it('always gives the same gift the same image', () => {
    const g = gift(ids[3]!, 'ornament', 'snowdrift', 'mitten')
    expect(giftCard(g, LONGEST_MESSAGE)).toEqual(giftCard(g, LONGEST_MESSAGE))
  })
})

describe('homeCard', () => {
  it('covers the whole image with the scene', () => {
    const card = homeCard()
    expect(card.scene.width * card.unit).toBe(SHARE_CARD.width)
    expect(card.scene.height * card.unit).toBeGreaterThanOrEqual(SHARE_CARD.height)
  })
})

describe('presentsCard', () => {
  const pile = (count: number) => ids.slice(0, count).concat(Array.from({ length: Math.max(0, count - ids.length) }, (_, i) => (i * 40503 >>> 0).toString(16).padStart(20, 'a')))

  it.each([1, 2, 3, 7, 12, 30, 90])('keeps a pile of %i presents inside the image, on the snow and clear of the text', (count) => {
    const card = presentsCard('mitten', pile(count))
    expect(card.presents).toHaveLength(Math.min(count, MAX_PILE_PRESENTS))
    const bottoms = card.presents.map(p => p.y + p.image.height * p.scale)
    expect(Math.max(...bottoms)).toBeLessThanOrEqual(SHARE_CARD.height)
    for (const present of card.presents) {
      expect(Number.isInteger(present.scale)).toBe(true)
      expect(present.x).toBeGreaterThanOrEqual(card.text.x + card.text.width)
      expect(present.x + present.image.width * present.scale).toBeLessThanOrEqual(SHARE_CARD.width)
      expect(present.y).toBeGreaterThanOrEqual(100)
    }
  })

  it('draws a large pile smaller, and a single present large', () => {
    const one = presentsCard('mitten', pile(1)).presents[0]!
    const many = presentsCard('mitten', pile(30)).presents
    expect(one.image.height * one.scale).toBeGreaterThan(SHARE_CARD.height / 2)
    expect(one.scale).toBeGreaterThan(many[0]!.scale)
    expect(many[0]!.scale).toBeGreaterThanOrEqual(4)
  })

  it('always gives the same sender the same image, whatever the order of their presents', () => {
    const card = presentsCard('Mitten', pile(12))
    expect(presentsCard('Mitten', [...pile(12)].reverse())).toEqual(card)
    expect(card.night).toEqual(presentsCard('mitten', pile(12)).night)
  })

  it('rests every present on the ground or on a present drawn over its base', () => {
    const card = presentsCard('mitten', pile(20))
    const ground = Math.max(...card.presents.map(foot))
    for (const [index, present] of card.presents.entries()) {
      const bottom = foot(present)
      const supported = bottom === ground || card.presents.slice(index + 1).some(other => other.y < bottom
        && foot(other) > bottom
        && Math.min(present.x + present.image.width * present.scale, other.x + other.image.width * other.scale) - Math.max(present.x, other.x) > present.scale)
      expect(supported, `the present at ${present.x},${present.y} rests on nothing`).toBe(true)
    }
  })

  it('stands a few presents side by side on the snow', () => {
    for (const count of [2, 3, 4, 5]) {
      const card = presentsCard('mitten', pile(count))
      const bottoms = card.presents.map(foot)
      expect(new Set(bottoms).size, `${count} presents should stand on one row`).toBe(1)
      for (const present of card.presents) {
        expect(card.presents.some(other => other !== present && touch(present, other)), `the present at ${present.x},${present.y} of ${count} overlaps no other`).toBe(true)
      }
    }
  })

  it('piles more presents up into a heap, against each other', () => {
    for (const count of [6, 7, 12, 30]) {
      const card = presentsCard('mitten', pile(count))
      const bottoms = card.presents.map(foot)
      expect(Math.min(...bottoms), `the ${count} presents all stand on the ground`).toBeLessThan(Math.max(...bottoms))
      for (const present of card.presents) {
        expect(card.presents.some(other => other !== present && touch(present, other)), `the present at ${present.x},${present.y} of ${count} overlaps no other`).toBe(true)
      }
    }
  })

  it('fits the widest login in the text column', () => {
    const card = presentsCard('W'.repeat(39), pile(3))
    for (const line of card.login.lines) expect(boldWidth(line) * card.login.size).toBeLessThanOrEqual(card.text.width)
    expect(card.login.size).toBeGreaterThanOrEqual(25)
    expect(card.login.lines).toHaveLength(2)
  })

  it('keeps the stars off the text', () => {
    let outside = 0
    for (const login of ['mitten', 'z', LONG, 'W'.repeat(39), ...Array.from({ length: 20 }, (_, i) => `sender-${i}`)]) {
      const card = presentsCard(login, pile(12))
      for (const [x, y, colour] of nightPixels(card.night)) {
        if (colour !== INK.gold3 && colour !== INK.snow1) continue
        const inText = x * card.unit >= card.text.x && x * card.unit < card.text.x + card.text.width
          && y * card.unit >= card.text.y && y * card.unit < card.text.y + card.text.height
        expect(inText, `a star at ${x},${y} falls on the text of ${login}`).toBe(false)
        outside++
      }
    }
    expect(outside).toBeGreaterThan(0)
  })
})

describe('personCard', () => {
  const items = [
    gift(ids[0]!, 'present', LONG, 'a-sender-whose-login-is-also-very-lon'),
    gift(ids[1]!, 'present', LONG, null),
    gift(ids[2]!, 'ornament', LONG, 'mitten'),
    gift(ids[3]!, 'ornament', LONG, null),
  ]

  it('draws every gift whole, at a whole scale, clear of the tag and inside the image', () => {
    const card = personCard(LONG, items)
    expect(card.to.lines.join('')).toBe(LONG)
    for (const gift of card.gifts) {
      expect(Number.isInteger(gift.scale)).toBe(true)
      expect(gift.x).toBeGreaterThanOrEqual(0)
      expect(gift.y).toBeGreaterThanOrEqual(0)
      expect(gift.x + gift.image.width * gift.scale).toBeLessThanOrEqual(card.tag.x)
      expect(gift.y + gift.image.height * gift.scale).toBeLessThanOrEqual(SHARE_CARD.height)
    }
    expect(card.tag.x + card.tag.width).toBeLessThanOrEqual(SHARE_CARD.width)
    expect(card.tag.middle - card.tag.height / 2).toBeGreaterThanOrEqual(0)
    expect(card.tag.middle + card.tag.height / 2).toBeLessThanOrEqual(SHARE_CARD.height)
  })

  it('hangs ornaments from a garland above the pile, centred over it', () => {
    const card = personCard('snowdrift', items)
    expect(card.garland).not.toBeNull()
    expect(card.hangers).toHaveLength(2)
    for (const hanger of card.hangers) {
      expect(hanger.y).toBe(card.garland!.y)
      expect(hanger.height).toBeGreaterThan(0)
      expect(hanger.x).toBeGreaterThan(card.garland!.x)
      expect(hanger.x).toBeLessThan(card.garland!.x + card.garland!.width)
    }
    const presents = card.gifts.slice(0, card.gifts.length - card.hangers.length)
    const centre = (Math.min(...presents.map(p => p.x)) + Math.max(...presents.map(p => p.x + p.image.width * p.scale))) / 2
    expect(Math.abs(card.garland!.x + card.garland!.width / 2 - centre)).toBeLessThanOrEqual(24)
    expect(Math.abs((card.hangers[0]!.x + card.hangers.at(-1)!.x) / 2 - centre)).toBeLessThanOrEqual(24)
  })

  it('heaps up to twelve of their presents against each other, in more than one layer', () => {
    const many = Array.from({ length: 15 }, (_, i) => gift(ids[i]!, 'present', LONG, 'mitten'))
    const card = personCard('snowdrift', many)
    expect(card.gifts).toHaveLength(12)
    const bottoms = card.gifts.map(foot)
    expect(Math.min(...bottoms)).toBeLessThan(Math.max(...bottoms))
    for (const present of card.gifts) {
      expect(card.gifts.some(other => other !== present && touch(present, other)), `the present at ${present.x},${present.y} overlaps no other`).toBe(true)
    }
  })

  it('draws the one present of a page with a single gift large', () => {
    const card = personCard('snowdrift', [gift(ids[0]!, 'present', LONG, 'mitten')])
    const [present] = card.gifts
    expect(foot(present!) - present!.y).toBeGreaterThan(SHARE_CARD.height / 3)
    expect(present!.x).toBeGreaterThanOrEqual(0)
    expect(present!.x + present!.image.width * present!.scale).toBeLessThanOrEqual(card.tag.x)
  })

  it('covers the whole image with the night scene, and always gives one person the same image', () => {
    const card = personCard('snowdrift', items)
    expect(card.night.width * card.unit).toBe(SHARE_CARD.width)
    expect(card.night.height * card.unit).toBeGreaterThanOrEqual(SHARE_CARD.height)
    expect(personCard('snowdrift', items)).toEqual(card)
  })
})

describe('resultCard', () => {
  it('covers the whole image with a scene of its own', () => {
    const card = resultCard('a-card')
    expect(card.scene.width * card.unit).toBe(SHARE_CARD.width)
    expect(card.scene.height * card.unit).toBeGreaterThanOrEqual(SHARE_CARD.height)
    expect(resultCard('a-card')).toEqual(card)
    expect(resultCard('another-card')).not.toEqual(card)
  })
})
