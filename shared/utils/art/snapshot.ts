import type { GiftKind, TreeSnapshot } from '../../types/gift'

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

export interface VisitorGifts {
  /** The visitor's own gifts that are public now. `isNew` is whether a present's sponsorship is new this Christmas, when known. */
  shown: { id: string, kind: GiftKind, isNew?: boolean }[]
  /** Gifts the visitor removed or switched to another ID, each with whether it is a present counted as new this Christmas. */
  gone: ReadonlyMap<string, boolean>
}

/**
 * The snapshot with the visitor's own public gifts added and the ones they took off left out,
 * for a snapshot older than their last change. The counts follow. Returns the same snapshot when
 * nothing differs.
 */
export function withVisitorGifts(snapshot: TreeSnapshot, { shown, gone }: VisitorGifts): TreeSnapshot {
  const mine = new Set(shown.map(gift => gift.id))
  const drop = new Set([...gone.keys()].filter(id => !mine.has(id)))
  if (mine.size === 0 && drop.size === 0) return snapshot
  const present = new Set([...snapshot.presents, ...snapshot.ornaments])
  const missing = shown.filter(gift => !present.has(gift.id))
  const dropped = [...drop].filter(id => present.has(id))
  if (missing.length === 0 && dropped.length === 0) return snapshot
  const keep = (id: string) => !drop.has(id)
  const presents = [...snapshot.presents.filter(keep), ...missing.filter(gift => gift.kind === 'present').map(gift => gift.id)]
  const ornaments = [...snapshot.ornaments.filter(keep), ...missing.filter(gift => gift.kind === 'ornament').map(gift => gift.id)]
  const stats = {
    presents: snapshot.stats.presents + presents.length - snapshot.presents.length,
    ornaments: snapshot.stats.ornaments + ornaments.length - snapshot.ornaments.length,
    newThisChristmas: snapshot.stats.newThisChristmas
      + missing.filter(gift => gift.kind === 'present' && gift.isNew).length
      - dropped.filter(id => gone.get(id) && snapshot.presents.includes(id)).length,
  }
  return { stats, presents, ornaments }
}
