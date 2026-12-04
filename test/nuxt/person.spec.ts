import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import type { VueWrapper } from '@vue/test-utils'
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
    const wrapper = await mountSuspended(PersonItem, { props: { person: { ...named, id: 7, acceptsGifts: false }, signedIn: true } })
    expect(hang(wrapper)).toBeUndefined()
  })

  it('always comes after the present, so it keeps its place whether or not there is one', async () => {
    const order = (wrapper: VueWrapper) => wrapper.findAll('.actions > *').map(child => child.text().includes('ornament') ? 'ornament' : 'present')
    const listed = await mountSuspended(PersonItem, { props: { person: { ...named, id: 7, hasSponsorsListing: true }, signedIn: true } })
    expect(order(listed)).toEqual(['present', 'ornament'])
    const unlisted = await mountSuspended(PersonItem, { props: { person: { ...named, id: 7 }, signedIn: true } })
    expect(order(unlisted)).toEqual(['ornament'])
  })

  it('is not offered to an account whose ID is unknown', async () => {
    const wrapper = await mountSuspended(PersonItem, { props: { person: named, signedIn: true } })
    expect(hang(wrapper)).toBeUndefined()
  })
})

describe('the repositories that name a discovered person', () => {
  const namedBy = Array.from({ length: 5 }, (_, i) => `frosty/pkg-${i}`)

  it('names them in the row, with no disclosure, when there are only a few', async () => {
    const wrapper = await mountSuspended(PersonItem, { props: { person: { ...named, namedBy: namedBy.slice(0, 3) }, signedIn: false } })
    expect(wrapper.find('.named').text()).toBe('Named by the project in its funding settings: frosty/pkg-0, frosty/pkg-1, frosty/pkg-2.')
    expect(wrapper.find('details').exists()).toBe(false)
  })

  it('keeps the rest behind a disclosure, so a project that names dozens does not fill the row', async () => {
    const wrapper = await mountSuspended(PersonItem, { props: { person: { ...named, namedBy }, signedIn: false } })
    expect(wrapper.find('.named').text()).toBe('Named by the project in its funding settings: frosty/pkg-0, frosty/pkg-1, frosty/pkg-2 and 2 others.')
    const rest = wrapper.find('details')
    expect(rest.find('summary').text()).toBe('Show the other 2 repositories')
    expect(rest.find('p').text()).toBe('frosty/pkg-3, frosty/pkg-4')
  })

  it('counts one more in the singular', async () => {
    const wrapper = await mountSuspended(PersonItem, { props: { person: { ...named, namedBy: namedBy.slice(0, 4) }, signedIn: false } })
    expect(wrapper.find('.named').text()).toBe('Named by the project in its funding settings: frosty/pkg-0, frosty/pkg-1, frosty/pkg-2 and 1 other.')
    expect(wrapper.find('details summary').text()).toBe('Show the other repository')
  })
})

describe('the actions a visitor who has not signed in is offered', () => {
  function signInLink(wrapper: VueWrapper, label: string) {
    return wrapper.findAll('a').find(link => link.attributes('aria-label') === label)
  }

  it('leads to sign-in, and back to the example it started from', async () => {
    const wrapper = await mountSuspended(PersonItem, { route: '/discover?example=nuxt', props: { person: { ...named, id: 7, hasSponsorsListing: true }, signedIn: false } })
    const present = signInLink(wrapper, 'Sign in to give a present to frosty-org')!
    expect(present.text()).toBe('Give a present')
    expect(present.attributes('href')).toBe('/auth/github?return=%2Fdiscover%3Fexample%3Dnuxt')
    expect(present.classes()).toContain('button--primary')
    const ornament = signInLink(wrapper, 'Sign in to hang an ornament for frosty-org')!
    expect(ornament.text()).toBe('Hang an ornament')
    expect(ornament.attributes('href')).toBe('/auth/github?return=%2Fdiscover%3Fexample%3Dnuxt')
    expect(wrapper.find('a[href^="https://github.com/sponsors/"]').exists()).toBe(false)
  })

  it('offers no ornament, and no sign-in for one, to an account whose ID is unknown', async () => {
    const wrapper = await mountSuspended(PersonItem, { props: { person: named, signedIn: false } })
    expect(signInLink(wrapper, 'Sign in to hang an ornament for frosty-org')).toBeUndefined()
    expect(wrapper.findAll('button')).toEqual([])
  })

  it('offers no present to an account that takes no gifts', async () => {
    const wrapper = await mountSuspended(PersonItem, { props: { person: { ...named, id: 7, hasSponsorsListing: true, acceptsGifts: false }, signedIn: false } })
    expect(signInLink(wrapper, 'Sign in to give a present to frosty-org')).toBeUndefined()
    expect(wrapper.find('a[href="https://github.com/sponsors/frosty-org"]').text()).toBe('Sponsor frosty-org on GitHub')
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
    expect(link.text()).toBe('Your ornament')
    expect(link.attributes('aria-label')).toBe('View your ornament for frosty-org')
    expect(link.classes()).toContain('button')
    expect(link.find('svg.tree-sprite').attributes('aria-hidden')).toBe('true')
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
