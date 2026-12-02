import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import type { VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import type { RankedPerson } from '#shared/utils/discovery/types'
import PersonItem from '~/components/account/PersonItem.vue'

const named: RankedPerson = {
  id: null,
  login: 'frosty-org',
  type: 'User',
  avatarUrl: '/a.png',
  commits: 0,
  repos: [],
  listedRepos: [],
  listed: true,
  namedBy: ['frosty/core'],
  direct: true,
  hasSponsorsListing: false,
  sponsorsCount: null,
}

function hang(wrapper: VueWrapper) {
  return wrapper.findAll('button').find(button => button.text().startsWith('Hang an ornament'))
}

describe('the ornament action on a discovered person', () => {
  it('is offered to a known account that takes gifts', async () => {
    const wrapper = await mountSuspended(PersonItem, { props: { person: { ...named, id: 7 }, signedIn: true } })
    expect(hang(wrapper)?.classes()).not.toContain('hang--reserved')
  })

  it('is never offered to an account that takes no gifts', async () => {
    for (const steady of [true, false]) {
      const wrapper = await mountSuspended(PersonItem, { props: { person: { ...named, id: 7, acceptsGifts: false }, signedIn: true, steady } })
      expect(hang(wrapper)).toBeUndefined()
    }
  })

  it('keeps its space hidden while the account is looked up, and stays hidden when it takes no gifts', async () => {
    const wrapper = await mountSuspended(PersonItem, { props: { person: named, signedIn: true, steady: true, listingPending: true } })
    expect(hang(wrapper)?.classes()).toContain('hang--reserved')
    await wrapper.setProps({ person: { ...named, id: 7, acceptsGifts: false } })
    await nextTick()
    expect(hang(wrapper)?.classes()).toContain('hang--reserved')
    await wrapper.setProps({ person: { ...named, id: 7 } })
    await nextTick()
    expect(hang(wrapper)?.classes()).not.toContain('hang--reserved')
  })

  it('comes after a known sponsor link, and before the space kept for a listing still being looked up', async () => {
    const order = (wrapper: VueWrapper) => wrapper.findAll('.actions > *').map(child => child.classes('sponsor') ? 'sponsor' : 'ornament')
    const listed = await mountSuspended(PersonItem, { props: { person: { ...named, id: 7, hasSponsorsListing: true }, signedIn: true, steady: true } })
    expect(order(listed)).toEqual(['sponsor', 'ornament'])

    const pending = await mountSuspended(PersonItem, { props: { person: { ...named, id: 7 }, signedIn: true, steady: true, listingPending: true } })
    expect(order(pending)).toEqual(['ornament', 'sponsor'])
    expect(pending.find('.sponsor--pending').exists()).toBe(true)
    await pending.setProps({ listingPending: false })
    expect(order(pending)).toEqual(['ornament', 'sponsor'])
    expect(pending.find('.sponsor--reserved').exists()).toBe(true)
    await pending.setProps({ person: { ...named, id: 7, hasSponsorsListing: true } })
    expect(order(pending)).toEqual(['ornament', 'sponsor'])
    await pending.setProps({ steady: false })
    expect(order(pending)).toEqual(['sponsor', 'ornament'])
  })

  it('is not offered to an account that is still unknown once the list has settled', async () => {
    const wrapper = await mountSuspended(PersonItem, { props: { person: named, signedIn: true } })
    expect(hang(wrapper)).toBeUndefined()
  })
})
