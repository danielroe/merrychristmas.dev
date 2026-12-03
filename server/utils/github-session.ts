import { createError, useRuntimeConfig } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
import type { SecureSessionData, UserSession } from '#auth-utils'
import { refreshGitHubTokens, REFRESH_MARGIN_MS } from './github-oauth'
import type { GitHubOAuthApp, GitHubRefresh, GitHubTokens } from './github-oauth'

/** What a visitor is told when GitHub, and its refresh token, both refuse the sign-in. */
export const SIGN_IN_OVER = 'GitHub no longer accepts your sign-in. Sign in again.'

/** New tokens by the refresh token they replaced, so a request still carrying the old one gets them. */
const renewed = new Map<string, GitHubTokens>()
const RENEWED_LIMIT = 200
/** Refreshes in flight, so requests holding the same refresh token trade it once. */
const inFlight = new Map<string, Promise<GitHubRefresh>>()

export interface GitHubSignIn {
  /** A token GitHub accepts: refreshed first when the session's own is about to stop working. */
  token: string
  /**
   * A new token once GitHub refuses `refusedToken`, or `null` when the sign-in is over and the
   * session has been cleared.
   */
  renew: (refusedToken: string) => Promise<string | null>
}

/** The session's private data for the tokens GitHub granted. */
export function secureGithubTokens(tokens: GitHubTokens): SecureSessionData {
  return {
    githubToken: tokens.accessToken,
    ...tokens.expiresAt === undefined ? {} : { githubTokenExpiresAt: tokens.expiresAt },
    ...tokens.refreshToken === undefined ? {} : { githubRefreshToken: tokens.refreshToken },
    ...tokens.refreshExpiresAt === undefined ? {} : { githubRefreshExpiresAt: tokens.refreshExpiresAt },
  }
}

function storedTokens(session: UserSession): GitHubTokens | null {
  const secure = session.secure
  if (!secure?.githubToken) {
    return null
  }
  return {
    accessToken: secure.githubToken,
    expiresAt: secure.githubTokenExpiresAt,
    refreshToken: secure.githubRefreshToken,
    refreshExpiresAt: secure.githubRefreshExpiresAt,
  }
}

function isExpiring(tokens: GitHubTokens): boolean {
  return tokens.expiresAt !== undefined && tokens.expiresAt - Date.now() <= REFRESH_MARGIN_MS
}

function canRefresh(tokens: GitHubTokens): tokens is GitHubTokens & { refreshToken: string } {
  return !!tokens.refreshToken && (tokens.refreshExpiresAt === undefined || tokens.refreshExpiresAt > Date.now())
}

function remember(refreshToken: string, tokens: GitHubTokens) {
  if (renewed.size >= RENEWED_LIMIT) {
    renewed.delete(renewed.keys().next().value!)
  }
  renewed.set(refreshToken, tokens)
}

async function exchange(refreshToken: string, refusedAccessToken?: string): Promise<GitHubRefresh> {
  const remembered = renewed.get(refreshToken)
  if (remembered && remembered.accessToken !== refusedAccessToken && !isExpiring(remembered)) {
    return { type: 'tokens', tokens: remembered }
  }
  // GitHub accepts each refresh token once, so the one that replaced `refreshToken` is the one to trade.
  const using = remembered && canRefresh(remembered) && remembered.refreshToken !== refreshToken
    ? remembered.refreshToken
    : refreshToken
  let pending = inFlight.get(using)
  if (!pending) {
    const app = useRuntimeConfig().oauth?.github as GitHubOAuthApp | undefined
    pending = (app ? refreshGitHubTokens(app, using) : Promise.resolve<GitHubRefresh>({ type: 'unavailable' }))
      .finally(() => inFlight.delete(using))
    inFlight.set(using, pending)
  }
  const result = await pending
  if (result.type === 'tokens') {
    remember(refreshToken, result.tokens)
    if (using !== refreshToken) {
      remember(using, result.tokens)
    }
  }
  return result
}

/** The session keeps to its 30 days from sign-in, so storing new tokens does not move its end. */
function sessionConfig(session: UserSession): { maxAge?: number } {
  const { maxAge } = useRuntimeConfig().session
  if (!maxAge || typeof session.signedInAt !== 'number') {
    return {}
  }
  return { maxAge: Math.max(maxAge - Math.floor((Date.now() - session.signedInAt) / 1000), 1) }
}

async function store(event: RequestEvent, session: UserSession, tokens: GitHubTokens) {
  const { id: _id, secure: _secure, ...data } = session
  await replaceUserSession(event, { ...data, secure: secureGithubTokens(tokens) }, sessionConfig(session))
}

/**
 * The token the signed-in visitor's GitHub calls carry, with a way to get a new one when GitHub
 * refuses it. A token about to expire is refreshed before anything is asked of GitHub.
 *
 * @throws a `401` once the sign-in is over, having cleared the session, or a `502` when GitHub
 * could not be asked.
 */
export async function githubSignIn(event: RequestEvent, session: UserSession): Promise<GitHubSignIn> {
  const stored = storedTokens(session)
  if (!stored) {
    throw createError({ status: 401, message: 'Sign in with GitHub first.' })
  }
  let tokens = stored

  async function renewTokens(refusedAccessToken?: string): Promise<string | null> {
    if (!canRefresh(tokens)) {
      return null
    }
    const result = await exchange(tokens.refreshToken, refusedAccessToken)
    if (result.type === 'unavailable') {
      throw createError({ status: 502, message: 'GitHub could not be reached. Try again in a moment.' })
    }
    if (result.type === 'refused') {
      return null
    }
    tokens = result.tokens
    await store(event, session, tokens)
    return tokens.accessToken
  }

  if (isExpiring(tokens) && !await renewTokens()) {
    await clearUserSession(event)
    throw createError({ status: 401, message: SIGN_IN_OVER })
  }

  let renewal: Promise<string | null> | undefined
  return {
    token: tokens.accessToken,
    async renew(refusedToken: string) {
      renewal ??= renewTokens(refusedToken)
      const token = await renewal
      if (token === null || token === refusedToken) {
        await clearUserSession(event)
        return null
      }
      return token
    },
  }
}
