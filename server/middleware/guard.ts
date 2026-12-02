import { createError, defineHandler, getRequestURL } from 'nuxt/server'
import { isSafeMethod, isSameOriginRequest } from '../utils/origin'

/** Signing out needs no session, so an expired one can still be cleared. */
const SESSIONLESS_PATHS = new Set(['/auth/sign-out'])

/** Every request that can change state must come from this site and carry a session. */
export default defineHandler(async (event) => {
  if (isSafeMethod(event.req.method)) {
    return
  }
  const url = getRequestURL(event, { xForwardedProto: true })
  if (!isSameOriginRequest(event.req.headers, url.origin)) {
    throw createError({ status: 403, message: 'Cross-origin requests are not accepted.' })
  }
  if (SESSIONLESS_PATHS.has(url.pathname)) {
    return
  }
  const session = await getUserSession(event)
  if (!session.user) {
    throw createError({ status: 401, message: 'Sign in with GitHub first.' })
  }
})
