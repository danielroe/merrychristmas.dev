import { describe, expect, it } from 'vitest'
import type { GiftParty } from '../../shared/types/gift'
import { getStarDay, getStarGlow, pickStar, STAR_GLOW_MAX } from '../../shared/utils/star'
import type { StarCandidate } from '../../shared/utils/star'

const DAY = Date.UTC(2026, 11, 20)

function candidate(login: string, firstAt: number): StarCandidate {
  const party: GiftParty = { login, type: 'User', avatarUrl: `https://avatars.example/${login}` }
  return { key: login, party, firstAt: new Date(firstAt) }
}

describe('getStarDay', () => {
  it('returns the start of the UTC day', () => {
    expect(getStarDay(new Date('2026-12-20T23:59:59Z')).toISOString()).toBe('2026-12-20T00:00:00.000Z')
    expect(getStarDay(new Date('2026-12-21T00:00:00Z')).toISOString()).toBe('2026-12-21T00:00:00.000Z')
  })
})

describe('pickStar', () => {
  it('returns no one when nobody has a gift', () => {
    expect(pickStar([], new Date(DAY))).toBeNull()
  })

  it('draws the same recipient all day, whatever order the candidates come in', () => {
    const candidates = Array.from({ length: 20 }, (_, i) => candidate(`dev-${i}`, DAY - 30 * 86_400_000))
    const first = pickStar(candidates, new Date(DAY))
    expect(pickStar([...candidates].reverse(), new Date(DAY))).toEqual(first)
  })

  it('draws someone else on other days', () => {
    const candidates = Array.from({ length: 20 }, (_, i) => candidate(`dev-${i}`, DAY - 30 * 86_400_000))
    const logins = new Set(Array.from({ length: 30 }, (_, d) => pickStar(candidates, new Date(DAY + d * 86_400_000))!.login))
    expect(logins.size).toBeGreaterThan(5)
  })

  it('favours recipients whose first gift is from the past week', () => {
    let newcomers = 0
    for (let d = 0; d < 400; d++) {
      const day = DAY + d * 86_400_000
      const old = Array.from({ length: 10 }, (_, i) => candidate(`old-${i}`, day - 30 * 86_400_000))
      const recent = Array.from({ length: 10 }, (_, i) => candidate(`new-${i}`, day - 2 * 86_400_000))
      if (pickStar([...old, ...recent], new Date(day))!.login.startsWith('new-')) newcomers++
    }
    // With four times the weight, newcomers should win about 80% of the draws.
    expect(newcomers / 400).toBeGreaterThan(0.7)
    expect(newcomers / 400).toBeLessThan(0.9)
  })
})

describe('getStarGlow', () => {
  it('grows with each doubling of the gifts, up to its maximum', () => {
    expect([0, 9, 10, 30, 70, 150, 310, 100_000].map(n => getStarGlow(n, 0))).toEqual([0, 0, 1, 2, 3, 4, 5, STAR_GLOW_MAX])
  })

  it('counts presents and ornaments alike', () => {
    expect(getStarGlow(20, 10)).toBe(getStarGlow(0, 30))
  })
})
