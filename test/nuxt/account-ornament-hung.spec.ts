import { describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError } from '#imports'
import type { OpenOrnament } from '#shared/types/gift'
import { greetingEmoji } from '#shared/utils/share'
import OrnamentHung from '~/components/account/OrnamentHung.vue'

const HUNG = 'a1a1a1a1a1a1a1a1a1a1'
const HIDDEN = 'b2b2b2b2b2b2b2b2b2b2'
const FLAKY = 'c3c3c3c3c3c3c3c3c3c3'

const hung: OpenOrnament = {
  id: HUNG,
  kind: 'ornament',
  placedAt: '2026-12-04T00:00:00.000Z',
  anonymous: false,
  to: { login: 'helper', type: 'User', avatarUrl: '/helper.png', bluesky: 'helper.bsky.social', x: 'helper_x' },
  from: { login: 'snow-angel', type: 'User', avatarUrl: '/sender.png' },
  message: 'thanks',
  customMessage: 'You got me through my first release.',
}

const hidden: OpenOrnament = {
  ...hung,
  id: HIDDEN,
  customMessage: undefined,
}

registerEndpoint(`/api/gifts/${HUNG}`, () => hung)
registerEndpoint(`/api/gifts/${HIDDEN}`, () => hidden)
let flakyCalls = 0
registerEndpoint(`/api/gifts/${FLAKY}`, () => {
  flakyCalls++
  throw createError({ statusCode: 500 })
})

describe('the ornament just hung', () => {
  it('confirms it is on the tree, with a focusable heading, and offers its page, the tree and share drafts', async () => {
    const wrapper = await mountSuspended(OrnamentHung, { props: { giftId: HUNG, to: 'helper' } })
    const heading = wrapper.find('h3')
    expect(heading.text()).toBe('Your ornament for helper is on the tree.')
    expect(heading.attributes('tabindex')).toBe('-1')
    await vi.waitFor(() => expect(wrapper.find('.tree-tag').exists()).toBe(true))

    expect(wrapper.find('.tree-tag').text()).toContain('\u201cYou got me through my first release.\u201d')
    expect(wrapper.findAll('.ornament-hung__actions a').map(a => [a.text(), a.attributes('href')])).toEqual([
      ['Show it on the tree', `/?gift=${HUNG}`],
      ['View its page', `/gift/${HUNG}`],
    ])

    const region = wrapper.get('[aria-labelledby]')
    expect(region.find('.share-links__title').text()).toBe('Share this ornament')
    const page = new URL(`/gift/${HUNG}`, window.location.origin).href
    const draft = (name: string) => new URL(wrapper.find(`a[href^="https://${name}"]`).attributes('href')!).searchParams.get('text')
    expect(draft('bsky.app/intent')).toBe(`Merry Christmas @helper.bsky.social! ${greetingEmoji(hung)}\n\n${page}`)
    expect(draft('x.com/intent')).toBe(`Merry Christmas @helper_x! ${greetingEmoji(hung)}\n\n${page}`)
  })

  it('shows the ornament as its public page does, with the preset when a custom message is withheld', async () => {
    const wrapper = await mountSuspended(OrnamentHung, { props: { giftId: HIDDEN, to: 'helper' } })
    await vi.waitFor(() => expect(wrapper.find('.tree-tag').exists()).toBe(true))
    expect(wrapper.find('.tree-tag').text()).toContain('\u201cThank you for your work.\u201d')
  })

  it('still confirms the ornament and offers its page and the tree if the public gift cannot be read', async () => {
    const wrapper = await mountSuspended(OrnamentHung, { props: { giftId: FLAKY, to: 'helper' } })
    expect(wrapper.find('h3').text()).toBe('Your ornament for helper is on the tree.')
    await vi.waitFor(() => expect(flakyCalls).toBe(1))
    await vi.waitFor(() => expect(wrapper.find('.share-links').exists()).toBe(false))
    expect(wrapper.find('.tree-tag').exists()).toBe(false)
    expect(wrapper.findAll('.ornament-hung__actions a').map(a => [a.text(), a.attributes('href')])).toEqual([
      ['Show it on the tree', `/?gift=${FLAKY}`],
      ['View its page', `/gift/${FLAKY}`],
    ])
  })
})
