import { defineHandler, getCookie, getRequestURL } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
import { refreshPageSession } from '../utils/github-session'

/**
 * The sealed session cookie the request carries, if it carries one. `getCookie` finds a cookie by
 * its whole name, so another cookie whose name merely ends the same way is not mistaken for it.
 */
function sessionSeal(event: RequestEvent): string | undefined {
  const seal = getCookie(event, USER_SESSION_COOKIE_NAME) ?? getCookie(event, `${USER_SESSION_COOKIE_NAME}.0`)
  // A session cookie that is not an iron seal cannot unseal, and reading one would seal an empty
  // session onto the response, which a visitor who is not signed in has no use for.
  return seal?.startsWith('Fe26.2**') ? seal : undefined
}

/**
 * Refreshes an expiring GitHub token on the request that renders a page, so the response carries
 * the new session cookie to the browser. The reads a page makes as it renders run as sub-requests,
 * whose `Set-Cookie` is dropped.
 */
export default defineHandler(async (event) => {
  if (event.req.method !== 'GET' && event.req.method !== 'HEAD') {
    return
  }
  const { pathname } = getRequestURL(event)
  if (pathname.startsWith('/_') || pathname.startsWith('/api/') || pathname.startsWith('/auth/') || /\.[a-z0-9]+$/i.test(pathname)) {
    return
  }
  if (!sessionSeal(event)) {
    return
  }
  await refreshPageSession(event)
})
