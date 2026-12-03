import type { ReceivedGift, ReceivedGifts } from '#shared/utils/account/types'

/** The public gifts addressed to the signed-in account. */
export function useAccountReceived() {
  const { loggedIn, user } = useUserSession()
  const $accountFetch = useAccountFetch()
  const request = useFetch<ReceivedGifts>('/api/account/received', {
    key: 'account-received',
    immediate: loggedIn.value,
    watch: [loggedIn],
    default: () => ({ summary: { presents: 0, ornaments: 0 }, gifts: [], optedOut: false }),
    ...useAccountSession(),
  })
  const { data, status, error, refresh } = request

  /** The gift as the tree leaves it out: with whether it is a present counted as new this Christmas, where it says so. */
  function goneEntry(gift: ReceivedGift): [string, boolean] {
    return [gift.id, gift.kind === 'present' && !gift.anonymous && gift.isNew]
  }

  async function remove(id: string) {
    const gift = data.value.gifts.find(gift => gift.id === id)
    await trackTreeChange($accountFetch(`/api/account/received/${id}`, { method: 'DELETE' }))
    forgetOnTree(user.value?.id, [gift ? goneEntry(gift) : [id, false]])
    await refresh()
  }

  async function setOptedOut(optedOut: boolean) {
    const removed = optedOut ? data.value.gifts.map(goneEntry) : []
    await trackTreeChange($accountFetch('/api/account/opt-out', { method: 'PUT', body: { optedOut } }))
    forgetOnTree(user.value?.id, removed)
    await refresh()
  }

  return { received: data, status, error, refresh, remove, setOptedOut, ready: request.then(() => undefined) }
}
