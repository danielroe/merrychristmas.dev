import type { TreeStats } from '#shared/types/gift'
import type { StatRow } from '#shared/utils/art/stats'

const STATS_KEY = 'mc:stats'

export interface CachedTreeStats {
  stats: TreeStats
  /** The stats panel's text as the last visit rendered it, so the browser can show it before hydration. */
  rows: StatRow[]
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isStats(value: unknown): value is TreeStats {
  if (!value || typeof value !== 'object') return false
  const stats = value as Record<string, unknown>
  return isCount(stats.presents) && isCount(stats.ornaments) && isCount(stats.newThisChristmas)
}

const ICONS = new Set(['light', 'present', 'ornament', 'tree'])

function isRow(value: unknown): value is StatRow {
  if (!value || typeof value !== 'object') return false
  const row = value as Record<string, unknown>
  return typeof row.icon === 'string' && ICONS.has(row.icon)
    && typeof row.value === 'string' && row.value.length > 0 && row.value.length <= 24
    && typeof row.label === 'string' && row.label.length <= 64
    && typeof row.shortLabel === 'string'
    && typeof row.qualifier === 'string'
}

function read(): CachedTreeStats | null {
  try {
    const stored = JSON.parse(localStorage.getItem(STATS_KEY) ?? 'null') as unknown
    if (!stored || typeof stored !== 'object') return null
    const cached = stored as Record<string, unknown>
    if (!isStats(cached.stats)) return null
    if (!Array.isArray(cached.rows) || cached.rows.length !== 4 || !cached.rows.every(isRow)) return null
    return { stats: cached.stats, rows: cached.rows }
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
