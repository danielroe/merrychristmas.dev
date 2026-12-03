import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import type { RankedPerson, RankedProject } from '#shared/utils/discovery/types'
import ProjectItem from '~/components/account/ProjectItem.vue'
import { DISCOVER_GIVE } from '~/composables/useDiscoverGive'
import type { DiscoverGiveContext, GiveRecipient } from '~/composables/useDiscoverGive'

const project: RankedProject = {
  repo: 'frosty/core',
  packages: ['frosty-core'],
  direct: true,
  status: 'ok',
  sponsorLogins: ['frosty-org', 'unknown-org', 'quiet-org'],
  otherFunding: [],
  contributors: [],
  otherContributors: [],
  truncated: false,
}

function person(login: string, id: number | null, extra: Partial<RankedPerson> = {}): RankedPerson {
  return { id, login, type: 'Organization', avatarUrl: '/a.png', commits: 0, repos: [], listedRepos: [], listed: true, namedBy: ['frosty/core'], direct: true, hasSponsorsListing: true, sponsorsCount: null, ...extra }
}

describe('a project\'s funding accounts', () => {
  it('open the giving dialog where the account is known, and link to GitHub Sponsors otherwise', async () => {
    const opened: GiveRecipient[] = []
    const context: DiscoverGiveContext = { phaseOf: () => null, presentDeclined: () => false, ornamentOf: () => null, open: recipient => opened.push(recipient), hung: () => {}, loadSponsorships: () => {} }
    const people = [person('frosty-org', 9), person('quiet-org', 10, { acceptsGifts: false })]
    const wrapper = await mountSuspended(ProjectItem, { props: { project, people, signedIn: true }, global: { provide: { [DISCOVER_GIVE as symbol]: context } } })

    const give = wrapper.findAll('button').find(button => button.text() === 'Give a present to frosty-org')!
    expect(give.attributes('aria-haspopup')).toBe('dialog')
    await give.trigger('click')
    expect(opened.map(r => [r.id, r.login])).toEqual([[9, 'frosty-org']])

    const links = wrapper.findAll('a[href^="https://github.com/sponsors/"]').map(link => link.text())
    expect(links).toEqual(['Sponsor unknown-org on GitHub', 'Sponsor quiet-org on GitHub'])
  })

  it('send a visitor who has not signed in to sign in, and the rest to GitHub Sponsors', async () => {
    const people = [person('frosty-org', 9), person('quiet-org', 10, { acceptsGifts: false })]
    const wrapper = await mountSuspended(ProjectItem, { route: '/discover?example=nuxt', props: { project, people, signedIn: false } })

    const link = wrapper.findAll('a').find(candidate => candidate.attributes('aria-label') === 'Sign in to give a present to frosty-org')!
    expect(link.text()).toBe('Give a present to frosty-org')
    expect(link.attributes('href')).toBe('/auth/github?return=%2Fdiscover%3Fexample%3Dnuxt')
    expect(wrapper.findAll('button')).toEqual([])

    const links = wrapper.findAll('a[href^="https://github.com/sponsors/"]').map(candidate => candidate.text())
    expect(links).toEqual(['Sponsor unknown-org on GitHub', 'Sponsor quiet-org on GitHub'])
  })
})
