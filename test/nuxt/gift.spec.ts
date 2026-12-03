import { describe, expect, it } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError } from '#imports'
import type { AnonymousGift, Gift, OpenOrnament, OpenPresent } from '#shared/types/gift'
import TreeTag from '~/components/tree/Tag.vue'
import TreeSprite from '~/components/tree/Sprite.vue'
import TreeStats from '~/components/tree/Stats.vue'
import GiftPage from '~/pages/gift/[id].vue'
import GiftOgImage from '~/components/OgImage/Gift.takumi.vue'
import HomeOgImage from '~/components/OgImage/Home.takumi.vue'
import { WORDMARK_GLYPHS } from '#shared/utils/wordmark'
import { useGiftLookup } from '~/composables/useGiftApi'

const present: OpenPresent = {
  id: 'aaaaaaaaaaaaaaaaaaaa',
  kind: 'present',
  placedAt: '2026-12-02T00:00:00.000Z',
  anonymous: false,
  to: { login: 'reindeer-games', type: 'Organization', avatarUrl: '/a.png' },
  from: { login: 'cocoa-lover', type: 'User', avatarUrl: '/b.png' },
  since: 2021,
  isNew: true,
}

const ornament: OpenOrnament = {
  id: 'bbbbbbbbbbbbbbbbbbbb',
  kind: 'ornament',
  placedAt: '2026-12-03T00:00:00.000Z',
  anonymous: false,
  to: { login: 'tinsel-dev', type: 'User', avatarUrl: '/c.png' },
  from: { login: 'mitten', type: 'User', avatarUrl: '/d.png' },
  message: 'unstuck',
}

const anonymous: AnonymousGift = {
  id: 'cccccccccccccccccccc',
  kind: 'present',
  placedAt: '2026-12-04T00:00:00.000Z',
  anonymous: true,
  to: { login: 'snow-angel', type: 'User', avatarUrl: '/e.png' },
}

const leaky = {
  ...anonymous,
  id: 'dddddddddddddddddddd',
  from: { login: 'leaked-sender', type: 'User', avatarUrl: '/leaked.png' },
  since: 1999,
  isNew: true,
} as unknown as Gift

const listedOrnament: OpenOrnament = { ...ornament, id: 'eeeeeeeeeeeeeeeeeeee', to: { ...ornament.to, hasSponsorsListing: true } }

registerEndpoint(`/api/gifts/${present.id}`, () => present)
registerEndpoint(`/api/gifts/${ornament.id}`, () => ornament)
registerEndpoint(`/api/gifts/${listedOrnament.id}`, () => listedOrnament)
registerEndpoint(`/api/gifts/${anonymous.id}`, () => anonymous)
registerEndpoint(`/api/gifts/${leaky.id}`, () => leaky)

const lookupHit = '11111111111111111111'
const lookupMissing = '22222222222222222222'
const lookupFlaky = '33333333333333333333'
let hitCalls = 0
let flakyCalls = 0
registerEndpoint(`/api/gifts/${lookupHit}`, () => {
  hitCalls++
  return { ...present, id: lookupHit }
})
registerEndpoint(`/api/gifts/${lookupMissing}`, () => {
  throw createError({ statusCode: 404 })
})
registerEndpoint(`/api/gifts/${lookupFlaky}`, () => {
  flakyCalls++
  if (flakyCalls <= 2) throw createError({ statusCode: 500 })
  return { ...present, id: lookupFlaky }
})

describe('gift tag', () => {
  it('shows recipient and sender as links to GitHub, the start year and the new flag for an open present', async () => {
    const tag = await mountSuspended(TreeTag, { props: { gift: present } })
    expect(tag.find('.visually-hidden').text()).toBe('Present for reindeer-games')
    expect(tag.findAll('dt').map(dt => dt.text())).toEqual(['To', 'From'])
    expect(tag.findAll('a').map(a => [a.text(), a.attributes('href'), a.attributes('target')])).toEqual([
      ['reindeer-games', 'https://github.com/reindeer-games', undefined],
      ['cocoa-lover', 'https://github.com/cocoa-lover', undefined],
    ])
    expect(tag.text()).not.toMatch(/organi[sz]ation/i)
    const visible = tag.element.cloneNode(true) as HTMLElement
    for (const hidden of visible.querySelectorAll('.visually-hidden')) hidden.remove()
    expect(visible.textContent!.split('reindeer-games')).toHaveLength(2)
    expect(tag.text()).toContain('Sponsoring since 2021')
    expect(tag.text()).toContain('new this Christmas')
  })

  it('asks GitHub for avatars that fit their 20 pixel slot, keeping the slot reserved and the image lazy', async () => {
    const to = 'https://avatars.githubusercontent.com/u/1?v=4'
    const from = 'https://avatars.githubusercontent.com/u/2?v=4'
    const tag = await mountSuspended(TreeTag, { props: { gift: { ...present, to: { ...present.to, avatarUrl: to }, from: { ...present.from, avatarUrl: from } } } })
    expect(tag.findAll('img').map(img => img.attributes())).toMatchObject([to, from].map(avatar => ({ src: `${avatar}&s=40`, srcset: `${avatar}&s=40 2x, ${avatar}&s=60 3x`, width: '20', height: '20', loading: 'lazy' })))
  })

  it('shows the preset message for an open ornament', async () => {
    const tag = await mountSuspended(TreeTag, { props: { gift: ornament } })
    expect(tag.text()).toContain('Ornament for tinsel-dev')
    expect(tag.text()).toContain('Your work got me unstuck this year.')
  })

  it('shows the recipient and Santa for an anonymous gift, and never the sender or start year, even if the data carries them', async () => {
    const tag = await mountSuspended(TreeTag, { props: { gift: leaky } })
    expect(tag.find('.visually-hidden').text()).toBe('Present for snow-angel')
    expect(tag.findAll('dt').map(dt => dt.text())).toEqual(['To', 'From'])
    const [to, from] = tag.findAll('dd')
    expect(to!.find('a').attributes('href')).toBe('https://github.com/snow-angel')
    expect(to!.find('img').attributes('alt')).toBe('')
    expect(from!.text()).toBe('Santa')
    expect(from!.find('svg').attributes('aria-hidden')).toBe('true')
    expect(from!.find('a').exists()).toBe(false)
    expect(tag.findAll('img')).toHaveLength(1)
    expect(tag.html()).not.toMatch(/leaked|1999|Sponsoring|new this Christmas/)
    expect(tag.find('.tree-tag__line').text()).toBe('A sponsorship')
  })

  it('shows an anonymous ornament\'s message', async () => {
    const tag = await mountSuspended(TreeTag, { props: { gift: { ...ornament, anonymous: true, from: undefined } as unknown as Gift } })
    expect(tag.text()).toContain('Your work got me unstuck this year.')
    expect(tag.text()).not.toContain('mitten')
  })
})

describe('gift page', () => {
  it('shows an open present with its names', async () => {
    const page = await mountSuspended(GiftPage, { route: `/gift/${present.id}` })
    expect(page.find('h1').text()).toBe('Present for reindeer-games')
    expect(page.text()).toContain('cocoa-lover')
    expect(page.text()).not.toMatch(/organi[sz]ation/i)
    expect(useGiftText().summary(present)).toBe('Present for reindeer-games from cocoa-lover, sponsoring since 2021, new this Christmas.')
  })

  it('shows the day it was placed on a ribbon across the stage', async () => {
    const page = await mountSuspended(GiftPage, { route: `/gift/${present.id}` })
    const ribbon = page.find('.gift__stage time')
    expect(ribbon.attributes('datetime')).toBe(present.placedAt)
    expect(ribbon.find('[aria-hidden="true"]').text()).toBe('Dec 2')
    expect(ribbon.find('.visually-hidden').text()).toBe('Placed on 2 December 2026')
    expect(page.find('.gift__meta').text()).not.toContain('Placed on')
  })

  it('links to every gift for the recipient, to sponsoring them, and to finding the people you depend on', async () => {
    const page = await mountSuspended(GiftPage, { route: `/gift/${present.id}` })
    const links = page.findAll('.gift__actions a')
    expect(links.map(a => [a.text(), a.attributes('href')])).toEqual([
      ['Show on the tree', `/?gift=${present.id}`],
      ['All gifts for reindeer-games', '/to/reindeer-games'],
      ['Sponsor reindeer-games on GitHub', 'https://github.com/sponsors/reindeer-games'],
      ['Find the people you depend on', '/discover'],
    ])
    expect(page.findAll('.gift__actions .button')).toHaveLength(4)
  })

  it('links to sponsoring an ornament\'s recipient only when they are known to have a Sponsors listing', async () => {
    const unknown = await mountSuspended(GiftPage, { route: `/gift/${ornament.id}` })
    expect(unknown.findAll('.gift__actions a').map(a => a.text())).toEqual(['Show on the tree', 'All gifts for tinsel-dev', 'Find the people you depend on'])
    const listed = await mountSuspended(GiftPage, { route: `/gift/${listedOrnament.id}` })
    expect(listed.findAll('.gift__actions a').map(a => a.text())).toEqual(['Show on the tree', 'All gifts for tinsel-dev', 'Sponsor tinsel-dev on GitHub', 'Find the people you depend on'])
  })

  it('links to sponsoring the recipient of a present from Santa', async () => {
    const page = await mountSuspended(GiftPage, { route: `/gift/${anonymous.id}` })
    expect(page.find('a[href="https://github.com/sponsors/snow-angel"]').text()).toBe('Sponsor snow-angel on GitHub')
  })

  it('names the recipient and Santa for an anonymous present', async () => {
    const page = await mountSuspended(GiftPage, { route: `/gift/${anonymous.id}` })
    expect(page.find('h1').text()).toBe('Present for snow-angel')
    expect(page.text()).toMatch(/To\s*snow-angel/)
    expect(page.text()).toMatch(/From\s*Santa/)
    expect(useGiftText().summary(anonymous)).toBe('Present for snow-angel from Santa.')
  })

  it('never names the sender when an anonymous gift wrongly carries one', async () => {
    const page = await mountSuspended(GiftPage, { route: `/gift/${leaky.id}` })
    expect(page.html()).not.toMatch(/leaked|1999/)
    expect(document.title).not.toContain('leaked')
  })
})

describe('gift lookup', () => {
  it('shares one request, keeps hits and removed gifts, and retries after an error', async () => {
    const lookup = useGiftLookup()
    const [a, b] = await Promise.all([lookup.load(lookupHit), lookup.load(lookupHit)])
    expect(a?.id).toBe(lookupHit)
    expect(b).toBe(a)
    expect(hitCalls).toBe(1)
    expect(lookup.cached(lookupHit)).toBe(a)

    expect(await lookup.load(lookupMissing)).toBeNull()
    expect(lookup.cached(lookupMissing)).toBeNull()

    await expect(lookup.load(lookupFlaky)).rejects.toBeTruthy()
    expect(lookup.cached(lookupFlaky)).toBeUndefined()
    expect((await lookup.load(lookupFlaky))?.id).toBe(lookupFlaky)
    expect(await lookup.load('not-an-id')).toBeNull()
  })
})

describe('gift OG image', () => {
  const words = (og: Awaited<ReturnType<typeof mountSuspended<typeof GiftOgImage>>>) => og.findAll('div').filter(div => !div.find('div').exists()).map(div => div.text()).filter(Boolean)

  it('carries the tag of a public present: to, from and the start year', async () => {
    const og = await mountSuspended(GiftOgImage, { props: { id: present.id } })
    expect(words(og)).toEqual(['To', 'reindeer-games', 'From', 'cocoa-lover', 'Sponsoring since 2021, new this Christmas', 'merrychristmas.dev'])
  })

  it('carries the tag of a public ornament: to, from and the message', async () => {
    const og = await mountSuspended(GiftOgImage, { props: { id: ornament.id } })
    expect(words(og)).toEqual(['To', 'tinsel-dev', 'From', 'mitten', '“Your work got me unstuck this year.”', 'merrychristmas.dev'])
  })

  it('carries a present from Santa with its recipient, and never the sender, the year or that it is new', async () => {
    const og = await mountSuspended(GiftOgImage, { props: { id: leaky.id } })
    expect(words(og)).toEqual(['To', 'snow-angel', 'From', 'Santa', 'A sponsorship', 'merrychristmas.dev'])
    expect(og.html()).not.toMatch(/leaked|1999|Sponsoring|new this/)
  })

  it('carries an ornament from Santa with its recipient and message, and never the sender', async () => {
    registerEndpoint('/api/gifts/ffffffffffffffffffff', () => ({ ...ornament, id: 'ffffffffffffffffffff', anonymous: true, from: { login: 'leaked-sender', type: 'User', avatarUrl: '/leaked.png' } }))
    const og = await mountSuspended(GiftOgImage, { props: { id: 'ffffffffffffffffffff' } })
    expect(words(og)).toEqual(['To', 'tinsel-dev', 'From', 'Santa', '“Your work got me unstuck this year.”', 'merrychristmas.dev'])
    expect(og.html()).not.toMatch(/leaked/)
  })

  it('shows a generic image with no names for an unknown gift', async () => {
    const og = await mountSuspended(GiftOgImage, { props: { id: 'not-a-gift' } })
    expect(og.text()).toContain('A gift under the tree')
    expect(og.text()).not.toMatch(/\b(To|From)\b/)
  })
})

describe('share image wordmark', () => {
  it('sets only characters the wordmark\'s font file keeps', async () => {
    for (const og of [await mountSuspended(GiftOgImage, { props: { id: present.id } }), await mountSuspended(GiftOgImage, { props: { id: 'not-a-gift' } }), await mountSuspended(HomeOgImage)]) {
      const marks = og.findAll('div').filter(div => /Jacquard 24/.test(div.attributes('style') ?? ''))
      expect(marks).toHaveLength(1)
      expect([...marks[0]!.text()].filter(c => !WORDMARK_GLYPHS.includes(c))).toEqual([])
    }
  })
})

describe('gift sprite', () => {
  it('describes the generated art to assistive technology', async () => {
    const sprite = await mountSuspended(TreeSprite, { props: { id: present.id, kind: 'present', scale: 2 } })
    const svg = sprite.find('svg')
    expect(svg.attributes('role')).toBe('img')
    expect(svg.attributes('aria-label')).toMatch(/^A .* (present|hatbox) in .* wrapping/)
    expect(Number(svg.attributes('width')) % 2).toBe(0)
  })

  it('can be hidden when nearby text already describes it', async () => {
    const sprite = await mountSuspended(TreeSprite, { props: { id: present.id, kind: 'ornament', decorative: true } })
    expect(sprite.find('svg').attributes('aria-hidden')).toBe('true')
    expect(sprite.find('svg').attributes('role')).toBeUndefined()
  })
})

describe('tree stats', () => {
  it('formats counts and the tree height', async () => {
    const stats = await mountSuspended(TreeStats, { props: { stats: { presents: 50_000, ornaments: 20_000, newThisChristmas: 1234 } } })
    expect(stats.text()).toContain('1,234')
    expect(stats.text()).toContain('50,000')
    expect(stats.text()).toContain('20,000')
    expect(stats.text()).toMatch(/\d+\.\d m/)
  })

  it('marks itself busy while loading', async () => {
    const stats = await mountSuspended(TreeStats, { props: { stats: null } })
    expect(stats.find('dl').attributes('aria-busy')).toBe('true')
  })
})
