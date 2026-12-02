import { describe, expect, it } from 'vitest'
import { statRows } from '../../shared/utils/art/stats'

const text = (rows: ReturnType<typeof statRows>) => rows.map(row => `${row.value} ${row.label}`)

describe('stat rows', () => {
  it('words the four stats in order, with the height as how tall the tree is', () => {
    expect(text(statRows({ newThisChristmas: 8243, presents: 50_000, ornaments: 20_000 }, 'en-GB'))).toEqual([
      '8,243 new sponsorships this Christmas',
      '50,000 sponsorships in all',
      '20,000 thank-yous',
      '34.6 m tall',
    ])
    expect(statRows({ newThisChristmas: 0, presents: 0, ornaments: 0 }, 'en-US').map(row => row.icon)).toEqual(['light', 'present', 'ornament', 'tree'])
    expect(text(statRows({ newThisChristmas: 0, presents: 0, ornaments: 0 }, 'en-US')).at(-1)).toMatch(/^[\d.]+ ft tall$/)
  })

  it('uses the singular for one and the plural for none', () => {
    expect(text(statRows({ newThisChristmas: 1, presents: 1, ornaments: 1 }, 'en-GB')).slice(0, 3)).toEqual(['1 new sponsorship this Christmas', '1 sponsorship in all', '1 thank-you'])
    expect(text(statRows({ newThisChristmas: 0, presents: 0, ornaments: 0 }, 'en-GB')).slice(0, 3)).toEqual(['0 new sponsorships this Christmas', '0 sponsorships in all', '0 thank-yous'])
  })

  it('splits the qualifier off the short labels, keeping the singular and plural', () => {
    const rows = statRows({ newThisChristmas: 3, presents: 9, ornaments: 4 }, 'en-GB')
    expect(rows.map(row => row.shortLabel)).toEqual(['new sponsorships', 'sponsorships', 'thank-yous', 'tall'])
    expect(rows.map(row => row.qualifier)).toEqual(['this Christmas', 'in all', '', ''])
    expect(statRows({ newThisChristmas: 1, presents: 1, ornaments: 1 }, 'en-GB').map(row => row.shortLabel)).toEqual(['new sponsorship', 'sponsorship', 'thank-you', 'tall'])
  })
})
