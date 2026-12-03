import { defineHandler, sendRedirect } from 'nuxt/server'
import { forgetSessionTokens } from '../../utils/github-session'

/** Signs out from a plain form post, so it works without JavaScript. */
export default defineHandler(async (event) => {
  forgetSessionTokens(await getUserSession(event))
  await clearUserSession(event)
  return sendRedirect(event, '/', 303)
})
