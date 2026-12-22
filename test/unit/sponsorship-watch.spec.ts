import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSponsorshipWatch, WATCH_DELAYS_MS, WATCH_LIMIT_MS, WATCH_SLOW_MAX_MS } from '../../app/utils/sponsorship-watch'
import type { WatchOutcome, WatchState } from '../../app/utils/sponsorship-watch'

function setup(outcomes: () => WatchOutcome = () => ({ type: 'none' })) {
  let active = true
  const checks: number[] = []
  const states: WatchState[] = []
  const watch = createSponsorshipWatch({
    check: async () => {
      checks.push(Date.now())
      return outcomes()
    },
    active: () => active,
    onState: state => states.push(state),
  })
  return { watch, checks, states, setActive: (value: boolean) => (active = value) }
}

/** The gaps between checks, in milliseconds. */
function gaps(checks: number[], from: number) {
  return [from, ...checks].slice(1).map((time, i) => time - [from, ...checks][i]!)
}

describe('the sponsorship watch', () => {
  beforeEach(() => vi.useFakeTimers({ now: 0 }))
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('checks a few seconds apart at first, then further apart', async () => {
    const { watch, checks } = setup()
    watch.start()
    await vi.advanceTimersByTimeAsync(3 * 60_000)
    expect(gaps(checks, 0).slice(0, WATCH_DELAYS_MS.length + 2)).toEqual([...WATCH_DELAYS_MS, 30_000, 30_000])
  })

  it('stops after the time limit and starts again on "Check again"', async () => {
    const { watch, checks, states } = setup()
    watch.start()
    await vi.advanceTimersByTimeAsync(WATCH_LIMIT_MS + 60_000)
    expect(watch.state()).toBe('expired')
    expect(states).toEqual(['watching', 'expired'])
    const count = checks.length
    expect(checks.at(-1)).toBeLessThan(WATCH_LIMIT_MS)
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(checks).toHaveLength(count)

    watch.checkAgain()
    await vi.advanceTimersByTimeAsync(0)
    expect(checks).toHaveLength(count + 1)
    expect(watch.state()).toBe('watching')
  })

  it('still checks at 11 minutes and stops after 15', async () => {
    const { watch, checks } = setup()
    watch.start()
    await vi.advanceTimersByTimeAsync(11 * 60_000 + 30_000)
    expect(checks.filter(time => time > 11 * 60_000)).not.toEqual([])
    await vi.advanceTimersByTimeAsync(4 * 60_000)
    expect(checks.at(-1)).toBeGreaterThan(14 * 60_000)
    expect(checks.at(-1)).toBeLessThan(15 * 60_000)
    expect(watch.state()).toBe('expired')
    const count = checks.length
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(checks).toHaveLength(count)
  })

  it('checks nothing while inactive, and at once on a return', async () => {
    const { watch, checks, setActive } = setup()
    watch.start()
    setActive(false)
    watch.suspend()
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(checks).toEqual([])
    setActive(true)
    watch.resume()
    await vi.advanceTimersByTimeAsync(0)
    expect(checks).toEqual([5 * 60_000])
  })

  it.each(['2026-12-09', '2026-12-25', '2027-01-20'])('checks at once on a return before the first check on %s', async (date) => {
    vi.setSystemTime(date)
    const fakeSetTimeout = setTimeout
    // Browsers convert the delay to a signed 32-bit integer.
    vi.stubGlobal('setTimeout', (callback: () => void, delay: number) => fakeSetTimeout(callback, delay | 0))
    const { watch, checks } = setup()
    watch.start()
    watch.suspend()
    watch.resume()
    await vi.advanceTimersByTimeAsync(0)
    expect(checks).toEqual([Date.parse(date)])
  })

  it('does not check twice at once when the tab regains focus right after a check', async () => {
    const { watch, checks } = setup()
    watch.start()
    await vi.advanceTimersByTimeAsync(WATCH_DELAYS_MS[0]!)
    watch.resume()
    watch.resume()
    await vi.advanceTimersByTimeAsync(1999)
    expect(checks).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(checks).toHaveLength(2)
  })

  it('slows down when asked to, and a return to the tab does not hurry it', async () => {
    let slow = true
    const { watch, checks } = setup(() => slow ? { type: 'slow', retryAfterMs: 45_000 } : { type: 'none' })
    watch.start()
    await vi.advanceTimersByTimeAsync(WATCH_DELAYS_MS[0]!)
    expect(checks).toEqual([3000])
    watch.resume()
    await vi.advanceTimersByTimeAsync(44_999)
    expect(checks).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(checks).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(WATCH_SLOW_MAX_MS)
    expect(gaps(checks, 0)).toEqual([3000, 45_000, WATCH_SLOW_MAX_MS])
    slow = false
    await vi.advanceTimersByTimeAsync(WATCH_SLOW_MAX_MS + 3000)
    expect(gaps(checks, 0).slice(3)).toEqual([WATCH_SLOW_MAX_MS, 3000])
  })

  it('stops once the sponsorship is found', async () => {
    let found = false
    const { watch, checks, states } = setup(() => found ? { type: 'found' } : { type: 'none' })
    watch.start()
    await vi.advanceTimersByTimeAsync(6000)
    found = true
    await vi.advanceTimersByTimeAsync(60_000)
    expect(states).toEqual(['watching', 'found'])
    expect(checks).toHaveLength(3)
    watch.resume()
    watch.checkAgain()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(checks).toHaveLength(3)
  })

  it('checks no more once it becomes inactive while a check is still being answered', async () => {
    let active = true
    let answer!: (outcome: WatchOutcome) => void
    const checks: number[] = []
    const watch = createSponsorshipWatch({
      check: () => {
        checks.push(Date.now())
        return new Promise<WatchOutcome>((resolve) => {
          answer = resolve
        })
      },
      active: () => active,
      onState: () => {},
    })
    watch.start()
    await vi.advanceTimersByTimeAsync(WATCH_DELAYS_MS[0]!)
    expect(checks).toHaveLength(1)
    active = false
    answer({ type: 'none' })
    await vi.advanceTimersByTimeAsync(WATCH_LIMIT_MS)
    expect(checks).toHaveLength(1)
    expect(watch.state()).toBe('watching')
  })
})
