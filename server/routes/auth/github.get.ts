import { defineHandler, sendRedirect } from 'nuxt/server'
import { canReadTotals } from '../../utils/totals'

const FAILURE_PAGE = '/me?signin=failed'

const github = defineOAuthGitHubEventHandler({
  config: { scope: ['read:user'], emailRequired: false },
  async onSuccess(event, { user, tokens }) {
    await replaceUserSession(event, {
      user: { id: user.id, login: user.login, avatarUrl: user.avatar_url, ...(canReadTotals(user.id) ? { readsTotals: true as const } : {}) },
      secure: { githubToken: tokens.access_token },
    })
    return sendRedirect(event, '/me')
  },
  onError(event) {
    return sendRedirect(event, FAILURE_PAGE)
  },
})

/** GitHub's responses to a failed sign-in can echo the code or the token, so they are dropped here, unlogged. */
export default defineHandler(async (event) => {
  try {
    return await github(event)
  }
  catch {
    return sendRedirect(event, FAILURE_PAGE)
  }
})
