import { createError, getSession, useRuntimeConfig } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
import type { SecureSessionData, UserSession } from '#auth-utils'
import { GITHUB_TOKEN_REFRESH_MARGIN_MS, GITHUB_TOKEN_REFRESH_RETRY_MS, GITHUB_TOKEN_REFRESH_TIMEOUT_MS } from '#shared/utils/account/token'
import { refreshGitHubTokens } from './github-oauth'
import type { GitHubOAuthApp, GitHubRefresh, GitHubTokens } from './github-oauth'

/** What a visitor is told when GitHub, and its refresh token, both refuse the sign-in. */
export const SIGN_IN_OVER = 'GitHub no longer accepts your sign-in. Sign in again.'

const COULD_NOT_REACH = 'GitHub could not be reached. Try again in a moment.'

interface RenewedEntry {
  tokens: GitHubTokens
  /** When the tokens arrived, so an entry a browser has long since stored stops being kept. */
  at: number
}

/** New tokens by the refresh token they replaced, so a request still carrying the old one gets them. */
const renewed = new Map<string, RenewedEntry>()
const RENEWED_LIMIT = 200
/** How long tokens that replaced a refresh token are kept for a request that still carries it. */
const RENEWED_TTL_MS = 5 * 60_000
/** Refreshes in flight, so requests holding the same refresh token trade it once. */
const inFlight = new Map<string, Promise<GitHubRefresh>>()
/** Refreshes GitHub would not answer, by refresh token, so a run of reads does not ask once each. */
const failed = new Map<string, number>()
const FAILED_LIMIT = 200
/** How long a refresh that failed is left alone before GitHub is asked again. */
const FAILED_TTL_MS = GITHUB_TOKEN_REFRESH_RETRY_MS

export interface GitHubSignIn {
  /** A token GitHub accepts: refreshed first when the session's own is about to stop working. */
  token: string
  /**
   * A new token once GitHub refuses `refusedToken`, or `null` when the sign-in is over and the
   * session has been cleared.
   */
  renew: (refusedToken: string) => Promise<string | null>
}

/** What a refresh of the session's token did. */
export type SessionRefresh
  /** GitHub granted new tokens, which the response carries. */
  = | { type: 'refreshed', expiresIn?: number }
  /** The token does not need refreshing, or cannot be refreshed, so nothing was asked of GitHub. */
    | { type: 'fresh', expiresIn?: number }
    /** GitHub could not be asked. The token may still work, and asking again soon would not help. */
    | { type: 'unavailable', expiresIn?: number }
    /** GitHub refused the refresh token, and the session has been cleared. */
    | { type: 'ended' }

/**
 * The seconds of life left in `expiresAt`, for the browser to turn into a deadline of its own
 * instead of comparing a moment on the server's clock with its own.
 */
function secondsLeft(expiresAt: number | undefined): number | undefined {
  return expiresAt === undefined ? undefined : Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000))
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

/** What the page may know about the tokens: how long the access token has left, and nothing else. */
export function publicGithubLife(expiresAt: number | undefined): { githubTokenExpiresIn?: number } {
  const expiresIn = secondsLeft(expiresAt)
  return expiresIn === undefined ? {} : { githubTokenExpiresIn: expiresIn }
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
  return tokens.expiresAt !== undefined && tokens.expiresAt - Date.now() <= GITHUB_TOKEN_REFRESH_MARGIN_MS
}

function canRefresh(tokens: GitHubTokens): tokens is GitHubTokens & { refreshToken: string } {
  return !!tokens.refreshToken && (tokens.refreshExpiresAt === undefined || tokens.refreshExpiresAt > Date.now())
}

function rememberedTokens(refreshToken: string): GitHubTokens | undefined {
  const entry = renewed.get(refreshToken)
  if (!entry) {
    return undefined
  }
  if (Date.now() - entry.at > RENEWED_TTL_MS) {
    renewed.delete(refreshToken)
    return undefined
  }
  return entry.tokens
}

function remember(refreshToken: string, tokens: GitHubTokens) {
  const now = Date.now()
  for (const [key, entry] of renewed) {
    if (now - entry.at > RENEWED_TTL_MS) {
      renewed.delete(key)
    }
  }
  if (renewed.size >= RENEWED_LIMIT) {
    renewed.delete(renewed.keys().next().value!)
  }
  renewed.set(refreshToken, { tokens, at: now })
}

/** Drops the tokens remembered for a session that is ending, so no token outlives the sign-in. */
export function forgetSessionTokens(session: UserSession): void {
  const refreshToken = session.secure?.githubRefreshToken
  if (!refreshToken) {
    return
  }
  for (const [key, entry] of renewed) {
    if (key === refreshToken || entry.tokens.refreshToken === refreshToken) {
      renewed.delete(key)
    }
  }
  failed.delete(refreshToken)
}

function recentlyFailed(refreshToken: string): boolean {
  const at = failed.get(refreshToken)
  if (at === undefined) {
    return false
  }
  if (Date.now() - at > FAILED_TTL_MS) {
    failed.delete(refreshToken)
    return false
  }
  return true
}

async function exchange(refreshToken: string, refusedAccessToken?: string): Promise<GitHubRefresh> {
  const remembered = rememberedTokens(refreshToken)
  if (remembered && remembered.accessToken !== refusedAccessToken && !isExpiring(remembered)) {
    return { type: 'tokens', tokens: remembered }
  }
  // GitHub accepts each refresh token once, so the one that replaced `refreshToken` is the one to trade.
  const using = remembered && canRefresh(remembered) && remembered.refreshToken !== refreshToken
    ? remembered.refreshToken
    : refreshToken
  if (recentlyFailed(using)) {
    return { type: 'unavailable' }
  }
  let pending = inFlight.get(using)
  if (!pending) {
    const app = useRuntimeConfig().oauth?.github as GitHubOAuthApp | undefined
    pending = (app ? refreshGitHubTokens(app, using, { timeoutMs: GITHUB_TOKEN_REFRESH_TIMEOUT_MS }) : Promise.resolve<GitHubRefresh>({ type: 'unavailable' }))
      .finally(() => inFlight.delete(using))
    inFlight.set(using, pending)
  }
  const result = await pending
  if (result.type === 'tokens') {
    failed.delete(using)
    remember(refreshToken, result.tokens)
    if (using !== refreshToken) {
      remember(using, result.tokens)
    }
  }
  else if (result.type === 'unavailable') {
    if (failed.size >= FAILED_LIMIT) {
      failed.delete(failed.keys().next().value!)
    }
    failed.set(using, Date.now())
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
  const { id: _id, secure: _secure, githubTokenExpiresIn: _life, ...data } = session
  await replaceUserSession(event, { ...data, ...publicGithubLife(tokens.expiresAt), secure: secureGithubTokens(tokens) }, sessionConfig(session))
}

/**
 * Refreshes a token about to expire on `event`, so the response that event produces carries the new
 * cookie. A sub-request made while a page renders cannot: Nuxt drops its `Set-Cookie`, and GitHub
 * accepts the traded refresh token and the old access token no longer.
 *
 * A sign-in GitHub refuses ends here, and the session is cleared. One GitHub could not be asked for
 * is left as it is, since the token may still work.
 */
export async function refreshSessionToken(event: RequestEvent, session: UserSession): Promise<SessionRefresh> {
  const stored = storedTokens(session)
  if (!stored || !isExpiring(stored) || !canRefresh(stored)) {
    return { type: 'fresh', expiresIn: secondsLeft(stored?.expiresAt) }
  }
  const result = await exchange(stored.refreshToken)
  if (result.type === 'tokens') {
    await store(event, session, result.tokens)
    return { type: 'refreshed', expiresIn: secondsLeft(result.tokens.expiresAt) }
  }
  if (result.type === 'refused') {
    await clearUserSession(event)
    return { type: 'ended' }
  }
  return { type: 'unavailable', expiresIn: secondsLeft(stored.expiresAt) }
}

/** Refreshes the session on a page request, whose response carries the new cookie. */
export async function refreshPageSession(event: RequestEvent): Promise<void> {
  await refreshSessionToken(event, await readSession(event))
}

/**
 * The session as it stands, read without sealing one onto the response: a cookie that does not
 * unseal would otherwise leave the visitor with an empty session cookie of their own.
 */
async function readSession(event: RequestEvent): Promise<UserSession> {
  // The runtime config holds the session options nuxt-auth-utils resolved, which h3 types narrowly.
  const session = await getSession(event, useRuntimeConfig().session as Parameters<typeof getSession>[1])
  return { ...session.data, id: session.id } as UserSession
}

/**
 * The token the signed-in visitor's GitHub calls carry, with a way to get a new one when GitHub
 * refuses it. A token about to expire is refreshed before anything is asked of GitHub.
 *
 * @throws a `401` once the sign-in is over, having cleared the session, or a `502` when GitHub
 * could not be asked and the token has stopped working.
 */
export async function githubSignIn(event: RequestEvent, session: UserSession): Promise<GitHubSignIn> {
  const stored = storedTokens(session)
  if (!stored) {
    throw createError({ status: 401, message: 'Sign in with GitHub first.' })
  }
  let tokens = stored

  async function trade(refusedAccessToken?: string): Promise<GitHubRefresh> {
    const result = await exchange(tokens.refreshToken!, refusedAccessToken)
    if (result.type === 'tokens') {
      tokens = result.tokens
      await store(event, session, tokens)
    }
    return result
  }

  async function endSignIn(): Promise<never> {
    await clearUserSession(event)
    throw createError({ status: 401, message: SIGN_IN_OVER })
  }

  if (isExpiring(tokens)) {
    const { expiresAt } = tokens
    if (!canRefresh(tokens)) {
      await endSignIn()
    }
    const result = await trade()
    if (result.type === 'refused') {
      await endSignIn()
    }
    // A token GitHub could not be asked about may still work, but only until it expires.
    if (result.type === 'unavailable' && expiresAt !== undefined && expiresAt <= Date.now()) {
      throw createError({ status: 502, message: COULD_NOT_REACH })
    }
  }

  let renewal: Promise<string | null> | undefined
  return {
    token: tokens.accessToken,
    async renew(refusedToken: string) {
      renewal ??= (async () => {
        if (!canRefresh(tokens)) {
          return null
        }
        const result = await trade(refusedToken)
        if (result.type === 'unavailable') {
          throw createError({ status: 502, message: COULD_NOT_REACH })
        }
        return result.type === 'tokens' ? tokens.accessToken : null
      })()
      const token = await renewal
      if (token === null || token === refusedToken) {
        await clearUserSession(event)
        return null
      }
      return token
    },
  }
}
