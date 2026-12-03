const TOKEN_URL = 'https://github.com/login/oauth/access_token'

/** Requests made within this of a token's expiry refresh it first, so a slow call does not outlive it. */
export const REFRESH_MARGIN_MS = 60_000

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
 * Trades a refresh token for new tokens, which replace the ones the visitor signed in with. GitHub
 * answers a refusal as `200` with an `error`, and accepts each refresh token only once.
 */
export async function refreshGitHubTokens(
  app: GitHubOAuthApp,
  refreshToken: string,
  options: { fetch?: typeof globalThis.fetch, now?: () => number } = {},
): Promise<GitHubRefresh> {
  if (!app.clientId || !app.clientSecret) {
    return { type: 'unavailable' }
  }
  let response: Response
  try {
    response = await (options.fetch ?? globalThis.fetch)(TOKEN_URL, {
      method: 'POST',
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
  if (!response.ok) {
    return response.status >= 400 && response.status < 500 ? { type: 'refused' } : { type: 'unavailable' }
  }
  const body = await response.json().catch(() => null) as GitHubTokenResponse | null
  if (!body) {
    return { type: 'unavailable' }
  }
  if (body.error) {
    return { type: 'refused' }
  }
  const tokens = readGitHubTokens(body, options.now?.())
  return tokens ? { type: 'tokens', tokens } : { type: 'unavailable' }
}
