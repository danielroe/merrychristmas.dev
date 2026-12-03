import { createError, defineHandler } from 'nuxt/server'
import { GITHUB_TOKEN_REFRESH_RETRY_MS } from '#shared/utils/account/token'
import { refreshSessionToken, SIGN_IN_OVER } from '../../utils/github-session'
import { noStore } from '../../utils/request'

/**
 * Refreshes a token about to expire, before the browser's account reads go out, so they all carry
 * the new cookie. Answers with how many seconds the token now has, and nothing more of it.
 *
 * A refresh GitHub could not answer is a `503`, so the browser leaves it alone for a while instead
 * of asking again before every single read.
 */
export default defineHandler(async (event) => {
  noStore(event)
  const result = await refreshSessionToken(event, await requireUserSession(event))
  if (result.type === 'ended') {
    throw createError({ status: 401, message: SIGN_IN_OVER })
  }
  if (result.type === 'unavailable') {
    throw createError({
      status: 503,
      message: 'GitHub could not be reached. Try again in a moment.',
      headers: { 'retry-after': String(Math.ceil(GITHUB_TOKEN_REFRESH_RETRY_MS / 1000)) },
    })
  }
  return { expiresIn: result.expiresIn }
})
