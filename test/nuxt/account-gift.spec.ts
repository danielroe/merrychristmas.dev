import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import type { AccountGift } from '#shared/utils/account/types'
import { giftDescription } from '#shared/utils/art/description'
import { artRenderer } from '#shared/utils/art/style'
import GiftItem from '~/components/account/GiftItem.vue'

const ID = 'dddddddddddddddddddd'

function gift(kind: AccountGift['kind'], pending: boolean): AccountGift {
  return {
    id: ID,
    kind,
    to: { login: 'snow-angel', type: 'User', avatarUrl: '/e.png' },
    anonymous: true,
    lockedAnonymous: false,
    placedAt: '2026-12-04T00:00:00.000Z',
    since: kind === 'present' ? 2024 : null,
    message: kind === 'ornament' ? 'unstuck' : null,
    customMessage: null,
    pending,
    publishAt: pending ? '2026-12-04T03:00:00.000Z' : null,
  }
}

describe('a gift on the account page', () => {
  for (const kind of ['present', 'ornament'] as const) {
    it(`draws a pending anonymous ${kind} as a plain parcel, with nothing seeded from its ID`, async () => {
      const wrapper = await mountSuspended(GiftItem, { props: { gift: gift(kind, true), busy: false } })
      const art = wrapper.find('.account-row__art')
      expect(art.find('.tree-sprite').exists()).toBe(false)
      expect(art.find('svg.parcel').exists()).toBe(true)
      expect(art.find('svg.parcel').attributes('aria-hidden')).toBe('true')
      expect(wrapper.html()).not.toContain(ID)
    })

    it(`draws an anonymous ${kind} in its own wrapping once it is published`, async () => {
      const wrapper = await mountSuspended(GiftItem, { props: { gift: gift(kind, false), busy: false } })
      const art = wrapper.find('.account-row__art')
      expect(art.find('svg.parcel').exists()).toBe(false)
      const expected = artRenderer.giftImage(giftDescription(ID, kind)).paths.map(path => path.d)
      expect(art.findAll('.tree-sprite path').map(path => path.attributes('d'))).toEqual(expected)
    })
  }

  it('shows an ornament\'s own message, and says making it anonymous replaces it with the preset', async () => {
    const own: AccountGift = { ...gift('ornament', false), anonymous: false, message: 'thanks', customMessage: 'Your router saved my launch.' }
    const wrapper = await mountSuspended(GiftItem, { props: { gift: own, busy: false } })
    expect(wrapper.find('.account-row__meta').text()).toBe('“Your router saved my launch.”')
    await wrapper.find('button.quiet').trigger('click')
    expect(wrapper.find('.confirm').text()).toContain('Your own message is replaced by “Thank you for your work.”')
  })
})
