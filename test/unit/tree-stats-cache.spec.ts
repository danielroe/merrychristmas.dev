import { describe, expect, it } from 'vitest'
import { readStoredTreeStats } from '../../app/composables/useTreeStatsCache'

function cache() {
  return {
    stats: { presents: 4321, ornaments: 8765, newThisChristmas: 1234 },
    rows: [
      { icon: 'light', value: '1,234', label: 'new sponsorships this Christmas', shortLabel: 'new sponsorships', qualifier: 'this Christmas' },
      { icon: 'present', value: '4,321', label: 'sponsorships in all', shortLabel: 'sponsorships', qualifier: 'in all' },
      { icon: 'ornament', value: '8,765', label: 'thank-yous', shortLabel: 'thank-yous', qualifier: '' },
      { icon: 'tree', value: '99 m', label: 'tall', shortLabel: 'tall', qualifier: '' },
    ],
  }
}

describe('readStoredTreeStats', () => {
  it('keeps what the stats panel last wrote', () => {
    expect(readStoredTreeStats(cache())).toEqual(cache())
  })

  it.each(['constructor', '__proto__', 'toString', 'hasOwnProperty'])('refuses the icon %s', (icon) => {
    const value = cache()
    value.rows[3]!.icon = icon
    expect(readStoredTreeStats(value)).toBeNull()
  })

  it('refuses a repeated icon', () => {
    const value = cache()
    value.rows[3]!.icon = 'ornament'
    expect(readStoredTreeStats(value)).toBeNull()
  })

  it('refuses the rows in another order', () => {
    const value = cache()
    const first = value.rows[0]!
    value.rows[0] = value.rows[1]!
    value.rows[1] = first
    expect(readStoredTreeStats(value)).toBeNull()
  })

  it('refuses a qualifier where the panel shows none', () => {
    const value = cache()
    value.rows[2]!.qualifier = 'this Christmas'
    value.rows[2]!.label = 'thank-yous this Christmas'
    expect(readStoredTreeStats(value)).toBeNull()
  })

  it('refuses a missing qualifier where the panel shows one', () => {
    const value = cache()
    value.rows[0]!.qualifier = ''
    value.rows[0]!.label = 'new sponsorships'
    expect(readStoredTreeStats(value)).toBeNull()
  })

  it('refuses a label that does not follow its parts', () => {
    const value = cache()
    value.rows[3]!.shortLabel = 'short'
    expect(readStoredTreeStats(value)).toBeNull()
  })

  it.each(['stats', 'rows'])('refuses a value without %s', (part) => {
    const value: Record<string, unknown> = { ...cache() }
    if (part === 'stats') delete value.stats
    else delete value.rows
    expect(readStoredTreeStats(value)).toBeNull()
  })

  it('refuses a count that is not a safe integer', () => {
    const value = cache()
    value.stats.presents = 1.5
    expect(readStoredTreeStats(value)).toBeNull()
  })

  it('refuses a count beyond the panel\'s range', () => {
    const value = cache()
    value.stats.presents = 10_000_001
    expect(readStoredTreeStats(value)).toBeNull()
    value.stats.presents = Number.MAX_SAFE_INTEGER
    expect(readStoredTreeStats(value)).toBeNull()
    value.stats.presents = 10_000_000
    expect(readStoredTreeStats(value)).not.toBeNull()
  })

  it('refuses a long short label or qualifier', () => {
    const shortLabel = cache()
    shortLabel.rows[0]!.shortLabel = 'a'.repeat(400_000)
    shortLabel.rows[0]!.label = `${'a'.repeat(400_000)} this Christmas`
    expect(readStoredTreeStats(shortLabel)).toBeNull()

    const qualifier = cache()
    qualifier.rows[0]!.qualifier = 'a'.repeat(400_000)
    qualifier.rows[0]!.label = `new sponsorships ${'a'.repeat(400_000)}`
    expect(readStoredTreeStats(qualifier)).toBeNull()
  })
})
