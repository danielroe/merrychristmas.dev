import type { GiftParty } from '#shared/types/gift'
import type { AccountSponsorship, PlacePresentsResult } from '#shared/utils/account/types'
import { MAX_PRESENTS_PER_REQUEST } from '#shared/utils/account/validation'

/** How long the first click waits for more before it is sent, so quick clicks share a request. */
const COLLECT_MS = 500

export interface PlaceRequest {
  id: string
  /** The sponsorship's recipient as its row shows it, so the server checks only that sponsorship. */
  to?: { id: number, login: string, type: GiftParty['type'] }
  anonymous: boolean
}

export interface PlacementBatch {
  requests: PlaceRequest[]
  /** The server's answer, or null when the request failed. */
  result: PlacePresentsResult | null
  error: unknown
}

export interface PresentPlacementOptions {
  sponsorships: Ref<AccountSponsorship[]>
  /** Fetches the user's gifts and sponsorships again, once the queue is empty. */
  reconcile: () => Promise<unknown>
  /** Called once per request with its outcome. */
  onBatch: (batch: PlacementBatch) => void
}

/**
 * Places presents optimistically. A row shows as placed as soon as it is asked for. Requests made
 * while one is in flight are collected and sent together in the next, up to the API's limit, so
 * quick clicks become one or two requests. A row the server refuses goes back to unplaced with a
 * reason; the rest stay placed. Once the queue is empty the user's data is fetched again, and only
 * then are the optimistic marks dropped, so no row flashes.
 */
export function usePresentPlacement({ sponsorships, reconcile, onBatch }: PresentPlacementOptions) {
  const $accountFetch = useAccountFetch()
  const optimistic = shallowRef(new Map<string, PlaceRequest>())
  const errors = shallowRef(new Map<string, string>())
  let queue: PlaceRequest[] = []
  let inFlight: PlaceRequest[] = []
  let running: Promise<void> | null = null
  let queued: (() => void) | null = null

  /** Tracks the queue as a change to the tree until all of it has been sent. */
  function holdQueue() {
    if (queued) return
    trackTreeChange(new Promise<void>((resolve) => {
      queued = resolve
    }))
  }

  function releaseQueue() {
    if (queue.length > 0) return
    queued?.()
    queued = null
  }

  function setOptimistic(change: (map: Map<string, PlaceRequest>) => void) {
    const next = new Map(optimistic.value)
    change(next)
    optimistic.value = next
  }

  function setErrors(change: (map: Map<string, string>) => void) {
    const next = new Map(errors.value)
    change(next)
    errors.value = next
  }

  function login(id: string) {
    return sponsorships.value.find(s => s.id === id)?.to.login ?? 'Its recipient'
  }

  async function send(requests: PlaceRequest[], keepalive = false): Promise<PlacementBatch> {
    try {
      const result = await trackTreeChange($accountFetch<PlacePresentsResult>('/api/account/presents', { method: 'POST', body: { presents: requests }, keepalive }), placed => placed.placed)
      return { requests, result, error: null }
    }
    catch (error) {
      return { requests, result: null, error }
    }
  }

  function settle(batch: PlacementBatch) {
    const refused = new Map<string, string>()
    if (!batch.result) {
      for (const request of batch.requests) refused.set(request.id, useAccountErrorMessage(batch.error, 'It could not be placed. Try again.'))
    }
    else {
      for (const id of batch.result.declined) refused.set(id, `${login(id)} removed this present, so it cannot be placed again.`)
      for (const id of batch.result.optedOut) refused.set(id, `${login(id)} does not take gifts on this tree.`)
      for (const id of batch.result.notFound) refused.set(id, 'This sponsorship is no longer active on GitHub.')
    }
    if (refused.size > 0) {
      setOptimistic((map) => {
        for (const id of refused.keys()) map.delete(id)
      })
      setErrors((map) => {
        for (const [id, reason] of refused) map.set(id, reason)
      })
    }
    onBatch(batch)
  }

  async function drain() {
    await new Promise(resolve => setTimeout(resolve, COLLECT_MS))
    do {
      while (queue.length > 0) {
        inFlight = queue.slice(0, MAX_PRESENTS_PER_REQUEST)
        queue = queue.slice(inFlight.length)
        const sent = send(inFlight)
        releaseQueue()
        settle(await sent)
        inFlight = []
      }
      await reconcile()
    } while (queue.length > 0)
    setOptimistic((map) => {
      for (const id of map.keys()) {
        if (!queue.some(request => request.id === id)) map.delete(id)
      }
    })
  }

  /** Shows the rows as placed and queues them for the next request. */
  function place(requests: PlaceRequest[]) {
    const fresh = requests.filter(request => !optimistic.value.has(request.id))
    if (fresh.length === 0) return running ?? Promise.resolve()
    setOptimistic((map) => {
      for (const request of fresh) map.set(request.id, request)
    })
    setErrors((map) => {
      for (const request of fresh) map.delete(request.id)
    })
    queue.push(...fresh)
    holdQueue()
    running ??= drain().finally(() => {
      running = null
    })
    return running
  }

  /** Sends anything still queued when the page goes away, so a click is not lost to navigation. */
  function flushOnLeave() {
    if (queue.length === 0) return
    const left = queue
    queue = []
    void send(left, true)
    releaseQueue()
  }

  onMounted(() => window.addEventListener('pagehide', flushOnLeave))
  onBeforeUnmount(() => {
    window.removeEventListener('pagehide', flushOnLeave)
    flushOnLeave()
  })

  return { optimistic, errors, place, busy: computed(() => optimistic.value.size > 0), pending: () => [...inFlight, ...queue] }
}
