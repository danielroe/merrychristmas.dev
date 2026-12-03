import { describe, expect, it } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import type { ResultCard } from '#shared/utils/result-card'
import { WORDMARK_GLYPHS } from '#shared/utils/wordmark'
import ResultOgImage from '~/components/OgImage/Result.takumi.vue'
import ResultPage from '~/pages/result/[card].vue'

const CARD: ResultCard = {
  people: 214,
  packages: 88,
  thanked: 6,
  login: 'alice',
  thankedLogins: ['helper', 'maintainer-one'],
  repo: 'alice/app',
}
const ANONYMOUS: ResultCard = {
  people: 1,
  packages: 1,
  thanked: 0,
  login: null,
  thankedLogins: [],
  repo: null,
}
const COUNTED: ResultCard = {
  people: 3,
  packages: 2,
  thanked: 1,
  login: null,
  thankedLogins: [],
  repo: null,
}
const NAMED_ONLY: ResultCard = {
  people: 214,
  packages: 88,
  thanked: 6,
  login: 'alice',
  thankedLogins: ['helper', 'maintainer-one'],
  repo: null,
}
const TOKEN = `eyJwIjoyMTQsImsiOjg4LCJ0Ijo2fQ~${'a'.repeat(22)}`
const NAMED_ONLY_TOKEN = `eyJwIjoyMTQsImsiOjg4LCJ0IjoxfQ~${'d'.repeat(22)}`
const ANONYMOUS_TOKEN = `eyJwIjoxLCJrIjoxLCJ0IjowfQ~${'b'.repeat(22)}`
const COUNTED_TOKEN = `eyJwIjozLCJrIjoyLCJ0IjoxfQ~${'c'.repeat(22)}`

registerEndpoint(`/api/cards/${TOKEN}`, () => CARD)
registerEndpoint(`/api/cards/${NAMED_ONLY_TOKEN}`, () => NAMED_ONLY)
registerEndpoint(`/api/cards/${ANONYMOUS_TOKEN}`, () => ANONYMOUS)
registerEndpoint(`/api/cards/${COUNTED_TOKEN}`, () => COUNTED)

function words(og: Awaited<ReturnType<typeof mountSuspended<typeof ResultOgImage>>>): string[] {
  return og.findAll('div').filter(div => !div.find('div').exists()).map(div => div.text()).filter(Boolean)
}

function links(page: Awaited<ReturnType<typeof mountSuspended<typeof ResultPage>>>) {
  return page.findAll('a').map(link => [link.text(), link.attributes('href')])
}

describe('scan result share image', () => {
  it('carries the numbers, the account, the repository and the people thanked', async () => {
    const og = await mountSuspended(ResultOgImage, { props: { card: TOKEN } })
    expect(words(og)).toEqual([
      '214',
      'people behind alice/app',
      '88',
      'packages',
      '6',
      'thanked this Christmas',
      'alice',
      'Thanks to helper, maintainer-one',
      'merrychristmas.dev',
    ])
  })

  it('leaves out the account, the repository and the people a card does not name', async () => {
    const og = await mountSuspended(ResultOgImage, { props: { card: ANONYMOUS_TOKEN } })
    expect(words(og)).toEqual(['1', 'people behind my dependencies', '1', 'packages', '0', 'thanked this Christmas', 'merrychristmas.dev'])
  })

  it('shows a generic image for a card it cannot read', async () => {
    const og = await mountSuspended(ResultOgImage, { props: { card: 'nope' } })
    expect(words(og)).toEqual(['The people behind the dependencies', 'A dependency scan on merrychristmas.dev.', 'merrychristmas.dev'])
    expect(og.html()).not.toMatch(/\bnope\b/)
  })

  it('sets the wordmark in the one font that keeps its characters', async () => {
    const marks = (await mountSuspended(ResultOgImage, { props: { card: TOKEN } })).findAll('div').filter(div => /Jacquard 24/.test(div.attributes('style') ?? ''))
    expect(marks).toHaveLength(1)
    expect([...marks[0]!.text()].filter(c => !WORDMARK_GLYPHS.includes(c))).toEqual([])
  })
})

describe('scan result page', () => {
  it('counts what the scan found, names the people thanked and invites a scan', async () => {
    const page = await mountSuspended(ResultPage, { route: `/result/${TOKEN}` })
    expect(page.get('h1').text()).toBe('The people behind alice/app')
    expect(page.get('.result__lead').text()).toBe('214 people stand behind alice/app. alice has thanked 6 of them this Christmas.')
    expect(page.findAll('dt').map(term => term.text())).toEqual(['People behind the dependencies', 'Packages scanned', 'Thanked this Christmas'])
    expect(page.findAll('dd').map(count => count.text())).toEqual(['214', '88', '6'])
    expect(links(page)).toEqual(expect.arrayContaining([
      ['@helper', 'https://github.com/helper'],
      ['@maintainer-one', 'https://github.com/maintainer-one'],
      ['alice/app', 'https://github.com/alice/app'],
      ['Scan your dependencies', '/discover'],
    ]))
  })

  it('lists the people thanked under the account that thanked them', async () => {
    const page = await mountSuspended(ResultPage, { route: `/result/${TOKEN}` })
    expect(page.get('#result-people-heading').text()).toBe('People alice thanked')
    expect(page.findAll('.result__people img')).toHaveLength(2)
  })

  it('names the account whose scan it was when there is no repository to name', async () => {
    const page = await mountSuspended(ResultPage, { route: `/result/${NAMED_ONLY_TOKEN}` })
    expect(page.get('h1').text()).toBe('The people behind alice’s dependencies')
    expect(page.get('.result__lead').text()).toBe('214 people stand behind the dependencies alice scanned. alice has thanked 6 of them this Christmas.')
    expect(page.find('.result__repo').exists()).toBe(false)
  })

  it('says what a scan found when the card names nobody', async () => {
    const page = await mountSuspended(ResultPage, { route: `/result/${ANONYMOUS_TOKEN}` })
    expect(page.get('h1').text()).toBe('The people behind these dependencies')
    expect(page.get('.result__lead').text()).toBe('A scan of one project’s dependencies found 1 person.')
    expect(page.find('.result__people').exists()).toBe(false)
    expect(page.find('.result__repo').exists()).toBe(false)
    expect(page.text()).not.toContain('alice')
  })

  it('counts the thank-yous of a card that names nobody, and names none of them', async () => {
    const page = await mountSuspended(ResultPage, { route: `/result/${COUNTED_TOKEN}` })
    expect(page.get('h1').text()).toBe('The people behind these dependencies')
    expect(page.get('.result__lead').text()).toBe('A scan of one project’s dependencies found 3 people. 1 of them has been thanked this Christmas.')
    expect(page.findAll('dd').map(count => count.text())).toEqual(['3', '2', '1'])
    expect(page.find('.result__people').exists()).toBe(false)
  })
})
