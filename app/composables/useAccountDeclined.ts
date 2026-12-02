import type { DeclinedGift } from '#shared/utils/account/types'

/** The signed-in user's ornaments that their recipients removed. */
export function useAccountDeclined() {
  const { loggedIn } = useUserSession()
  const request = useFetch<DeclinedGift[]>('/api/account/declined', {
    key: 'account-declined',
    immediate: loggedIn.value,
    watch: [loggedIn],
    default: () => [],
  })
  return { declined: request.data, status: request.status, error: request.error, refresh: request.refresh, ready: request.then(() => undefined) }
}
