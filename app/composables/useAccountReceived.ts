import type { ReceivedGifts } from '#shared/utils/account/types'

/** The public gifts addressed to the signed-in account. */
export function useAccountReceived() {
  const { loggedIn } = useUserSession()
  const request = useFetch<ReceivedGifts>('/api/account/received', {
    key: 'account-received',
    immediate: loggedIn.value,
    watch: [loggedIn],
    default: () => ({ summary: { presents: 0, ornaments: 0 }, gifts: [], optedOut: false }),
  })
  const { data, status, error, refresh } = request

  async function remove(id: string) {
    await $fetch(`/api/account/received/${id}`, { method: 'DELETE' })
    await refresh()
  }

  async function setOptedOut(optedOut: boolean) {
    await $fetch('/api/account/opt-out', { method: 'PUT', body: { optedOut } })
    await refresh()
  }

  return { received: data, status, error, refresh, remove, setOptedOut, ready: request.then(() => undefined) }
}
