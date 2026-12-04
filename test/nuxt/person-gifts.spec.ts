import { describe, expect, it } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError } from '#imports'
import type { OpenOrnament, OpenPresent, PersonGiftPage } from '#shared/types/gift'
import PersonGifts from '~/components/person/Gifts.vue'
import PersonOgImage from '~/components/OgImage/Person.takumi.vue'

const login = 'reindeer-games'
const present: OpenPresent = {
  id: 'aaaaaaaaaaaaaaaaaaaa',
  kind: 'present',
  placedAt: '2026-12-02T00:00:00.000Z',
  anonymous: false,
  to: { login, type: 'Organization', avatarUrl: '/a.png' },
  from: { login: 'cocoa-lover', type: 'User', avatarUrl: '/b.png' },
  since: 2021,
  isNew: true,
}
const ornament: OpenOrnament = {
  id: 'bbbbbbbbbbbbbbbbbbbb',
  kind: 'ornament',
  placedAt: '2026-12-03T00:00:00.000Z',
  anonymous: false,
  to: { login, type: 'Organization', avatarUrl: '/a.png' },
  from: { login: 'mitten', type: 'User', avatarUrl: '/d.png' },
  message: 'unstuck',
}
const page: PersonGiftPage = {
  login,
  person: { login, type: 'Organization', avatarUrl: '/a.png', hasSponsorsListing: true },
  summary: { presents: 2, ornaments: 1 },
  items: [present, ornament],
  position: { previousCursor: null, nextCursor: null, page: 1, pages: 1 },
}

registerEndpoint(`/api/people/${login}`, () => page)
registerEndpoint('/api/people/no-gifts', () => {
  throw createError({ statusCode: 404 })
})

describe('a person\'s page', () => {
  it('lists their gifts with counts, the sponsor action and the links that help', async () => {
    const wrapper = await mountSuspended(PersonGifts, { props: { login }, route: `/to/${login}` })
    expect(wrapper.find('h1').text()).toBe('Gifts for reindeer-games')
    expect(wrapper.text()).toContain('2 presents and 1 ornament for reindeer-games.')
    expect(wrapper.find('#gifts').text()).toBe('2 gifts.')
    expect(wrapper.findAll('li.gift-card')).toHaveLength(2)
    expect(wrapper.find('a[href="https://github.com/sponsors/reindeer-games"]').text()).toBe('Sponsor reindeer-games on GitHub')
    expect(wrapper.find('a[href="/discover"]').text()).toBe('Find the people you depend on')
    for (const card of wrapper.findAll('li.gift-card')) expect(card.text()).not.toContain('All gifts for')
    const links = wrapper.findAll('.share-links a').map(a => [a.text(), new URL(a.attributes('href')!).searchParams.get('text')!])
    expect(links.map(([name]) => name)).toEqual(['Share on Bluesky (opens in a new tab)', 'Share on X (opens in a new tab)'])
    for (const [, draft] of links) {
      expect(draft).toContain('Look what’s under the tree for reindeer-games this Christmas 🎄\n\nhttp')
      expect(draft).toContain(`/to/${login}`)
    }
  })

  it('shows the sponsor action for a present, or for an ornament recipient with a Sponsors listing, and not otherwise', async () => {
    registerEndpoint('/api/people/ornaments-only', () => ({ ...page, login: 'ornaments-only', person: { ...page.person, login: 'ornaments-only', hasSponsorsListing: false }, summary: { presents: 0, ornaments: 1 }, items: [ornament] }))
    const unlisted = await mountSuspended(PersonGifts, { props: { login: 'ornaments-only' }, route: '/to/ornaments-only' })
    expect(unlisted.find('a[href="https://github.com/sponsors/ornaments-only"]').exists()).toBe(false)

    registerEndpoint('/api/people/ornaments-listed', () => ({ ...page, login: 'ornaments-listed', person: { ...page.person, login: 'ornaments-listed', hasSponsorsListing: true }, summary: { presents: 0, ornaments: 1 }, items: [ornament] }))
    const listed = await mountSuspended(PersonGifts, { props: { login: 'ornaments-listed' }, route: '/to/ornaments-listed' })
    expect(listed.find('a[href="https://github.com/sponsors/ornaments-listed"]').exists()).toBe(true)

    registerEndpoint('/api/people/presents-unlisted', () => ({ ...page, login: 'presents-unlisted', person: { ...page.person, login: 'presents-unlisted', hasSponsorsListing: false }, summary: { presents: 1, ornaments: 0 }, items: [present] }))
    const withPresent = await mountSuspended(PersonGifts, { props: { login: 'presents-unlisted' }, route: '/to/presents-unlisted' })
    expect(withPresent.find('a[href="https://github.com/sponsors/presents-unlisted"]').exists()).toBe(true)
  })

  it('carries the tag, the login and the counts on its share image', async () => {
    const words = (og: Awaited<ReturnType<typeof mountSuspended<typeof PersonOgImage>>>) => og.findAll('div').filter(div => !div.find('div').exists()).map(div => div.text()).filter(Boolean)
    const og = await mountSuspended(PersonOgImage, { props: { login } })
    expect(words(og)).toEqual(['To', login, 'Presents', '2', 'Ornaments', '1', 'merrychristmas.dev'])
  })

  it('links to the page after the last gift and before the first, and says which page it is on', async () => {
    registerEndpoint('/api/people/first-page', () => ({ ...page, login: 'first-page', items: [present], position: { previousCursor: null, nextCursor: present.id, page: 1, pages: 2 } }))
    const first = await mountSuspended(PersonGifts, { props: { login: 'first-page' }, route: '/to/first-page' })
    expect(first.find('#gifts').text()).toBe('Page 1: 1 gift.')
    expect(first.find('nav').text()).toContain('Page 1 of 2')
    const next = new URL(first.findAll('a').find(a => a.text() === 'Next page')!.attributes('href')!, 'http://localhost')
    expect(next.pathname).toBe('/to/first-page')
    expect([...next.searchParams]).toEqual([['after', present.id]])
    expect(next.hash).toBe('#gifts')

    registerEndpoint('/api/people/second-page', () => ({ ...page, login: 'second-page', items: [ornament], position: { previousCursor: ornament.id, nextCursor: null, page: 2, pages: 2 } }))
    const second = await mountSuspended(PersonGifts, { props: { login: 'second-page' }, route: `/to/second-page?after=${present.id}` })
    expect(second.find('#gifts').text()).toBe('Page 2: 1 gift.')
    const previous = new URL(second.findAll('a').find(a => a.text() === 'Previous page')!.attributes('href')!, 'http://localhost')
    expect(previous.pathname).toBe('/to/second-page')
    expect([...previous.searchParams]).toEqual([['before', ornament.id]])
    expect(previous.hash).toBe('#gifts')
  })

  it('shows a generic image for a login with no public gifts', async () => {
    const og = await mountSuspended(PersonOgImage, { props: { login: 'no-gifts' } })
    expect(og.text()).toContain('Gifts under the tree')
    expect(og.text()).not.toMatch(/\b(To|Presents|Ornaments)\b/)
  })
})
