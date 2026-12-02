import type { SponsorshipsRead } from '../utils/sponsorships-read'

/** A visit to `/me` reads the sponsorships again when the last read started longer ago than this. */
export const SPONSORSHIPS_STALE_MS = 30_000
/** How often `/me` reads them again while it stays visible after a visit or a return to it. */
export const SPONSORSHIPS_POLL_MS = 60_000
/** How long after a visit or a return to `/me` it keeps reading them. */
export const SPONSORSHIPS_POLL_LIMIT_MS = 15 * 60_000
/** A return reads at once, unless a read started this recently. */
export const SPONSORSHIPS_RETURN_GAP_MS = 15_000

export interface SponsorshipsPollOptions {
  /** Reads the sponsorships, starting and settling `last()`, or joins a read in flight. */
  read: () => Promise<unknown>
  last: () => SponsorshipsRead
  /** Whether the page is visible. */
  visible: () => boolean
  now?: () => number
}

export interface SponsorshipsPoll {
  /** A visit to the page: reads at once when the last read is stale, then reads on a timer like a return. */
  visited: () => Promise<void>
  /** A return to the page, or the page being hidden: when visible, reads at once unless a read started very recently, then reads on a timer while the page stays visible, up to the limit. */
  returned: () => Promise<void>
  /** Stops the timer until the next visit or return. */
  stop: () => void
}

/**
 * Schedules reads of the sponsorships on `/me`: at once on a visit when the last read is stale, or
 * on a return unless a read started very recently, then every `SPONSORSHIPS_POLL_MS` while the page
 * stays visible, for up to `SPONSORSHIPS_POLL_LIMIT_MS` after the visit or return. Nothing reads
 * at all after a 401, or before a 429's wait is over.
 */
export function createSponsorshipsPoll({ read, last, visible, now = () => Date.now() }: SponsorshipsPollOptions): SponsorshipsPoll {
  let timer: ReturnType<typeof setTimeout> | undefined
  let until = 0
  let reading: Promise<void> | undefined

  function clear() {
    clearTimeout(timer)
    timer = undefined
  }

  function schedule() {
    clear()
    const { at, refused, notBefore } = last()
    const due = Math.max(at + SPONSORSHIPS_POLL_MS, notBefore)
    if (refused || !visible() || due >= until) return
    timer = setTimeout(tick, due - now())
  }

  function readNow(): Promise<void> {
    if (reading || now() < last().notBefore) return reading ?? Promise.resolve()
    reading = read().then(() => {}, () => {}).finally(() => {
      reading = undefined
    })
    return reading
  }

  async function tick() {
    clear()
    if (!visible() || now() >= until || last().refused) return
    await readNow()
    schedule()
  }

  async function start(stale: boolean) {
    until = now() + SPONSORSHIPS_POLL_LIMIT_MS
    clear()
    if (reading) await reading
    else if (stale) await readNow()
    schedule()
  }

  return {
    visited() {
      return start(now() - last().at > SPONSORSHIPS_STALE_MS)
    },
    async returned() {
      if (!visible()) {
        clear()
        return
      }
      await start(now() - last().at >= SPONSORSHIPS_RETURN_GAP_MS)
    },
    stop() {
      clear()
      until = 0
    },
  }
}
