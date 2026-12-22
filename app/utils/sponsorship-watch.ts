/** Waits between checks, growing from a few seconds, then repeating the last. */
export const WATCH_DELAYS_MS = [3000, 3000, 4000, 5000, 6000, 8000, 10_000, 12_000, 15_000, 20_000, 30_000]
/** How long a visible, open dialog keeps checking before it waits for "Check again". */
export const WATCH_LIMIT_MS = 15 * 60_000
/** The longest wait after the server asks for fewer requests. */
export const WATCH_SLOW_MAX_MS = 60_000
/** A return to the tab checks at once, unless a check finished this recently. */
const RETURN_GAP_MS = 2000

export type WatchOutcome
  = | { type: 'found' }
    | { type: 'none' }
    /** The server or GitHub asked for fewer requests, for this long when it said. */
    | { type: 'slow', retryAfterMs?: number }
    | { type: 'failed' }

export type WatchState = 'idle' | 'watching' | 'expired' | 'found' | 'failed'

export interface WatchOptions {
  check: () => Promise<WatchOutcome>
  /** Whether checks may run now: the dialog is open and the tab visible. */
  active: () => boolean
  onState: (state: WatchState) => void
  now?: () => number
}

export interface SponsorshipWatch {
  /** Starts watching, with the first check after the shortest wait. */
  start: () => void
  /** Checks at once when active, as on a return to the tab or reopening the dialog, and starts a new time limit. */
  resume: () => void
  /** Starts a new time limit after it ran out, and checks at once. */
  checkAgain: () => void
  /** Stops the timer until `resume`. */
  suspend: () => void
  state: () => WatchState
}

/**
 * Schedules checks for a new sponsorship: only while active, a few seconds apart at first and
 * further apart later, slower still when asked to slow down, and not at all after the time limit
 * until `checkAgain`.
 */
export function createSponsorshipWatch({ check, active, onState, now = () => Date.now() }: WatchOptions): SponsorshipWatch {
  let state: WatchState = 'idle'
  let timer: ReturnType<typeof setTimeout> | undefined
  let startedAt = 0
  let attempt = 0
  let slowMs = 0
  let notBefore = 0
  let lastCheck = -Infinity
  let checking = false

  function set(next: WatchState) {
    if (state === next) return
    state = next
    onState(next)
  }

  function clear() {
    clearTimeout(timer)
    timer = undefined
  }

  function schedule(delay: number) {
    clear()
    if (state !== 'watching' || !active()) return
    timer = setTimeout(tick, Math.max(0, delay, notBefore - now()))
  }

  async function tick() {
    clear()
    if (state !== 'watching' || checking || !active()) return
    if (now() - startedAt >= WATCH_LIMIT_MS) {
      set('expired')
      return
    }
    checking = true
    let outcome: WatchOutcome
    try {
      outcome = await check()
    }
    catch {
      outcome = { type: 'slow' }
    }
    finally {
      checking = false
      lastCheck = now()
    }
    if (state !== 'watching') return
    if (outcome.type === 'found') {
      set('found')
      return
    }
    if (outcome.type === 'failed') {
      set('failed')
      return
    }
    let delay: number
    if (outcome.type === 'slow') {
      slowMs = Math.min(WATCH_SLOW_MAX_MS, Math.max(slowMs * 2, outcome.retryAfterMs ?? 0, WATCH_DELAYS_MS.at(-1)!))
      notBefore = now() + slowMs
      delay = slowMs
    }
    else {
      slowMs = 0
      delay = WATCH_DELAYS_MS[Math.min(attempt++, WATCH_DELAYS_MS.length - 1)]!
    }
    schedule(delay)
  }

  function restart() {
    startedAt = now()
    attempt = 0
  }

  return {
    start() {
      if (state === 'found') return
      restart()
      set('watching')
      schedule(WATCH_DELAYS_MS[attempt++]!)
    },
    resume() {
      if (state !== 'watching' && state !== 'expired') return
      restart()
      set('watching')
      if (!checking) schedule(lastCheck + RETURN_GAP_MS - now())
    },
    checkAgain() {
      if (state === 'found' || checking) return
      restart()
      set('watching')
      schedule(0)
    },
    suspend: clear,
    state: () => state,
  }
}
