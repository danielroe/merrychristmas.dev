import { RegistryError } from './npm'

/** Below this many requests left in its window, a host is sent nothing more until the window resets. */
const RATE_LIMIT_FLOOR = 100
/** How long a host that rate limits without a usable reset time is sent nothing. */
const DEFAULT_BACKOFF_MS = 60_000
/** The longest a host is sent nothing, whatever its headers say. */
const MAX_BACKOFF_MS = 60 * 60_000
/** The longest one lookup waits for a host to take requests again before it fails. */
const MAX_RETRY_WAIT_MS = 2000

/** The time `Retry-After`, as seconds or an HTTP date, gives, in milliseconds since the epoch. */
function retryAfter(value: string | null, now: number): number | null {
  if (!value) {
    return null
  }
  if (/^\d+$/.test(value.trim())) {
    return now + Number(value) * 1000
  }
  const date = Date.parse(value)
  return Number.isNaN(date) ? null : date
}

function headerNumber(headers: Headers, name: string): number | null {
  const value = headers.get(name)
  const parsed = Number(value)
  return value && Number.isFinite(parsed) ? parsed : null
}

/**
 * The end of the back-off a registry response calls for, in milliseconds since the epoch, or null
 * for none. A `429` backs off until `Retry-After`, then `x-ratelimit-reset`, then for a minute; a
 * `503` with `Retry-After` until `Retry-After`. Fewer than `RATE_LIMIT_FLOOR` requests left backs
 * off until `x-ratelimit-reset`. No back-off lasts more than an hour.
 */
export function backoffUntil(response: Response, now: number): number | null {
  const { headers, status } = response
  const after = retryAfter(headers.get('retry-after'), now)
  const resetSeconds = headerNumber(headers, 'x-ratelimit-reset')
  const reset = resetSeconds === null ? null : resetSeconds * 1000
  const remaining = headerNumber(headers, 'x-ratelimit-remaining')
  let until: number | null = null
  if (status === 429) {
    until = after !== null && after > now ? after : reset !== null && reset > now ? reset : now + DEFAULT_BACKOFF_MS
  }
  else if (status === 503 && after !== null) {
    until = after
  }
  if (remaining !== null && remaining < RATE_LIMIT_FLOOR && reset !== null) {
    until = Math.max(until ?? reset, reset)
  }
  return until === null ? null : Math.min(until, now + MAX_BACKOFF_MS)
}

/** When each registry host may be sent requests again, shared by every scan that uses it. */
export class RegistryHosts {
  readonly #closedUntil = new Map<string, number>()

  /** Milliseconds until `host` may be sent a request, or 0 when it may be now. */
  waitFor(host: string, now: number): number {
    const until = this.#closedUntil.get(host)
    if (until === undefined) {
      return 0
    }
    if (until <= now) {
      this.#closedUntil.delete(host)
      return 0
    }
    return until - now
  }

  /** Records the back-off `response` calls for on `host`, and returns whether there is one. */
  observe(host: string, response: Response, now: number): boolean {
    const until = backoffUntil(response, now)
    if (until === null || until <= now) {
      return false
    }
    this.#closedUntil.set(host, Math.max(until, this.#closedUntil.get(host) ?? 0))
    return true
  }
}

/** The registry hosts of this server instance. */
export const sharedRegistryHosts = new RegistryHosts()

interface RegistryFetchOptions {
  hosts: RegistryHosts
  /** Milliseconds since the epoch. */
  clock: () => number
  sleep: (ms: number) => Promise<void>
  /** Whether there is time left to wait this long and still send the request. */
  canWait: (ms: number) => boolean
}

/**
 * `fetch` for registry lookups that sends nothing to a host during its back-off. A request waits
 * out a back-off of up to `MAX_RETRY_WAIT_MS` in all, before it is sent or to retry once a response
 * that started one.
 *
 * @throws {RegistryError} when the host's back-off lasts longer than that.
 */
export function createRegistryFetch(fetchImpl: typeof globalThis.fetch, options: RegistryFetchOptions): typeof globalThis.fetch {
  const { hosts, clock, sleep, canWait } = options
  return async (input, init) => {
    const host = new URL(input instanceof Request ? input.url : input).host
    let waited = 0
    async function ready(): Promise<boolean> {
      for (let wait = hosts.waitFor(host, clock()); wait > 0; wait = hosts.waitFor(host, clock())) {
        if (waited + wait > MAX_RETRY_WAIT_MS || !canWait(wait)) {
          return false
        }
        waited += wait
        await sleep(wait)
      }
      return true
    }
    async function send(): Promise<{ response: Response, refused: boolean }> {
      const response = await fetchImpl(input, init)
      return { response, refused: hosts.observe(host, response, clock()) && !response.ok }
    }

    if (!await ready()) {
      throw new RegistryError(`Lookups to ${host} are paused.`)
    }
    const first = await send()
    if (!first.refused || !await ready()) {
      return first.response
    }
    await first.response.body?.cancel().catch(() => {})
    return (await send()).response
  }
}
