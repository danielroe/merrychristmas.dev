import type { PagePosition } from '../types/gift'

/** Which page to show: the one after a gift, the one before a gift, or the first. */
export interface PageCursor {
  /** ID of the gift the page starts after. */
  after?: string
  /** ID of the gift the page ends before. Wins over `after`. */
  before?: string
}

/** How a list is cut into pages. */
export interface PageSize {
  size: number
  /** How many more an end page may take instead of leaving a near-empty page beyond it. */
  overflow?: number
}

/**
 * Where a page sits in its list, from how many items come before and after it. Pages are counted
 * from the items before this one, so a list that changed since the last page only moves the
 * count, never what the next or previous page shows.
 */
export function getPagePosition(before: number, after: number, firstId: string | undefined, lastId: string | undefined, { size, overflow = 0 }: PageSize): PagePosition {
  const page = 1 + Math.ceil(before / size)
  return {
    previousCursor: before > 0 && firstId ? firstId : null,
    nextCursor: after > 0 && lastId ? lastId : null,
    page,
    pages: page + countPages(after, size, overflow),
  }
}

/**
 * The page of `items`, which are in ascending ID order, that `cursor` asks for. A cursor past
 * either end gives the page at that end. For the fixtures, which hold their lists in memory.
 */
export function getPageOf<T extends { id: string }>(items: readonly T[], cursor: PageCursor, sizing: PageSize): { items: T[], position: PagePosition } {
  const most = sizing.size + (sizing.overflow ?? 0)
  const take = (list: T[]) => list.length > most ? list.slice(0, sizing.size) : list
  let shown: T[]
  if (cursor.before !== undefined) {
    const before = cursor.before
    shown = take(items.filter(item => item.id < before).reverse()).reverse()
    if (shown.length === 0) shown = take([...items])
  }
  else {
    const after = cursor.after
    shown = take(after === undefined ? [...items] : items.filter(item => item.id > after))
    if (shown.length === 0) shown = take([...items].reverse()).reverse()
  }
  const start = shown.length ? items.indexOf(shown[0]!) : 0
  const position = getPagePosition(start, items.length - start - shown.length, shown[0]?.id, shown.at(-1)?.id, sizing)
  return { items: shown, position }
}

/** How many pages `count` items take, the last taking up to `overflow` more than `size`. */
function countPages(count: number, size: number, overflow: number): number {
  if (count === 0) return 0
  return count <= size + overflow ? 1 : Math.ceil((count - overflow) / size)
}
