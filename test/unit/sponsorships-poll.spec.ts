import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSponsorshipsPoll, SPONSORSHIPS_POLL_LIMIT_MS, SPONSORSHIPS_POLL_MS } from '../../app/composables/useAccountSponsorshipsPoll'
import { createSponsorshipsRead, settleSponsorshipsRead, trackSponsorshipsRead } from '../../app/utils/sponsorships-read'

function setup(status: () => number = () => 200, retryAfterMs?: number) {
  let visible = true
  const reads: number[] = []
  const last = createSponsorshipsRead()
  const poll = createSponsorshipsPoll({
    read: async () => {
      last.at = Date.now()
      reads.push(last.at)
      settleSponsorshipsRead(last, status(), retryAfterMs)
    },
    last: () => last,
    visible: () => visible,
  })
  return { poll, reads, last, setVisible: (value: boolean) => (visible = value) }
}

describe('reading the sponsorships on /me', () => {
  beforeEach(() => vi.useFakeTimers({ now: 0 }))
  afterEach(() => vi.useRealTimers())

  it('reads at once on a visit only when the last read is more than 30 seconds old', async () => {
    const { poll, reads, last } = setup()
    last.at = 1
    vi.setSystemTime(30_001)
    void poll.visited()
    await vi.advanceTimersByTimeAsync(0)
    expect(reads).toEqual([])
    vi.setSystemTime(30_002)
    void poll.visited()
    await vi.advanceTimersByTimeAsync(0)
    expect(reads).toEqual([30_002])
  })

  it('reads every minute after a visit while visible, from the last read, and stops 15 minutes after the visit', async () => {
    const { poll, reads, last } = setup()
    last.at = 50_000
    vi.setSystemTime(60_000)
    void poll.visited()
    await vi.advanceTimersByTimeAsync(SPONSORSHIPS_POLL_LIMIT_MS + 10 * 60_000)
    expect(reads).toEqual(Array.from({ length: 15 }, (_, i) => 110_000 + i * SPONSORSHIPS_POLL_MS))
    expect(reads.at(-1)!).toBeLessThan(60_000 + SPONSORSHIPS_POLL_LIMIT_MS)
  })

  it('reads nothing on a timer after a visit while hidden, or once the page is left', async () => {
    const { poll, reads, setVisible } = setup()
    vi.setSystemTime(60_000)
    setVisible(false)
    void poll.visited()
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(reads).toEqual([60_000])
    setVisible(true)
    vi.setSystemTime(720_000)
    void poll.visited()
    await vi.advanceTimersByTimeAsync(0)
    poll.stop()
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(reads).toEqual([60_000, 720_000])
  })

  it('reads every minute after a return while visible, and stops 15 minutes after it', async () => {
    const { poll, reads } = setup()
    vi.setSystemTime(60_000)
    void poll.returned()
    await vi.advanceTimersByTimeAsync(SPONSORSHIPS_POLL_LIMIT_MS + 10 * 60_000)
    expect(reads).toEqual(Array.from({ length: 15 }, (_, i) => 60_000 + i * SPONSORSHIPS_POLL_MS))
    expect(reads.at(-1)! - reads[0]!).toBeLessThan(SPONSORSHIPS_POLL_LIMIT_MS)
  })

  it('stops at once when hidden, and starts again on the next return', async () => {
    const { poll, reads, setVisible } = setup()
    vi.setSystemTime(60_000)
    void poll.returned()
    await vi.advanceTimersByTimeAsync(SPONSORSHIPS_POLL_MS)
    expect(reads).toEqual([60_000, 120_000])
    setVisible(false)
    void poll.returned()
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(reads).toHaveLength(2)
    setVisible(true)
    void poll.returned()
    await vi.advanceTimersByTimeAsync(SPONSORSHIPS_POLL_MS)
    expect(reads).toEqual([60_000, 120_000, 720_000, 780_000])
  })

  it('stops once the page is left', async () => {
    const { poll, reads } = setup()
    vi.setSystemTime(60_000)
    void poll.returned()
    await vi.advanceTimersByTimeAsync(0)
    poll.stop()
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(reads).toEqual([60_000])
  })

  it('does not read again on a return a few seconds after a read, but still reads on the minute', async () => {
    const { poll, reads, last } = setup()
    last.at = 50_000
    vi.setSystemTime(60_000)
    void poll.returned()
    await vi.advanceTimersByTimeAsync(SPONSORSHIPS_POLL_MS)
    expect(reads).toEqual([110_000])
  })

  for (const status of [401, 429]) {
    it(`reads nothing on a timer after a ${status}`, async () => {
      const { poll, reads } = setup(() => status, 5000)
      vi.setSystemTime(60_000)
      void poll.returned()
      await vi.advanceTimersByTimeAsync(10 * 60_000)
      expect(reads).toEqual([60_000])
    })
  }

  it('reads nothing at all after a 401, on a return or a visit', async () => {
    const { poll, reads } = setup(() => 401)
    vi.setSystemTime(60_000)
    void poll.returned()
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    void poll.returned()
    void poll.visited()
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(reads).toEqual([60_000])
  })

  it('reads nothing before a 429\'s wait is over, even on a return', async () => {
    let status = 429
    const { poll, reads } = setup(() => status, 45_000)
    vi.setSystemTime(60_000)
    void poll.returned()
    await vi.advanceTimersByTimeAsync(20_000)
    void poll.returned()
    void poll.visited()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(reads).toEqual([60_000])
    status = 200
    void poll.returned()
    await vi.advanceTimersByTimeAsync(6000)
    void poll.returned()
    await vi.advanceTimersByTimeAsync(0)
    expect(reads).toEqual([60_000, 106_000])
    await vi.advanceTimersByTimeAsync(SPONSORSHIPS_POLL_MS)
    expect(reads).toEqual([60_000, 106_000, 166_000])
  })
})

describe('recording a read of the sponsorships', () => {
  beforeEach(() => vi.useFakeTimers({ now: 10_000 }))
  afterEach(() => vi.useRealTimers())

  it('records when it started, and a 429\'s wait from its header or from the reset time it reports', () => {
    const read = createSponsorshipsRead()
    const hooks = trackSponsorshipsRead(read)
    hooks.onRequest()
    expect(read.at).toBe(10_000)

    hooks.onResponse({ response: { status: 429, headers: new Headers({ 'retry-after': '45' }) } })
    expect(read).toEqual({ at: 10_000, refused: true, notBefore: 55_000 })

    hooks.onResponse({ response: { status: 429, headers: new Headers(), _data: { data: { resetAt: new Date(60_000).toISOString() } } } })
    expect(read).toEqual({ at: 10_000, refused: true, notBefore: 60_000 })

    hooks.onResponse({ response: { status: 401, headers: new Headers() } })
    expect(read).toEqual({ at: 10_000, refused: true, notBefore: Infinity })

    hooks.onResponse({ response: { status: 200, headers: new Headers() } })
    expect(read).toEqual({ at: 10_000, refused: false, notBefore: 0 })
  })

  it('waits at least the longest delay between checks, and no longer than the slowest', () => {
    const read = createSponsorshipsRead()
    const hooks = trackSponsorshipsRead(read)
    hooks.onResponse({ response: { status: 429, headers: new Headers() } })
    expect(read.notBefore).toBe(10_000 + 30_000)
    hooks.onResponse({ response: { status: 429, headers: new Headers({ 'retry-after': '600' }) } })
    expect(read.notBefore).toBe(10_000 + 60_000)
  })
})
