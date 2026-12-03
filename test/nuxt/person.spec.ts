import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import type { VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import type { RankedPerson } from '#shared/utils/discovery/types'
import PersonItem from '~/components/account/PersonItem.vue'
import { DISCOVER_GIVE } from '~/composables/useDiscoverGive'
import type { DiscoverGiveContext, GivePhase, GiveRecipient, OwnOrnament } from '~/composables/useDiscoverGive'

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

describe('the present action on a discovered person', () => {
  function mountGiving(person: RankedPerson, phase: GivePhase | null = null, declined = false) {
    const opened: GiveRecipient[] = []
    const context: DiscoverGiveContext = { phaseOf: () => phase, presentDeclined: () => declined, ornamentOf: () => null, open: recipient => opened.push(recipient), hung: () => {}, loadSponsorships: () => {} }
    return mountSuspended(PersonItem, { props: { person, signedIn: true }, global: { provide: { [DISCOVER_GIVE as symbol]: context } } }).then(wrapper => ({ wrapper, opened }))
  }

  it('opens the giving dialog for someone with a Sponsors listing', async () => {
    const { wrapper, opened } = await mountGiving({ ...named, id: 7, hasSponsorsListing: true })
    const button = wrapper.findAll('button').find(b => b.text() === 'Give a present')!
    expect(button.attributes('aria-label')).toBe('Give a present to frosty-org')
    expect(button.attributes('aria-haspopup')).toBe('dialog')
    await button.trigger('click')
    expect(opened).toEqual([{ id: 7, login: 'frosty-org', type: 'User', avatarUrl: '/a.png' }])
    expect(wrapper.find('a[href^="https://github.com/sponsors/"]').exists()).toBe(false)
  })

  it('offers no present to someone without a Sponsors listing', async () => {
    const { wrapper } = await mountGiving({ ...named, id: 7 })
    expect(wrapper.text()).not.toContain('Give a present')
    expect(hang(wrapper)).toBeDefined()
  })

  it('offers only a plain sponsor link to an account that takes no gifts', async () => {
    const { wrapper } = await mountGiving({ ...named, id: 7, hasSponsorsListing: true, acceptsGifts: false })
    expect(wrapper.text()).not.toContain('Give a present')
    expect(wrapper.find('a[href="https://github.com/sponsors/frosty-org"]').text()).toBe('Sponsor frosty-org on GitHub')
  })

  it('says in place that the present was given', async () => {
    const { wrapper } = await mountGiving({ ...named, id: 7, hasSponsorsListing: true }, 'placed')
    const button = wrapper.findAll('button').find(b => b.text() === 'Your present')!
    expect(button.attributes('aria-label')).toBe('Your present for frosty-org')
  })

  it('shows a present the recipient removed as a disabled button', async () => {
    const { wrapper, opened } = await mountGiving({ ...named, id: 7, hasSponsorsListing: true }, 'found', true)
    const button = wrapper.findAll('button').find(b => b.text() === 'Present removed')!
    expect(button.attributes('aria-disabled')).toBe('true')
    expect(button.attributes('aria-label')).toBe('Present removed by frosty-org')
    await button.trigger('click')
    expect(opened).toEqual([])
  })
})

describe('the visitor\'s own ornament on a discovered person', () => {
  function mountWith(ornament: OwnOrnament | null) {
    const context: DiscoverGiveContext = { phaseOf: () => null, presentDeclined: () => false, ornamentOf: login => login === 'frosty-org' ? ornament : null, open: () => {}, hung: () => {}, loadSponsorships: () => {} }
    return mountSuspended(PersonItem, { props: { person: { ...named, id: 7 }, signedIn: true }, global: { provide: { [DISCOVER_GIVE as symbol]: context } } })
  }

  it('links to an ornament hung on an earlier visit, in place of the button', async () => {
    const wrapper = await mountWith({ state: 'hung', id: 'abc123', pending: false })
    expect(hang(wrapper)).toBeUndefined()
    const link = wrapper.find('a[href="/gift/abc123"]')
    expect(link.text()).toBe('View your ornament for frosty-org')
  })

  it('says when an anonymous ornament is still on its way to the tree', async () => {
    const wrapper = await mountWith({ state: 'hung', id: null, pending: true })
    expect(hang(wrapper)).toBeUndefined()
    expect(wrapper.text()).toContain('Your anonymous ornament for frosty-org will appear on the tree within a few hours.')
    expect(wrapper.find('a[href="/me"]').exists()).toBe(true)
  })

  it('shows an ornament the recipient removed as a disabled button', async () => {
    const wrapper = await mountWith({ state: 'declined' })
    expect(hang(wrapper)).toBeUndefined()
    const button = wrapper.findAll('button').find(b => b.text() === 'Ornament removed')!
    expect(button.attributes('aria-disabled')).toBe('true')
    expect(button.attributes('aria-label')).toBe('Ornament removed by frosty-org')
    await button.trigger('click')
    expect(wrapper.find('form').exists()).toBe(false)
  })
})
