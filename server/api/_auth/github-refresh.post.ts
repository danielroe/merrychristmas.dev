import { defineHandler } from 'nuxt/server'
import { githubSignIn, publicGithubExpiry } from '../../utils/github-session'
import { noStore } from '../../utils/request'

/**
 * Refreshes a token about to expire, before the browser's account reads go out, so they all carry
 * the new cookie. Answers with when the token now stops working, and nothing more of it.
 */
export default defineHandler(async (event) => {
  noStore(event)
  const signIn = await githubSignIn(event, await requireUserSession(event))
  return publicGithubExpiry(signIn.expiresAt)
})
