import { defineHandler, sendRedirect } from 'nuxt/server'

/** Signs out from a plain form post, so it works without JavaScript. */
export default defineHandler(async (event) => {
  await clearUserSession(event)
  return sendRedirect(event, '/', 303)
})
