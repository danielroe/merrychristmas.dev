import { defineHandler, deleteCookie, getCookie, getQuery, sendRedirect, setCookie } from 'nuxt/server'
import { signInReturn } from '#shared/utils/account/sign-in'
import { isAdmin } from '../../utils/custom-messages'
import { useDatabase } from '../../utils/database'
import { confirmSenderLogin, refreshSenderGifts } from '../../utils/sender-logins'
import { canReadTotals } from '../../utils/totals'

const FAILURE_PAGE = '/me?signin=failed'
const RETURN_COOKIE = 'merrychristmas-sign-in-return'
const RETURN_COOKIE_PATH = '/auth/github'

const github = defineOAuthGitHubEventHandler({
  config: { scope: ['read:user'], emailRequired: false },
  async onSuccess(event, { user, tokens }) {
    await replaceUserSession(event, {
      user: { id: user.id, login: user.login, avatarUrl: user.avatar_url, ...(canReadTotals(user.id) ? { readsTotals: true as const } : {}), ...(isAdmin(user.id) ? { moderates: true as const } : {}) },
      secure: { githubToken: tokens.access_token },
    })
    // A GitHub sign-in is a person, never an organisation.
    const account = { id: user.id, login: user.login, type: 'User' as const, avatarUrl: user.avatar_url }
    const db = await useDatabase()
    await confirmSenderLogin(db, account)
    await refreshSenderGifts(db, account)
    return sendRedirect(event, signInReturn(event.context.signInReturn))
  },
  onError(event) {
    return sendRedirect(event, FAILURE_PAGE)
  },
})

/**
 * The page a sign-in returns to is chosen when it starts and kept in a cookie of its own, since
 * GitHub's callback carries only the code and the state.
 * GitHub's responses to a failed sign-in can echo the code or the token, so they are dropped here, unlogged.
 */
export default defineHandler(async (event) => {
  const query = getQuery(event)
  if (!query.code && !query.error) {
    setCookie(event, RETURN_COOKIE, signInReturn(query.return), {
      httpOnly: true,
      secure: !import.meta.dev,
      sameSite: 'lax',
      maxAge: 10 * 60,
      path: RETURN_COOKIE_PATH,
    })
  }
  else {
    event.context.signInReturn = getCookie(event, RETURN_COOKIE)
    deleteCookie(event, RETURN_COOKIE, { path: RETURN_COOKIE_PATH })
  }
  try {
    return await github(event)
  }
  catch {
    return sendRedirect(event, FAILURE_PAGE)
  }
})
