import { describe, expect, it } from 'vitest'
import type { TreeSnapshot } from '../../shared/types/gift'
import { snapshotChanges, withVisitorGifts } from '../../shared/utils/art/snapshot'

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

describe('the visitor\'s own gifts', () => {
  it('adds the ones the tree does not have yet, with the counts', () => {
    const merged = withVisitorGifts(tree(['aa'], ['bb']), { shown: [{ id: 'aa', kind: 'present' }, { id: 'cc', kind: 'present', isNew: true }, { id: 'dd', kind: 'ornament' }], gone: new Map() })
    expect(merged).toEqual({ stats: { presents: 2, ornaments: 2, newThisChristmas: 1 }, presents: ['aa', 'cc'], ornaments: ['bb', 'dd'] })
  })

  it('leaves out the ones they removed or switched, unless they are theirs again', () => {
    const merged = withVisitorGifts(tree(['aa', 'bb', 'cc'], ['dd']), { shown: [{ id: 'bb', kind: 'present' }], gone: new Map([['aa', false], ['bb', false], ['dd', false], ['zz', false]]) })
    expect(merged).toEqual({ stats: { presents: 2, ornaments: 0, newThisChristmas: 0 }, presents: ['bb', 'cc'], ornaments: [] })
  })

  it('takes a present new this Christmas that they removed or switched off the new count too', () => {
    const snapshot = { ...tree(['aa', 'bb', 'cc'], ['dd']), stats: { presents: 3, ornaments: 1, newThisChristmas: 2 } }
    const merged = withVisitorGifts(snapshot, { shown: [], gone: new Map([['aa', true], ['cc', false], ['dd', false], ['zz', true]]) })
    expect(merged).toEqual({ stats: { presents: 1, ornaments: 0, newThisChristmas: 1 }, presents: ['bb'], ornaments: [] })
  })

  it('never counts fewer new presents than presents', () => {
    const snapshot = { ...tree(['aa'], []), stats: { presents: 1, ornaments: 0, newThisChristmas: 1 } }
    const merged = withVisitorGifts(snapshot, { shown: [], gone: new Map([['aa', true]]) })
    expect(merged.stats).toEqual({ presents: 0, ornaments: 0, newThisChristmas: 0 })
  })

  it('returns the same snapshot when it already agrees', () => {
    const snapshot = tree(['aa'], ['bb'])
    expect(withVisitorGifts(snapshot, { shown: [{ id: 'aa', kind: 'present' }], gone: new Map([['zz', true]]) })).toBe(snapshot)
  })
})
