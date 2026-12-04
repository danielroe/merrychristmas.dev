import { describe, expect, it } from 'vitest'
import { getPageOf, getPagePosition } from '../../shared/utils/paging'

const id = (i: number) => i.toString(16).padStart(20, '0')
const list = (count: number) => Array.from({ length: count }, (_, i) => ({ id: id(i) }))
const ids = (from: number, length: number) => Array.from({ length }, (_, i) => id(from + i))

describe('getPagePosition', () => {
  it('counts the page from the items before it, and the pages left from those after it', () => {
    expect(getPagePosition(0, 40, 'a', 'b', { size: 30, overflow: 6 })).toEqual({ previousCursor: null, nextCursor: 'b', page: 1, pages: 3 })
    expect(getPagePosition(30, 7, 'a', 'b', { size: 30, overflow: 6 })).toEqual({ previousCursor: 'a', nextCursor: 'b', page: 2, pages: 3 })
    expect(getPagePosition(60, 0, 'a', 'b', { size: 30, overflow: 6 })).toEqual({ previousCursor: 'a', nextCursor: null, page: 3, pages: 3 })
  })

  it('counts a part page before this one as a page of its own', () => {
    expect(getPagePosition(5, 0, 'a', 'b', { size: 30 })).toMatchObject({ page: 2, pages: 2 })
  })
})

describe('getPageOf', () => {
  const sizing = { size: 30, overflow: 6 }

  it('pages forward after a gift and back before one, landing on the same pages', () => {
    const items = list(67)
    const first = getPageOf(items, {}, sizing)
    expect(first.items.map(i => i.id)).toEqual(ids(0, 30))
    const second = getPageOf(items, { after: first.position.nextCursor! }, sizing)
    expect(second.items.map(i => i.id)).toEqual(ids(30, 30))
    expect(second.position).toMatchObject({ page: 2, pages: 3 })
    const last = getPageOf(items, { after: second.position.nextCursor! }, sizing)
    expect(last.items.map(i => i.id)).toEqual(ids(60, 7))
    expect(last.position.nextCursor).toBeNull()
    expect(getPageOf(items, { before: last.position.previousCursor! }, sizing).items).toEqual(second.items)
    expect(getPageOf(items, { before: second.position.previousCursor! }, sizing).items).toEqual(first.items)
  })

  it('keeps the next page right when gifts are added before the one shown', () => {
    const items = list(67).slice(10)
    const page = getPageOf(items, {}, sizing)
    const grown = [...list(10), ...items]
    expect(getPageOf(grown, { after: page.position.nextCursor! }, sizing).items[0]!.id).toBe(id(40))
  })

  it('gives the gifts at the end a cursor runs past', () => {
    const items = list(67)
    const past = getPageOf(items, { after: id(999) }, sizing)
    expect(past.items.map(i => i.id)).toEqual(ids(37, 30))
    expect(past.position.nextCursor).toBeNull()
    expect(getPageOf(items, { before: id(0) }, sizing).items.map(i => i.id)).toEqual(ids(0, 30))
  })
})
