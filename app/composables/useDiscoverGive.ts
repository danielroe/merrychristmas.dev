import type { InjectionKey } from 'vue'
import type { PlaceRequest } from '~/composables/usePresentPlacement'
import type { Gift, GiftParty } from '#shared/types/gift'
import type { AccountSponsorship } from '#shared/utils/account/types'
import { retryAfterMs, trackSponsorshipLookup, trackSponsorshipsRead } from '~/utils/sponsorships-read'
import { useSponsorshipsRead } from '~/composables/useSponsorshipsRead'
import { createSponsorshipWatch } from '~/utils/sponsorship-watch'
import type { SponsorshipWatch, WatchOutcome, WatchState } from '~/utils/sponsorship-watch'

/**
 * - `explain`: what happens, and the link to GitHub Sponsors.
 * - `waiting`: the link was followed; checking for the new sponsorship.
 * - `found`: the sponsorship is there, ready to place.
 * - `placed`: its present is under the tree, or on its way there.
 */
export type GivePhase = 'explain' | 'waiting' | 'found' | 'placed'

export interface GiveRecipient {
  id: number
  login: string
  type: GiftParty['type']
  avatarUrl: string
}

export interface GiveFlow {
  recipient: GiveRecipient
  phase: GivePhase
  /** How the checking is going, while waiting. */
  watch: WatchState
  sponsorship: AccountSponsorship | null
  anonymous: boolean
  /** Whether its present is anonymous and not yet on the tree. */
  pending: boolean
  /** The present's ID, once placed, while it is public. */
  giftId: string | null
  /** Why the last placement was refused. */
  error: string
  /** The present as its tag shows it: for real once placed, or as it would be before. */
  preview: Gift | null
  /** The tag in each mode, so the dialog can switch between them without changing size. Public is null for a private sponsorship. */
  previews: { public: Gift | null, anonymous: Gift | null }
}

interface FlowRecord {
  recipient: GiveRecipient
  followed: boolean
  watchState: WatchState
  anonymous: boolean
  watch: SponsorshipWatch
}

const SPONSORSHIPS_KEY = 'account-sponsorships'

/**
 * The visitor's ornament for someone, as their row shows it:
 * - `hung`: on the tree, or on its way there when `pending`. `id` is its public ID, once public.
 * - `declined`: the recipient removed it, so another cannot be hung.
 */
export type OwnOrnament
  = | { state: 'hung', id: string | null, pending: boolean }
    | { state: 'declined' }

/** What a discovered person's row needs to offer a present or an ornament. */
export interface DiscoverGiveContext {
  phaseOf: (id: number | null) => GivePhase | null
  /** Whether the recipient removed the present of the visitor's sponsorship. */
  presentDeclined: (id: number | null) => boolean
  ornamentOf: (login: string) => OwnOrnament | null
  open: (recipient: GiveRecipient, invoker: HTMLElement) => void
  /** Reads the visitor's ornaments again, after one was hung. */
  hung: () => void
  /** Reads the visitor's sponsorships, once, for a row whose present may have been placed before. */
  loadSponsorships: () => void
}

export const DISCOVER_GIVE: InjectionKey<DiscoverGiveContext> = Symbol('discover-give')

/**
 * Giving a present to someone found on `/discover`, one recipient at a time: explaining, then
 * watching for the new sponsorship while the dialog is open and the tab visible, then placing it
 * through the same queue as `/me` once the visitor asks. Each recipient's progress is kept, so
 * closing and reopening the dialog carries on where it was. Each check looks up the one
 * sponsorship, and a sponsorship found is added to the list `/me` shows. New sponsorships are
 * matched by the recipient's account ID. Call it in a page's setup.
 */
export function useDiscoverGive() {
  const { user } = useUserSession()
  // Both only mark rows, so they are read once the page is up and never hold up its first render.
  const { gifts, refresh: refreshGifts, read: readGifts } = useAccountGifts({ eager: false })
  const { declined } = useAccountDeclined({ server: false, reuse: true })
  const cached = useNuxtData<AccountSponsorship[]>(SPONSORSHIPS_KEY)
  const lastRead = useSponsorshipsRead()
  const accountSession = useAccountSession(trackSponsorshipsRead(lastRead))
  const lookUpHooks = useAccountSession(trackSponsorshipLookup(lastRead))
  const $accountFetch = useAccountFetch()
  const sponsorships = shallowRef<AccountSponsorship[]>(cached.data.value ?? [])
  const records = shallowReactive(new Map<number, FlowRecord>())
  const openId = ref<number | null>(null)
  const visible = ref(true)
  /** Placements the server accepted from here, by sponsorship, each with how many lookups had started by then. */
  const accepted = shallowRef(new Map<string, { request: PlaceRequest, reads: number }>())
  let readsStarted = 0
  let listsStarted = 0
  let listShown = 0
  /** The latest lookup of each recipient, and how many lookups had started when it did. */
  const latest = new Map<number, { read: number, row: AccountSponsorship | null }>()
  /** Recipients placed for since the last reconciliation. */
  const placedFor = new Map<number, GiveRecipient>()

  function statusOf(error: unknown): number | undefined {
    const failure = error as { statusCode?: number, status?: number }
    return failure.statusCode ?? failure.status
  }

  /** The list with this recipient's rows replaced by the one found, or with none of them when it is gone. */
  function placeRow(list: AccountSponsorship[], recipientId: number, found: AccountSponsorship | null): AccountSponsorship[] {
    const next: AccountSponsorship[] = []
    let placed = false
    for (const row of list) {
      if (row.recipientId !== recipientId) {
        next.push(row)
      }
      else if (found && !placed) {
        next.push(found)
        placed = true
      }
    }
    if (found && !placed) {
      next.push(found)
    }
    return next
  }

  async function readList() {
    const started = ++listsStarted
    const list = await $accountFetch<AccountSponsorship[]>('/api/account/sponsorships', {
      retry: 0,
      ...accountSession,
    })
    if (started < listShown) return list
    listShown = started
    // The list lags behind a lookup, so the last lookup of each recipient is kept over it.
    const rows = [...latest].reduce(
      (rows, [recipientId, found]) => placeRow(rows, recipientId, found.row),
      list,
    )
    sponsorships.value = rows
    cached.data.value = rows
    return list
  }

  async function findListed(recipient: GiveRecipient) {
    return (await readList()).find(s => s.recipientId === recipient.id) ?? null
  }

  async function lookUp(recipient: GiveRecipient) {
    const read = ++readsStarted
    let found: AccountSponsorship | null
    try {
      found = await $accountFetch<AccountSponsorship | null>(`/api/account/sponsorships/${encodeURIComponent(recipient.login)}`, {
        query: { type: recipient.type },
        retry: 0,
        ...lookUpHooks,
      })
    }
    catch (error) {
      if (statusOf(error) !== 404) throw error
      // GitHub has no account by the login the row showed; the list gives the account's current one.
      found = await findListed(recipient)
    }
    if (found && found.recipientId !== recipient.id) {
      found = await findListed(recipient)
    }
    if (read < (latest.get(recipient.id)?.read ?? 0)) return
    latest.set(recipient.id, { read, row: found })
    sponsorships.value = placeRow(sponsorships.value, recipient.id, found)
    if (cached.data.value) cached.data.value = placeRow(cached.data.value, recipient.id, found)
    if (!found) {
      restartIfStopped(recipient)
      return
    }
    const entry = accepted.value.get(found.id)
    if (entry && entry.reads < read) {
      accepted.value = new Map([...accepted.value].filter(([id]) => id !== found.id))
    }
  }

  function reconcile() {
    const recipients = [...placedFor.values()]
    placedFor.clear()
    return Promise.all([refreshGifts(), ...recipients.map(recipient => lookUp(recipient).catch(() => {}))])
  }

  const placement = usePresentPlacement({
    sponsorships,
    reconcile,
    onBatch: ({ requests, result }) => {
      const placed = requests.filter(request => result?.placed.includes(request.id))
      if (placed.length > 0) accepted.value = new Map([...accepted.value, ...placed.map(request => [request.id, { request, reads: readsStarted }] as const)])
    },
  })

  function sponsorshipOf(id: number) {
    return sponsorships.value.find(s => s.recipientId === id) ?? null
  }

  async function check(recipient: GiveRecipient): Promise<WatchOutcome> {
    try {
      await lookUp(recipient)
    }
    catch (error) {
      const status = statusOf(error)
      if (status === 401) return { type: 'failed' }
      return { type: 'slow', retryAfterMs: status === 429 ? retryAfterMs(error) : undefined }
    }
    return sponsorshipOf(recipient.id) ? { type: 'found' } : { type: 'none' }
  }

  function watchFor(recipient: GiveRecipient): SponsorshipWatch {
    return createSponsorshipWatch({
      check: () => check(recipient),
      active: () => openId.value === recipient.id && visible.value,
      onState: (state) => {
        const current = records.get(recipient.id)
        if (current) records.set(recipient.id, { ...current, watchState: state })
      },
    })
  }

  /** Checks again for a recipient whose sponsorship went away after the watch had stopped on it. */
  function restartIfStopped(recipient: GiveRecipient) {
    const current = records.get(recipient.id)
    if (!current?.followed || sponsorshipOf(recipient.id) || current.watch.state() !== 'found') return
    const watch = watchFor(recipient)
    records.set(recipient.id, { ...current, watch, watchState: 'idle' })
    watch.start()
  }

  function record(recipient: GiveRecipient): FlowRecord {
    const existing = records.get(recipient.id)
    if (existing) return existing
    const created: FlowRecord = {
      recipient,
      followed: false,
      watchState: 'idle',
      anonymous: false,
      watch: watchFor(recipient),
    }
    records.set(recipient.id, created)
    return created
  }

  function update(id: number, change: Partial<Pick<FlowRecord, 'followed' | 'anonymous'>>) {
    const current = records.get(id)
    if (current) records.set(id, { ...current, ...change })
  }

  function preview(record: FlowRecord, sponsorship: AccountSponsorship, anonymous: boolean, giftId: string | null): Gift {
    const base = { id: giftId ?? sponsorship.id, kind: 'present' as const, to: sponsorship.to, placedAt: new Date().toISOString() }
    if (anonymous) return { ...base, anonymous: true }
    const from: GiftParty = { login: user.value?.login ?? '', type: 'User', avatarUrl: user.value?.avatarUrl ?? '' }
    return { ...base, anonymous: false, from, since: sponsorship.since, isNew: sponsorship.isNew }
  }

  function flowOf(record: FlowRecord): GiveFlow {
    const sponsorship = sponsorshipOf(record.recipient.id)
    const request = sponsorship ? placement.optimistic.value.get(sponsorship.id) ?? accepted.value.get(sponsorship.id)?.request : undefined
    const confirmed = !!sponsorship?.placed
    const placed = confirmed || !!request
    const anonymous = !!sponsorship && (sponsorship.isPrivate || (confirmed ? sponsorship.anonymous : request?.anonymous ?? record.anonymous))
    const pending = anonymous && (confirmed ? sponsorship!.pending : placed)
    const giftId = placed && !anonymous ? sponsorship!.giftId ?? sponsorship!.id : null
    const phase: GivePhase = placed ? 'placed' : sponsorship ? 'found' : record.followed ? 'waiting' : 'explain'
    return {
      recipient: record.recipient,
      phase,
      watch: record.watchState,
      sponsorship,
      anonymous,
      pending,
      giftId,
      error: sponsorship ? placement.errors.value.get(sponsorship.id) ?? '' : '',
      preview: sponsorship ? preview(record, sponsorship, anonymous, giftId) : null,
      previews: {
        public: sponsorship && !sponsorship.isPrivate ? preview(record, sponsorship, false, giftId) : null,
        anonymous: sponsorship ? preview(record, sponsorship, true, null) : null,
      },
    }
  }

  const current = computed(() => {
    const found = openId.value === null ? undefined : records.get(openId.value)
    return found ? flowOf(found) : null
  })

  /**
   * The phase of the flow for each recipient started so far, or of a sponsorship the visitor
   * already has, so a row shows a present placed on an earlier visit.
   */
  function phaseOf(id: number | null): GivePhase | null {
    if (id === null) return null
    const found = records.get(id)
    if (found) return flowOf(found).phase
    const sponsorship = sponsorshipOf(id)
    if (!sponsorship) return null
    return sponsorship.placed ? 'placed' : 'found'
  }

  function presentDeclined(id: number | null): boolean {
    return id !== null && sponsorshipOf(id)?.declined === true
  }

  /** The visitor's ornaments and the ones their recipients removed, by lowercased recipient login. */
  const ornaments = computed(() => {
    const byLogin = new Map<string, OwnOrnament>()
    for (const gift of declined.value) byLogin.set(gift.to.login.toLowerCase(), { state: 'declined' })
    for (const gift of gifts.value) {
      if (gift.kind === 'ornament') byLogin.set(gift.to.login.toLowerCase(), { state: 'hung', id: gift.pending ? null : gift.id, pending: gift.pending })
    }
    return byLogin
  })

  function ornamentOf(login: string): OwnOrnament | null {
    return ornaments.value.get(login.toLowerCase()) ?? null
  }

  function show(recipient: GiveRecipient) {
    const found = record(recipient)
    openId.value = recipient.id
    found.watch.resume()
    if (sponsorshipOf(recipient.id)) void lookUp(recipient).catch(() => {})
  }

  function hide() {
    const id = openId.value
    openId.value = null
    if (id !== null) records.get(id)?.watch.suspend()
  }

  /** The link to GitHub Sponsors was followed. */
  function followed() {
    const id = openId.value
    if (id === null) return
    update(id, { followed: true })
    const found = records.get(id)!
    if (found.watchState === 'idle') found.watch.start()
    else found.watch.resume()
  }

  function checkAgain() {
    const id = openId.value
    if (id !== null) records.get(id)?.watch.checkAgain()
  }

  function setAnonymous(anonymous: boolean) {
    if (openId.value !== null) update(openId.value, { anonymous })
  }

  function place() {
    const flow = current.value
    if (!flow?.sponsorship || flow.phase !== 'found' || flow.sponsorship.declined) return
    const { id, to, recipientId } = flow.sponsorship
    placedFor.set(flow.recipient.id, flow.recipient)
    void placement.place([{ id, to: { id: recipientId, login: to.login, type: to.type }, anonymous: flow.anonymous }])
  }

  function onVisibility() {
    visible.value = document.visibilityState === 'visible'
    const id = openId.value
    if (id === null) return
    const found = records.get(id)
    if (visible.value) found?.watch.resume()
    else found?.watch.suspend()
  }

  let listening = false

  let sponsorshipsLoaded = false

  /**
   * Reads the sponsorships once, so a row shows a present placed on an earlier visit. A scan
   * leaves out everyone the visitor sponsors, so only a row found by username asks for it.
   */
  function loadSponsorships() {
    if (sponsorshipsLoaded) return
    sponsorshipsLoaded = true
    void readList().catch(() => {
      sponsorshipsLoaded = false
    })
  }

  function listen() {
    if (listening) return
    listening = true
    visible.value = document.visibilityState === 'visible'
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', onVisibility)
  }

  function leave() {
    if (listening) {
      listening = false
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', onVisibility)
    }
    hide()
    for (const found of records.values()) found.watch.suspend()
  }

  onMounted(() => {
    if (user.value) void readGifts()
  })
  onMounted(listen)
  onActivated(listen)
  onDeactivated(leave)
  onBeforeUnmount(leave)

  return { current, phaseOf, presentDeclined, ornamentOf, gifts, refreshGifts, loadSponsorships, show, hide, followed, checkAgain, setAnonymous, place }
}
