const ACCOUNT_FETCH = Symbol('account-fetch')

/**
 * `$fetch` for the routes that need the visitor's GitHub sign-in. Every call waits for the one
 * refresh an expiring token needs before it goes out, so a read cannot carry a cookie GitHub has
 * just stopped accepting.
 *
 * One instance for the whole app, so a call site cannot forget the wait. Hooks a caller passes
 * still run, after this one.
 */
export function useAccountFetch() {
  const app = useNuxtApp() as ReturnType<typeof useNuxtApp> & { [ACCOUNT_FETCH]?: typeof $fetch }
  const refreshIfExpiring = useGitHubTokenRefresh()
  return app[ACCOUNT_FETCH] ??= $fetch.create({
    onRequest: () => refreshIfExpiring(),
  })
}
