interface AccountSessionHooks {
  /** Runs after the refresh, before the request goes out. */
  onRequest?: () => void | Promise<void>
  onResponse?: (context: { response: { status: number, headers: Headers, _data?: unknown } }) => void
}

/**
 * The hooks of a request that needs the visitor's GitHub sign-in: a token about to expire is
 * refreshed once before the request goes out, `hooks`' own request hook runs after that, and a
 * `401` means the server has ended the session, so the page reads it again rather than keeping the
 * visitor signed in.
 *
 * `hooks` are taken here rather than spread alongside, because two spread `onRequest` hooks leave
 * only the last.
 */
export function useAccountSession(hooks: AccountSessionHooks = {}) {
  const { fetch } = useUserSession()
  const refreshIfExpiring = useGitHubTokenRefresh()
  return {
    async onRequest() {
      await refreshIfExpiring()
      await hooks.onRequest?.()
    },
    onResponse: hooks.onResponse,
    async onResponseError({ response }: { response: { status: number } }) {
      if (response.status === 401) {
        await fetch()
      }
    },
  }
}
