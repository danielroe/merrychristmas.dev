import type { TreeSnapshot } from '../../types/gift'

export interface SnapshotChanges {
  /** Gifts in the new snapshot that were not in the old one. */
  added: { id: string, kind: 'present' | 'ornament' }[]
  /** Gifts that left, because they were removed or switched between open and anonymous. */
  removed: string[]
}

/** What changed between two snapshots of the tree. The arrays are treated as unordered sets. */
export function snapshotChanges(previous: TreeSnapshot, next: TreeSnapshot): SnapshotChanges {
  const before = new Set([...previous.presents, ...previous.ornaments])
  const after = new Set([...next.presents, ...next.ornaments])
  const added: SnapshotChanges['added'] = []
  for (const id of next.presents) if (!before.has(id)) added.push({ id, kind: 'present' })
  for (const id of next.ornaments) if (!before.has(id)) added.push({ id, kind: 'ornament' })
  added.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const removed = [...before].filter(id => !after.has(id)).sort()
  return { added, removed }
}
