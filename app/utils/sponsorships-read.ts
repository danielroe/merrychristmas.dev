import { WATCH_DELAYS_MS, WATCH_SLOW_MAX_MS } from './sponsorship-watch'

/** The last read of the signed-in user's sponsorships, from any page. */
export interface SponsorshipsRead {
  /** When it started, or 0 before the first. */
  at: number
  /** Whether it was refused with a 401 or a 429, which stops reading them on a timer. */
  refused: boolean
  /** No read starts before this: a while after a 429, and never after a 401 until a new session. */
  notBefore: number
}

export function createSponsorshipsRead(): SponsorshipsRead {
  return { at: 0, refused: false, notBefore: 0 }
}

/** Milliseconds to wait, from a `Retry-After` header or from the reset time GitHub's rate limit reported. */
export function retryAfterMs(error: unknown): number | undefined {
  const failure = error as { response?: { headers?: Headers }, data?: { data?: { resetAt?: unknown } } }
  const header = Number(failure.response?.headers?.get('retry-after'))
  if (Number.isFinite(header) && header > 0) return header * 1000
  const resetAt = failure.data?.data?.resetAt
  if (typeof resetAt === 'string') {
    const wait = new Date(resetAt).getTime() - Date.now()
    if (wait > 0) return wait
  }
  return undefined
}

/** Records how a read that started at `read.at` was answered. */
export function settleSponsorshipsRead(read: SponsorshipsRead, status: number, waitMs: number | undefined, now = Date.now()) {
  read.refused = status === 401 || status === 429
  read.notBefore = status === 401
    ? Infinity
    : status === 429 ? now + Math.min(WATCH_SLOW_MAX_MS, Math.max(waitMs ?? 0, WATCH_DELAYS_MS.at(-1)!)) : 0
}

interface ReadHooks {
  onRequest: () => void
  onResponse: (context: { response: { status: number, headers: Headers, _data?: unknown } }) => void
}

/**
 * The hooks that record a read of the sponsorships on `read`, to spread into the `useFetch` or
 * `$fetch` options of every read.
 */
export function trackSponsorshipsRead(read: SponsorshipsRead): ReadHooks {
  return {
    onRequest() {
      read.at = Date.now()
    },
    ...trackSponsorshipLookup(read),
  }
}

/**
 * The hook that records how a lookup of one sponsorship was answered on `read`, without counting
 * it as a read of them all.
 */
export function trackSponsorshipLookup(read: SponsorshipsRead): Pick<ReadHooks, 'onResponse'> {
  return {
    onResponse({ response }) {
      settleSponsorshipsRead(read, response.status, retryAfterMs({ response, data: response._data }))
    },
  }
}
