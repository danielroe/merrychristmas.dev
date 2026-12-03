import { describe, expect, it } from 'vitest'
import { toAnonymousPageview } from '../../shared/utils/analytics'

const ORIGIN = 'https://merrychristmas.dev'
const ID = '07f719621079d2d589bb'

function pageview(path: string) {
  return toAnonymousPageview({ type: 'pageview' as const, url: `${ORIGIN}${path}` })?.url
}

describe('toAnonymousPageview', () => {
  it('reports a gift page without its ID or query', () => {
    expect(pageview('/gift/abc?x=1')).toBe(`${ORIGIN}/gift/[id]`)
    expect(pageview(`/gift/${ID}`)).toBe(`${ORIGIN}/gift/[id]`)
    expect(pageview(`/gift/${ID}/`)).toBe(`${ORIGIN}/gift/[id]`)
    expect(pageview(`/GIFT/${ID}#tag`)).toBe(`${ORIGIN}/gift/[id]`)
    expect(pageview(`/gift/${ID}/more?gift=${ID}`)).toBe(`${ORIGIN}/gift/[id]`)
  })

  it('reports any path that could carry a gift ID as a gift page', () => {
    for (const path of [`/gift%2F${ID}`, `/gift%252F${ID}`, `//gift/${ID}`, `/%67ift/${ID}`, `/gift;${ID}`, `/gift.${ID}`, `/@${ID}`, `/${ID.toUpperCase()}`, `/x/${ID}/y`, `/%30${ID.slice(1)}`]) {
      expect(pageview(path), path).toBe(`${ORIGIN}/gift/[id]`)
    }
  })

  it('drops a page view whose URL or path cannot be read', () => {
    expect(toAnonymousPageview({ type: 'pageview', url: 'not a url' })).toBeNull()
    expect(toAnonymousPageview({ type: 'pageview', url: `${ORIGIN}/%E0%A4%A` })).toBeNull()
    expect(toAnonymousPageview({ type: 'pageview', url: `${ORIGIN}/gift%2525252525252F${ID}` })).toBeNull()
  })

  it('reports a sender\'s presents page without the login', () => {
    for (const path of ['/from/mitten', '/from/mitten/', '/FROM/Mitten?x=1', '/from/mitten#presents', '//from/mitten', '/from%2Fmitten', '/%66rom/mitten']) {
      expect(pageview(path), path).toBe(`${ORIGIN}/from/[login]`)
    }
  })

  it('reports a gift on the tree as the tree', () => {
    expect(pageview('/?gift=abc')).toBe(`${ORIGIN}/`)
    expect(pageview(`/?utm_source=x&gift=${ID}#${ID}`)).toBe(`${ORIGIN}/`)
  })

  it('strips the query and fragment from every other page', () => {
    expect(pageview('/gifts?kind=present&q=alice&cursor=abc')).toBe(`${ORIGIN}/gifts`)
    expect(pageview('/discover?signin=failed')).toBe(`${ORIGIN}/discover`)
    expect(pageview('/me#gifts')).toBe(`${ORIGIN}/me`)
    expect(pageview('/privacy')).toBe(`${ORIGIN}/privacy`)
  })

  it('keeps the rest of the event', () => {
    expect(toAnonymousPageview({ type: 'pageview', url: `${ORIGIN}/?gift=abc`, extra: 1 })).toEqual({ type: 'pageview', url: `${ORIGIN}/`, extra: 1 })
  })

  it('drops every event that is not a page view', () => {
    expect(toAnonymousPageview({ type: 'event', url: `${ORIGIN}/me` })).toBeNull()
  })
})
