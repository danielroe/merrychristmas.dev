import { describe, expect, it } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { useState } from '#imports'
import AccountPage from '~/pages/me.vue'
import ReceivedItem from '~/components/account/ReceivedItem.vue'
import { anonymousGiftsAfterDelay } from '../fixtures/received'

const ornament = anonymousGiftsAfterDelay.gifts.find(gift => gift.kind === 'ornament')
const present = anonymousGiftsAfterDelay.gifts.find(gift => gift.kind === 'present')

registerEndpoint('/api/account/received', () => anonymousGiftsAfterDelay)
registerEndpoint('/api/account/gifts', () => [])
registerEndpoint('/api/account/sponsorships', () => [])

describe('anonymous gifts for you', () => {
  it('shows an anonymous present as from Santa, with its day and nothing about the sender', async () => {
    const wrapper = await mountSuspended(ReceivedItem, { props: { gift: present! } })
    const text = wrapper.text()
    expect(text).toMatch(/From\s*Santa/)
    expect(text.match(/Santa/g)).toHaveLength(2)
    expect(text).toContain('On the tree since 1 December 2026.')
    expect(text).not.toContain('Sponsoring')
    expect(text).toContain('A sponsorship')
    expect(wrapper.findAll('img').map(img => img.attributes('src'))).toEqual([`${present!.to.avatarUrl}&s=40`])
    expect(wrapper.find(`#${wrapper.find('[id$="-title"]').attributes('id')}`).text()).toBe('A present from Santa')
    expect(wrapper.find('a[href^="/gift/"]').attributes('aria-labelledby')).toMatch(/-view .+-title$/)
    expect(wrapper.find('a[href^="/?gift="]').attributes('href')).toBe(`/?gift=${present!.id}`)
  })

  it('shows an anonymous ornament\'s message', async () => {
    const wrapper = await mountSuspended(ReceivedItem, { props: { gift: ornament! } })
    expect(wrapper.text()).toMatch(/From\s*Santa/)
    expect(wrapper.text().match(/Your work got me unstuck this year\./g)).toHaveLength(1)
  })

  it('lists them on the account page once their delay has passed', async () => {
    useState('nuxt-session').value = { user: { id: 2001, login: 'maintainer-one', avatarUrl: '/m.png' } }
    const wrapper = await mountSuspended(AccountPage)
    await expect.poll(() => wrapper.text()).toContain('1 present and 1 ornament for you so far.')
    const section = wrapper.find('section[aria-labelledby="received-heading"]')
    expect(section.findAll('li')).toHaveLength(2)
    expect(section.text().match(/From\s*Santa/g)).toHaveLength(2)
    expect(section.text()).not.toContain('Sponsoring since')
    expect(wrapper.text()).toContain('Gifts from Santa are anonymous. Their senders chose not to be named.')
  })
})
