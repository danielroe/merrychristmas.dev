import type { AccountSponsorship } from '#shared/utils/account/types'
import { trackSponsorshipsRead } from '~/utils/sponsorships-read'
import { useSponsorshipsRead } from '~/composables/useSponsorshipsRead'

/** The signed-in user's active sponsorships. Placing them is `usePresentPlacement`. */
export function useAccountSponsorships() {
  const { loggedIn } = useUserSession()
  const read = useSponsorshipsRead()
  const { data, status, error, refresh } = useFetch<AccountSponsorship[]>('/api/account/sponsorships', {
    key: 'account-sponsorships',
    server: false,
    immediate: loggedIn.value,
    watch: [loggedIn],
    // Nothing reads after a 401 until a new sign-in, which is a full page load and a new app.
    enabled: () => loggedIn.value && read.notBefore !== Infinity,
    default: () => [],
    getCachedData: (key, nuxtApp, context) => context.cause === 'initial' ? nuxtApp.payload.data[key] : undefined,
    ...trackSponsorshipsRead(read),
    ...useAccountSession(),
  })

  return { sponsorships: data, status, error, refresh, read }
}
