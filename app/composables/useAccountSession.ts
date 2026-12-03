/**
 * The `useFetch` hook of a request that needs the visitor's GitHub sign-in: a `401` means the
 * server has ended the session, so the page reads it again rather than keeping the visitor signed in.
 */
export function useAccountSession() {
  const { fetch } = useUserSession()
  return {
    async onResponseError({ response }: { response: { status: number } }) {
      if (response.status === 401) {
        await fetch()
      }
    },
  }
}
