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

  /** The tree's text when it differs from the last response, or null when it has not changed. */
  async function fetchText(): Promise<string | null> {
    const response = await fetch(url, { headers: validator ? { 'if-none-match': validator } : {} })
    if (response.status === 304) return null
    if (!response.ok) throw new Error(`The tree responded with ${response.status}`)
    validator = response.headers.get('etag') ?? ''
    const text = await response.text()
    if (text === lastText) return null
    lastText = text
    return text
  }

  async function load(): Promise<TreeSnapshot> {
    lastText = ''
    validator = ''
    return JSON.parse((await fetchText())!) as TreeSnapshot
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  let speakTimer: ReturnType<typeof setTimeout> | undefined
  let lastCheck = 0
  let lastSpoken = -Infinity
  let unspoken = 0

  const interval = () => window.__TREE_REFRESH_MS__ ?? TREE_REFRESH_MS

  function schedule() {
    clearTimeout(timer)
    if (document.hidden) return
    timer = setTimeout(check, Math.max(0, interval() - (Date.now() - lastCheck)))
  }

  async function check() {
    lastCheck = Date.now()
    const previous = snapshot.value
    if (previous && !document.hidden) {
      try {
        const text = await fetchText()
        if (text !== null) {
          const parsed = await options.parse?.(text) ?? parseHere(previous, text)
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
    schedule()
  }

  function note(count: number) {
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
    clearTimeout(timer)
    clearTimeout(speakTimer)
    document.removeEventListener('visibilitychange', onVisibility)
  })

  return { arrivals, load }
}
