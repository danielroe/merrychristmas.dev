/**
 * Rows sorted by `key`, for a statement that writes several rows at once. Statements that write
 * shared rows in the same order cannot deadlock on them.
 */
export function byKey<T>(rows: readonly T[], key: (row: T) => string | number): T[] {
  return [...rows].sort((a, b) => {
    const x = key(a)
    const y = key(b)
    return x < y ? -1 : x > y ? 1 : 0
  })
}
