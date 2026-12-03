import { GITHUB_TOKEN_REFRESH_MARGIN_MS, GITHUB_TOKEN_REFRESH_RETRY_MS, GITHUB_TOKEN_REFRESH_TIMEOUT_MS } from '#shared/utils/account/token'

const REFRESHING = Symbol('github-token-refreshing')
const FAILED_AT = Symbol('github-token-refresh-failed-at')
const DEADLINE = Symbol('github-token-deadline')

interface RefreshState {
  [REFRESHING]?: Promise<void>
  [FAILED_AT]?: number
  /** When this browser expects the token to stop working, counted from the seconds the server gave. */
  [DEADLINE]?: number
}

/**
 * The one refresh of an expiring GitHub token that every account read on the page waits for.
 *
 * The server reports the seconds the token has left, never a moment on its own clock, so a browser
 * whose clock is wrong still refreshes at the right time: the deadline is counted here, from when
 * the seconds arrived.
 *
 * @returns a function that waits for that refresh when the token is close to its end, and returns
 * at once otherwise. It runs in the browser only: the request that renders a page refreshes the
 * token before the page's own reads start.
 */
export function useGitHubTokenRefresh() {
  const app = useNuxtApp() as ReturnType<typeof useNuxtApp> & RefreshState
  const { loggedIn, session, fetch: fetchSession } = useUserSession()

  function deadline(): number | undefined {
    const expiresIn = session.value?.githubTokenExpiresIn
    if (typeof expiresIn !== 'number') {
      app[DEADLINE] = undefined
      return undefined
    }
    return app[DEADLINE] ??= Date.now() + expiresIn * 1000
  }

  /** Takes the life the server just reported. One that is still inside the margin gained nothing. */
  function accept(expiresIn: number | undefined) {
    app[DEADLINE] = typeof expiresIn === 'number' ? Date.now() + expiresIn * 1000 : undefined
    app[FAILED_AT] = typeof expiresIn === 'number' && expiresIn * 1000 <= GITHUB_TOKEN_REFRESH_MARGIN_MS ? Date.now() : undefined
  }

  async function refresh() {
    try {
      const { expiresIn } = await $fetch<{ expiresIn?: number }>('/api/_auth/github-refresh', {
        method: 'POST',
        retry: 0,
        timeout: GITHUB_TOKEN_REFRESH_TIMEOUT_MS,
      })
      if (session.value) {
        session.value.githubTokenExpiresIn = expiresIn
      }
      accept(expiresIn)
    }
    catch (error) {
      app[FAILED_AT] = Date.now()
      if ((error as { status?: number }).status === 401) {
        await fetchSession()
      }
    }
  }

  return async function refreshIfExpiring(): Promise<void> {
    if (import.meta.server || !loggedIn.value) {
      return
    }
    const until = deadline()
    if (until === undefined || until - Date.now() > GITHUB_TOKEN_REFRESH_MARGIN_MS) {
      return
    }
    if (app[FAILED_AT] !== undefined && Date.now() - app[FAILED_AT] < GITHUB_TOKEN_REFRESH_RETRY_MS) {
      return
    }
    app[REFRESHING] ??= refresh().finally(() => {
      app[REFRESHING] = undefined
    })
    await app[REFRESHING]
  }
}
