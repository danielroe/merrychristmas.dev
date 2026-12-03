import type { TreeStats } from '#shared/types/gift'
import type { StatRow } from '#shared/utils/art/stats'

const STATS_KEY = 'mc:stats'

export interface CachedTreeStats {
  stats: TreeStats
  /** The stats panel's text as the last visit rendered it, so the browser can show it before hydration. */
  rows: StatRow[]
}

/**
 * The last visit's counts and rows, or null when anything in the stored value is not one of the
 * four rows the panel renders. The pre-hydration script is this function's source, so a row the
 * script shows is a row the client keeps.
 */
export function readStoredTreeStats(value: unknown): CachedTreeStats | null {
  if (!value || typeof value !== 'object') return null
  const stored = value as Record<string, unknown>
  const stats = stored.stats as Record<string, unknown> | null | undefined
  if (!stats || typeof stats !== 'object') return null
  const isCount = (count: unknown) => typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 && count <= 10_000_000
  if (!isCount(stats.presents) || !isCount(stats.ornaments) || !isCount(stats.newThisChristmas)) return null
  if (!Array.isArray(stored.rows) || stored.rows.length !== 4) return null
  const icons = ['light', 'present', 'ornament', 'tree']
  const known = { light: true, present: true, ornament: true, tree: true }
  for (let index = 0; index < icons.length; index++) {
    const row = stored.rows[index] as Record<string, unknown> | null
    if (!row || typeof row !== 'object') return null
    const icon = row.icon
    const text = row.value
    const label = row.label
    const shortLabel = row.shortLabel
    const qualifier = row.qualifier
    if (typeof icon !== 'string' || !Object.hasOwn(known, icon) || icon !== icons[index]) return null
    if (typeof text !== 'string' || text.length === 0 || text.length > 24) return null
    if (typeof label !== 'string' || label.length === 0 || label.length > 64) return null
    if (typeof shortLabel !== 'string' || shortLabel.length === 0 || shortLabel.length > 64) return null
    if (typeof qualifier !== 'string' || qualifier.length > 64) return null
    const qualified = qualifier.length > 0
    if (qualified !== (icon === 'light' || icon === 'present')) return null
    if (label !== (qualified ? `${shortLabel} ${qualifier}` : shortLabel)) return null
  }
  return {
    stats: {
      presents: stats.presents as number,
      ornaments: stats.ornaments as number,
      newThisChristmas: stats.newThisChristmas as number,
    },
    rows: stored.rows as StatRow[],
  }
}

function read(): CachedTreeStats | null {
  try {
    const raw = localStorage.getItem(STATS_KEY)
    return readStoredTreeStats(raw ? JSON.parse(raw) : null)
  }
  catch {
    return null
  }
}

/** The counts and stats panel text the last visit saw, for a prerendered page to show before hydration. */
export function cachedTreeStats(): CachedTreeStats | null {
  return import.meta.server ? null : read()
}

/** Remembers the counts and stats panel text for the next prerendered visit. */
export function rememberTreeStats(stats: TreeStats, rows: StatRow[]) {
  if (import.meta.server) return
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify({ stats, rows } satisfies CachedTreeStats))
  }
  catch {
    // Storage that is full or blocked leaves the page as it is.
  }
}

/** The script a prerendered page runs before hydration, built from the validator the client uses. */
export function treeStatsPrehydrateScript(): string {
  return `(() => {
  const read = ${readStoredTreeStats.toString()}
  try {
    const raw = localStorage.getItem('${STATS_KEY}')
    const cached = raw ? read(JSON.parse(raw)) : null
    if (!cached) {
      if (raw !== null) localStorage.removeItem('${STATS_KEY}')
      return
    }
    const list = document.querySelector('.tree-stats')
    if (!list) return
    for (const row of cached.rows) {
      const item = list.querySelector('.tree-stats__row--' + row.icon)
      if (!item) continue
      const value = item.querySelector('.tree-stats__value')
      if (value) value.textContent = row.value
      const label = item.querySelector('.tree-stats__label')
      if (!label) continue
      for (let node = label.firstChild; node; node = node.nextSibling) {
        if (node.nodeType === 3) {
          node.data = row.shortLabel
          break
        }
      }
      const qualifier = label.querySelector('.tree-stats__qualifier')
      if (qualifier) qualifier.textContent = row.qualifier ? ' ' + row.qualifier : ''
    }
    list.removeAttribute('aria-busy')
  }
  catch {
    // Storage that is blocked or full leaves the page as it is.
  }
})()`
}
