import type { SponsorshipTotals } from '#shared/utils/account/types'

/** The sponsorship totals, fetched only for an account that was on the allowlist when it signed in. */
export function useAccountTotals() {
  const { user } = useUserSession()
  const allowed = computed(() => user.value?.readsTotals === true)
  const request = useFetch<SponsorshipTotals | null>('/api/account/totals', {
    key: 'account-totals',
    immediate: allowed.value,
    watch: [allowed],
    default: () => null,
    ...useAccountSession(),
  })
  return { totals: request.data, error: request.error, ready: request.then(() => undefined) }
}
