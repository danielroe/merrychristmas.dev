import { describe, expect, it } from 'vitest'
import type { TreeSnapshot } from '../../shared/types/gift'
import { snapshotChanges } from '../../shared/utils/art/snapshot'

const tree = (presents: string[], ornaments: string[]): TreeSnapshot => ({
  stats: { presents: presents.length, ornaments: ornaments.length, newThisChristmas: 0 },
  presents,
  ornaments,
})

describe('snapshot changes', () => {
  it('finds added and removed gifts whatever order they arrive in', () => {
    const before = tree(['aa', 'bb', 'cc'], ['dd'])
    const after = tree(['ee', 'cc', 'aa'], ['ff', 'dd'])
    expect(snapshotChanges(before, after)).toEqual({
      added: [{ id: 'ee', kind: 'present' }, { id: 'ff', kind: 'ornament' }],
      removed: ['bb'],
    })
  })

  it('sees nothing when only the order changes', () => {
    expect(snapshotChanges(tree(['aa', 'bb'], ['cc']), tree(['bb', 'aa'], ['cc']))).toEqual({ added: [], removed: [] })
  })

  it('matches gifts by ID across kinds', () => {
    expect(snapshotChanges(tree(['aa'], []), tree([], ['aa']))).toEqual({ added: [], removed: [] })
    expect(snapshotChanges(tree(['aa'], []), tree([], ['bb']))).toEqual({ added: [{ id: 'bb', kind: 'ornament' }], removed: ['aa'] })
  })
})
