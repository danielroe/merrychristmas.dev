import { defineHandler, getRequestURL } from 'nuxt/server'
import { refreshPageSession } from '../utils/github-session'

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
  if (pathname.startsWith('/_') || pathname.startsWith('/api/') || /\.[a-z0-9]+$/i.test(pathname)) {
    return
  }
  // A visitor with no session cookie has nothing to refresh, and reading the session would set one.
  if (!event.req.headers.get('cookie')?.includes(USER_SESSION_COOKIE_NAME)) {
    return
  }
  await refreshPageSession(event)
})
