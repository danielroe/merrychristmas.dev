import type { DeclinedGift } from '#shared/utils/account/types'

export interface AccountDeclinedOptions {
  /** Whether the server reads them while rendering. Pages that only mark rows with them read them in the browser. */
  server?: boolean
}

/** The signed-in user's ornaments that their recipients removed. */
export function useAccountDeclined(options: AccountDeclinedOptions = {}) {
  const { loggedIn } = useUserSession()
  const request = useFetch<DeclinedGift[]>('/api/account/declined', {
    key: 'account-declined',
    server: options.server ?? true,
    immediate: loggedIn.value,
    watch: [loggedIn],
    default: () => [],
  })
  return { declined: request.data, status: request.status, error: request.error, refresh: request.refresh, ready: request.then(() => undefined) }
}
