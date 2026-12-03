import type { DeclinedGift } from '#shared/utils/account/types'

const DECLINED_KEY = 'account-declined'

export interface AccountDeclinedOptions {
  /** Whether the server reads them while rendering. Pages that only mark rows with them read them in the browser. */
  server?: boolean
  /** Whether a page visit uses the ones another page already read, rather than reading them again. */
  reuse?: boolean
}

/** The signed-in user's ornaments that their recipients removed. */
export function useAccountDeclined(options: AccountDeclinedOptions = {}) {
  const { loggedIn } = useUserSession()
  const read = Object.hasOwn(useNuxtApp().payload.data, DECLINED_KEY)
  const request = useFetch<DeclinedGift[]>('/api/account/declined', {
    key: DECLINED_KEY,
    server: options.server ?? true,
    immediate: loggedIn.value && !(options.reuse && read),
    watch: [loggedIn],
    default: () => [],
    ...useAccountSession(),
  })
  return { declined: request.data, status: request.status, error: request.error, refresh: request.refresh, ready: request.then(() => undefined) }
}
