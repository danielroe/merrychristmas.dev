import type { TreeSnapshot } from '#shared/types/gift'
import { snapshotChanges } from '#shared/utils/art/snapshot'
import type { ParsedTree } from './useTreeView'

function parseHere(previous: TreeSnapshot, text: string): ParsedTree {
  const snapshot = JSON.parse(text) as TreeSnapshot
  return { snapshot, ...snapshotChanges(previous, snapshot) }
}

/** How often the open, visible tree checks for new gifts. */
export const TREE_REFRESH_MS = 45_000
/** Arrivals are spoken at most this often. */
const SPEAK_EVERY_MS = 60_000

declare global {
  interface Window {
    __TREE_REFRESH_MS__?: number
  }
}

/** The gifts each refreshed snapshot added, so the tree need not compare snapshots again. */
export const treeSnapshotAdditions = new WeakMap<TreeSnapshot, string[]>()

export interface TreeRefreshOptions {
  /** Parses a changed tree and compares it with the last one, off the main thread. Null falls back to doing it here. */
  parse?: (text: string) => Promise<ParsedTree | null>
}

/**
 * Checks the tree for newly published or removed gifts while the page is
 * visible, and replaces the snapshot when something changed. A response
 * equal to the last one, or a 304 to a conditional request, stops there.
 * Returns `load` for the first fetch and a polite announcement of arrivals
 * that changes at most once a minute.
 */
export function useTreeRefresh(url: string, snapshot: ShallowRef<TreeSnapshot | null>, options: TreeRefreshOptions = {}) {
  const arrivals = shallowRef('')
  let lastText = ''
  let validator = ''
  let disposed = false
  const requests = new Set<AbortController>()

  /**
   * The tree's text and validator when it differs from the last response, or null when it has
   * not changed. Neither is remembered until `remember` is called, so a response that fails to
   * apply is fetched again on the next check.
   */
  async function fetchText(): Promise<{ text: string, etag: string } | null> {
    const controller = new AbortController()
    requests.add(controller)
    try {
      const response = await fetch(url, { headers: validator ? { 'if-none-match': validator } : {}, signal: controller.signal })
      if (response.status === 304) return null
      if (!response.ok) throw new Error(`The tree responded with ${response.status}`)
      const etag = response.headers.get('etag') ?? ''
      const text = await response.text()
      if (disposed) throw new DOMException('The tree is no longer shown', 'AbortError')
      if (text === lastText) {
        validator = etag
        return null
      }
      return { text, etag }
    }
    finally {
      requests.delete(controller)
    }
  }

  function remember(fetched: { text: string, etag: string }) {
    lastText = fetched.text
    validator = fetched.etag
  }

  /** The first snapshot. Rejects once the tree is unmounted. */
  async function load(): Promise<TreeSnapshot> {
    lastText = ''
    validator = ''
    const fetched = (await fetchText())!
    if (disposed) throw new DOMException('The tree is no longer shown', 'AbortError')
    const parsed = JSON.parse(fetched.text) as TreeSnapshot
    remember(fetched)
    return parsed
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  let speakTimer: ReturnType<typeof setTimeout> | undefined
  let lastCheck = 0
  let lastSpoken = -Infinity
  let unspoken = 0

  const interval = () => window.__TREE_REFRESH_MS__ ?? TREE_REFRESH_MS

  function schedule() {
    clearTimeout(timer)
    if (disposed || document.hidden) return
    timer = setTimeout(check, Math.max(0, interval() - (Date.now() - lastCheck)))
  }

  async function check() {
    lastCheck = Date.now()
    const previous = snapshot.value
    if (previous && !document.hidden) {
      try {
        const fetched = await fetchText()
        if (disposed) return
        if (fetched !== null) {
          const parsed = await options.parse?.(fetched.text) ?? parseHere(previous, fetched.text)
          if (disposed) return
          remember(fetched)
          const next = parsed.snapshot
          const statsChanged = JSON.stringify(previous.stats) !== JSON.stringify(next.stats)
          if (parsed.added.length || parsed.removed.length || statsChanged) {
            treeSnapshotAdditions.set(next, parsed.added.map(gift => gift.id))
            snapshot.value = next
          }
          if (parsed.added.length) note(parsed.added.length)
        }
      }
      catch {
        // The next check tries again.
      }
    }
    if (!disposed) schedule()
  }

  function note(count: number) {
    if (disposed) return
    unspoken += count
    const wait = lastSpoken + SPEAK_EVERY_MS - Date.now()
    if (wait <= 0) speak()
    else speakTimer ??= setTimeout(speak, wait)
  }

  function speak() {
    speakTimer = undefined
    const stats = snapshot.value?.stats
    if (!unspoken || !stats) return
    const format = new Intl.NumberFormat('en-GB')
    arrivals.value = `${format.format(unspoken)} new ${unspoken === 1 ? 'gift has' : 'gifts have'} arrived. The tree now has ${format.format(stats.presents)} presents and ${format.format(stats.ornaments)} ornaments.`
    unspoken = 0
    lastSpoken = Date.now()
  }

  function onVisibility() {
    if (document.hidden) clearTimeout(timer)
    else schedule()
  }

  onMounted(() => {
    lastCheck = Date.now()
    document.addEventListener('visibilitychange', onVisibility)
    schedule()
  })

  onBeforeUnmount(() => {
    disposed = true
    for (const controller of requests) controller.abort()
    clearTimeout(timer)
    clearTimeout(speakTimer)
    document.removeEventListener('visibilitychange', onVisibility)
  })

  return { arrivals, load }
}
