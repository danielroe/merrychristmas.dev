import { GITHUB_TOKEN_REFRESH_TIMEOUT_MS } from '#shared/utils/account/token'

const TOKEN_URL = 'https://github.com/login/oauth/access_token'
/** The error GitHub names when it will not trade the refresh token it was given. */
const BAD_REFRESH_TOKEN = 'bad_refresh_token'
/** The scopes the site asks for, and the only ones a refresh may grant. */
const ASKED_SCOPES = new Set(['read:user', 'offline_access'])

/** The client id and secret of the site's own OAuth app, which GitHub asks for when a refresh token is traded. */
export interface GitHubOAuthApp {
  clientId: string
  clientSecret: string
}

/** The tokens GitHub answers an authorization-code exchange or a refresh-token grant with. */
export interface GitHubTokenResponse {
  access_token?: string
  expires_in?: number
  refresh_token?: string
  refresh_token_expires_in?: number
  scope?: string
  error?: string
}

/** Tokens GitHub issued, with the moments they stop working. */
export interface GitHubTokens {
  accessToken: string
  /** Absent for a token that does not expire. */
  expiresAt?: number
  /** Absent for an app that does not issue expiring tokens. */
  refreshToken?: string
  /** Absent when GitHub does not say how long the refresh token lasts. */
  refreshExpiresAt?: number
}

export type GitHubRefresh
  = | { type: 'tokens', tokens: GitHubTokens }
    /** GitHub no longer accepts the refresh token, so the visitor has to sign in again. */
    | { type: 'refused' }
    /** GitHub could not be asked, or did not answer, so the sign-in may still be good. */
    | { type: 'unavailable' }

/** When a lifetime GitHub gives in seconds ends, or nothing when it gives none. */
function expiresAt(seconds: number | undefined, now: number): number | undefined {
  return typeof seconds === 'number' && seconds > 0 ? now + seconds * 1000 : undefined
}

/** The tokens of a GitHub grant, with the moments they stop working. */
export function readGitHubTokens(response: GitHubTokenResponse, now = Date.now()): GitHubTokens | null {
  if (!response.access_token) {
    return null
  }
  return {
    accessToken: response.access_token,
    expiresAt: expiresAt(response.expires_in, now),
    ...response.refresh_token
      ? { refreshToken: response.refresh_token, refreshExpiresAt: expiresAt(response.refresh_token_expires_in, now) }
      : {},
  }
}

/**
 * Trades a refresh token for new tokens, which replace the ones the visitor signed in with. Only a
 * refresh token GitHub will not trade ends the sign-in, which it names in the body whatever the
 * status. It accepts each refresh token once.
 */
export async function refreshGitHubTokens(
  app: GitHubOAuthApp,
  refreshToken: string,
  options: { fetch?: typeof globalThis.fetch, now?: () => number, timeoutMs?: number } = {},
): Promise<GitHubRefresh> {
  if (!app.clientId || !app.clientSecret) {
    return { type: 'unavailable' }
  }
  let response: Response
  try {
    response = await (options.fetch ?? globalThis.fetch)(TOKEN_URL, {
      method: 'POST',
      // A token endpoint that never answers must not hold a page open, so it counts as unreachable.
      signal: AbortSignal.timeout(options.timeoutMs ?? GITHUB_TOKEN_REFRESH_TIMEOUT_MS),
      headers: { 'accept': 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: app.clientId,
        client_secret: app.clientSecret,
      }).toString(),
    })
  }
  catch {
    return { type: 'unavailable' }
  }
  // GitHub names the reason in the body whatever the status is. Only a refresh token it will not
  // trade ends the sign-in, so a rate limit or a bad client secret leaves the session in place.
  const body = await response.json().catch(() => null) as GitHubTokenResponse | null
  if (body?.error) {
    if (body.error === BAD_REFRESH_TOKEN) {
      return { type: 'refused' }
    }
    console.warn(`[github] A token refresh was answered with ${body.error}.`)
    return { type: 'unavailable' }
  }
  if (!response.ok || !body) {
    return { type: 'unavailable' }
  }
  // GitHub grants a refresh the scopes of the token it replaces, so a wider one means the app's own
  // configuration changed. The old tokens are already spent by this trade, so the grant is kept.
  if (body.scope && body.scope.split(',').some(scope => !ASKED_SCOPES.has(scope.trim()))) {
    console.warn('[github] A token refresh was granted a scope the site does not ask for.')
  }
  const tokens = readGitHubTokens(body, options.now?.())
  return tokens ? { type: 'tokens', tokens } : { type: 'unavailable' }
}
