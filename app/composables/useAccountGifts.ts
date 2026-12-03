import type { AccountGift, AccountSponsorship } from '#shared/utils/account/types'

const GIFTS_KEY = 'account-gifts'
/** How long a successful read of the gifts is trusted before a client visit reads them again. */
const GIFT_READ_FRESH_MS = 30_000
/** Set on the app once a caller that wants the gifts has asked for them in this render. */
const GIFTS_STARTED = Symbol('account-gifts-started')

export interface AccountGiftsOptions {
  /**
   * Whether the page showing this needs the gifts and may start the read. Callers that only read
   * the shared list pass `false`, so a page that does not show the gifts never asks for them.
   */
  eager?: boolean
}

/**
 * The gifts the signed-in user has placed, and changing or removing them. `publicIds` lists the
 * ones on the tree now, in either mode, sorted by ID; it stays in the browser.
 */
export function useAccountGifts(options: AccountGiftsOptions = {}) {
  const { loggedIn, user } = useUserSession()
  const $accountFetch = useAccountFetch()
  const eager = options.eager ?? true
  const app = useNuxtApp() as ReturnType<typeof useNuxtApp> & { [GIFTS_STARTED]?: true }
  /** When a read last succeeded in this browser, so a later visit reads the gifts again. */
  const readAt = useState<number>('account-gifts-read-at', () => 0)
  // Gifts carried in the payload were read just now, so the first client visit does not read them again.
  if (import.meta.client && !readAt.value && app.isHydrating && Object.hasOwn(app.payload.data, GIFTS_KEY)) readAt.value = Date.now()
  const fresh = import.meta.client && Date.now() - readAt.value < GIFT_READ_FRESH_MS
  const request = useFetch<AccountGift[]>('/api/account/gifts', {
    key: GIFTS_KEY,
    immediate: eager && loggedIn.value && !fresh && (import.meta.client || !app[GIFTS_STARTED]),
    watch: [loggedIn],
    enabled: () => loggedIn.value,
    dedupe: 'defer',
    default: () => [],
    ...useAccountSession(),
  })
  if (import.meta.server && eager && loggedIn.value) app[GIFTS_STARTED] = true
  if (import.meta.client) {
    // The shared entry keeps its data, so a stale visit asks for it again rather than waiting for `immediate`.
    if (eager && loggedIn.value && !fresh && request.status.value === 'success') {
      void request.refresh({ dedupe: 'defer' })
    }
    watch(request.status, (status) => {
      if (status === 'success') readAt.value = Date.now()
    })
  }
  const { data, status, error } = request

  /** Reads the gifts again from now. A read that started before a change cannot answer for it, so it is dropped. */
  function refresh() {
    return request.refresh({ dedupe: 'cancel' })
  }

  /** Reads the gifts unless a recent read already has them. */
  function read() {
    if (Date.now() - readAt.value < GIFT_READ_FRESH_MS) return Promise.resolve()
    return request.refresh({ dedupe: 'defer' })
  }

  const publicIds = computed(() => loggedIn.value ? data.value.filter(gift => !gift.pending).map(gift => gift.id).sort() : [])
  const { data: sponsorships } = useNuxtData<AccountSponsorship[]>('account-sponsorships')

  /** The gift as the tree leaves it out: with whether its sponsorship counts as new this Christmas. */
  function goneEntry(id: string): [string, boolean] {
    return [id, sponsorships.value?.find(s => s.giftId === id || s.id === id)?.isNew === true]
  }

  async function setAnonymous(id: string, anonymous: boolean) {
    const gone = goneEntry(id)
    await trackTreeChange($accountFetch<AccountGift>(`/api/account/gifts/${id}`, { method: 'PATCH', body: { anonymous } }), gift => [gift.id])
    forgetOnTree(user.value?.id, [gone])
    await refresh()
  }

  async function remove(id: string) {
    const gone = goneEntry(id)
    await trackTreeChange($accountFetch(`/api/account/gifts/${id}`, { method: 'DELETE' }))
    forgetOnTree(user.value?.id, [gone])
    await refresh()
  }

  return { gifts: data, publicIds, status, error, refresh, read, setAnonymous, remove, ready: request.then(() => undefined) }
}
