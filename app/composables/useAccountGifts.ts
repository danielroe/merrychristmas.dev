import type { AccountGift } from '#shared/utils/account/types'

/**
 * The gifts the signed-in user has placed, and changing or removing them. `publicIds` lists the
 * ones on the tree now, in either mode, sorted by ID; it stays in the browser.
 */
export function useAccountGifts() {
  const { loggedIn } = useUserSession()
  const request = useFetch<AccountGift[]>('/api/account/gifts', {
    key: 'account-gifts',
    immediate: loggedIn.value,
    watch: [loggedIn],
    default: () => [],
  })
  const { data, status, error, refresh } = request
  const publicIds = computed(() => loggedIn.value ? data.value.filter(gift => !gift.pending).map(gift => gift.id).sort() : [])

  async function setAnonymous(id: string, anonymous: boolean) {
    await $fetch(`/api/account/gifts/${id}`, { method: 'PATCH', body: { anonymous } })
    await refresh()
  }

  async function remove(id: string) {
    await $fetch(`/api/account/gifts/${id}`, { method: 'DELETE' })
    await refresh()
  }

  return { gifts: data, publicIds, status, error, refresh, setAnonymous, remove, ready: request.then(() => undefined) }
}
