import type { AccountSponsorship } from '#shared/utils/account/types'

/** The signed-in user's active sponsorships. Placing them is `usePresentPlacement`. */
export function useAccountSponsorships() {
  const { loggedIn } = useUserSession()
  const { data, status, error, refresh } = useFetch<AccountSponsorship[]>('/api/account/sponsorships', {
    key: 'account-sponsorships',
    server: false,
    immediate: loggedIn.value,
    watch: [loggedIn],
    default: () => [],
    getCachedData: (key, nuxtApp, context) => context.cause === 'initial' ? nuxtApp.payload.data[key] : undefined,
  })

  return { sponsorships: data, status, error, refresh }
}
