import { createError, defineHandler, getRequestURL } from 'nuxt/server'
import { isSafeMethod, isSameOriginRequest } from '../utils/origin'

/** Every request that can change state must come from this site and carry a session. */
export default defineHandler(async (event) => {
  if (isSafeMethod(event.req.method)) {
    return
  }
  if (!isSameOriginRequest(event.req.headers, getRequestURL(event, { xForwardedProto: true }).origin)) {
    throw createError({ status: 403, message: 'Cross-origin requests are not accepted.' })
  }
  const session = await getUserSession(event)
  if (!session.user) {
    throw createError({ status: 401, message: 'Sign in with GitHub first.' })
  }
})
