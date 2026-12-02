import { GIFT_ID_PATTERN } from '../../types/gift'

const SIGN_IN_FALLBACK = '/me'

const RETURN_PAGES = ['/', '/discover', '/gifts', '/me', '/privacy'] as const

/**
 * The page a sign-in started from `path` returns to. Only the pages listed here, and gift pages
 * whose ID matches `GIFT_ID_PATTERN` exactly, can be chosen. Anything else gives `/me`.
 */
export function signInReturn(path: unknown): string {
  if (typeof path !== 'string') return SIGN_IN_FALLBACK
  const page = RETURN_PAGES.find(candidate => candidate === path)
  if (page) return page
  const id = path.startsWith('/gift/') ? path.slice('/gift/'.length) : ''
  return GIFT_ID_PATTERN.test(id) ? `/gift/${id}` : SIGN_IN_FALLBACK
}

/** The sign-in link for the page at `path`, which returns there once signed in. */
export function signInHref(path: string): string {
  const back = signInReturn(path)
  return back === SIGN_IN_FALLBACK ? '/auth/github' : `/auth/github?return=${encodeURIComponent(back)}`
}
