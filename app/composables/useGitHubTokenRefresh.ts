import { GITHUB_TOKEN_REFRESH_MARGIN_MS } from '#shared/utils/account/token'

const REFRESHING = Symbol('github-token-refreshing')
const FAILED_AT = Symbol('github-token-refresh-failed-at')

/** How long a refresh that could not be made is left alone, so the reads that follow do not each retry it. */
const RETRY_AFTER_MS = 60_000

interface RefreshState {
  [REFRESHING]?: Promise<void>
  [FAILED_AT]?: number
}

/**
 * The one refresh of an expiring GitHub token that every account read on the page waits for.
 *
 * @returns a function that waits for that refresh when the session says the token is close to its
 * end, and returns at once otherwise. It runs in the browser only: the request that renders a page
 * refreshes the token before the page's own reads start.
 */
export function useGitHubTokenRefresh() {
  const app = useNuxtApp() as ReturnType<typeof useNuxtApp> & RefreshState
  const { loggedIn, session, fetch: fetchSession } = useUserSession()

  async function refresh() {
    try {
      const { githubTokenExpiresAt } = await $fetch<{ githubTokenExpiresAt?: number }>('/api/_auth/github-refresh', { method: 'POST', retry: 0 })
      if (session.value) {
        session.value.githubTokenExpiresAt = githubTokenExpiresAt
        app[FAILED_AT] = undefined
      }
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
    const expiresAt = session.value?.githubTokenExpiresAt
    if (typeof expiresAt !== 'number' || expiresAt - Date.now() > GITHUB_TOKEN_REFRESH_MARGIN_MS) {
      return
    }
    if (app[FAILED_AT] !== undefined && Date.now() - app[FAILED_AT] < RETRY_AFTER_MS) {
      return
    }
    app[REFRESHING] ??= refresh().finally(() => {
      app[REFRESHING] = undefined
    })
    await app[REFRESHING]
  }
}
