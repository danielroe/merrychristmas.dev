<script setup lang="ts">
import type { AccountGift, AccountSponsorship } from '#shared/utils/account/types'
import type { PlacementBatch, PlaceRequest } from '~/composables/usePresentPlacement'
import { createSponsorshipsPoll } from '~/composables/useAccountSponsorshipsPoll'

const description = 'Sign in to see the presents and ornaments you have given and received, and to place your GitHub sponsorships under the tree.'
useSeoMeta({
  title: 'Your presents and ornaments',
  description,
  ogTitle: 'Your presents and ornaments',
  ogDescription: description,
  robots: 'noindex',
})
defineOgImage('Home', { title: 'Your gifts', description: 'Sign in to place your sponsorships under the tree' }, { alt: 'Your gifts, a pixel-art Christmas tree on a snowy night, with presents under it.' })
useHead({ noscript: [{ innerHTML: '<style>.account__noscript{display:block!important}</style>' }] })

const route = useRoute()
const text = useGiftText()
const { loggedIn, user } = useUserSession()
const { sponsorships, status: sponsorshipsStatus, error: sponsorshipsError, refresh: refreshSponsorships, read: sponsorshipsRead } = useAccountSponsorships()
const { gifts, status: giftsStatus, error: giftsError, refresh: refreshGifts, setAnonymous, remove, ready: giftsReady } = useAccountGifts()
const { received, status: receivedStatus, error: receivedError, remove: removeReceived, setOptedOut, ready: receivedReady } = useAccountReceived()
const { totals, ready: totalsReady } = useAccountTotals()
const { declined, status: declinedStatus, error: declinedError, ready: declinedReady } = useAccountDeclined()
await Promise.all([giftsReady, receivedReady, totalsReady, declinedReady])

const receivedSummary = computed(() => `${text.counts(received.value.summary)} for you so far.`)
const sharePagePath = computed(() => user.value?.login ? `/to/${encodeURIComponent(user.value.login)}` : undefined)

const message = ref('')
const busy = ref(false)
const title = useTemplateRef('title')
const toast = useTemplateRef('toast')
const receivedHeading = useTemplateRef('receivedHeading')
const presentsHeading = useTemplateRef('presentsHeading')
const ornamentsHeading = useTemplateRef('ornamentsHeading')
const loadingMessage = ref('')
const anonymousChoices = reactive(new Map<string, boolean>())

const declinedOrnaments = computed(() => declined.value.filter(d => !gifts.value.some(g => g.kind === 'ornament' && g.to.login.toLowerCase() === d.to.login.toLowerCase())))
const receivedLoading = computed(() => isLoading(receivedStatus.value) && received.value.gifts.length === 0)
const ornamentsLoading = computed(() => isLoading(giftsStatus.value) || isLoading(declinedStatus.value))
const presents = computed(() => gifts.value.filter(g => g.kind === 'present'))
/** The login of the account's presents page: the one stored on its latest open, public present. */
const senderPage = computed(() => presents.value.find(gift => !gift.anonymous && !gift.pending)?.from.login)
const ornaments = computed(() => gifts.value.filter(g => g.kind === 'ornament'))
const sponsorshipsLoading = computed(() => isLoading(sponsorshipsStatus.value) && sponsorships.value.length === 0 && !sponsorshipsError.value)
const SKELETON_ROWS = 2
const presentsList = useTemplateRef('presentsList')

const placement = usePresentPlacement({
  sponsorships,
  reconcile: () => Promise.all([refreshGifts(), refreshSponsorships()]),
  onBatch: batch => message.value = batchText(batch),
})

function rowKey(gift: { kind: string, to: { login: string } }) {
  return `${gift.kind}:${gift.to.login.toLowerCase()}`
}

interface PresentRow {
  key: string
  gift?: AccountGift
  sponsorship?: AccountSponsorship
  optimistic: boolean
  error?: string
}

/** Row keys in the order they first appeared, so a row keeps its place while its state changes. */
const rowOrder = shallowRef<string[]>([])
watch([presents, sponsorships], () => {
  const keys = [...presents.value.map(rowKey), ...sponsorships.value.map(s => rowKey({ kind: 'present', to: s.to }))]
  const live = new Set(keys)
  const order = rowOrder.value.filter(key => live.has(key))
  for (const key of keys) {
    if (!order.includes(key)) order.push(key)
  }
  rowOrder.value = order
}, { immediate: true })

function optimisticGift(sponsorship: AccountSponsorship, request: PlaceRequest): AccountGift {
  const anonymous = sponsorship.isPrivate || request.anonymous
  return {
    id: anonymous ? '' : sponsorship.id,
    kind: 'present',
    to: sponsorship.to,
    from: { login: user.value?.login ?? '', type: 'User', avatarUrl: user.value?.avatarUrl ?? '' },
    anonymous,
    lockedAnonymous: sponsorship.isPrivate,
    placedAt: new Date().toISOString(),
    since: sponsorship.since,
    message: null,
    customMessage: null,
    pending: anonymous,
    publishAt: null,
  }
}

/** One row per recipient: a placed present, a present being placed, or a sponsorship to place. */
const presentRows = computed((): PresentRow[] => {
  const gifts = new Map(presents.value.map(g => [rowKey(g), g]))
  const sponsorshipsByKey = new Map(sponsorships.value.map(s => [rowKey({ kind: 'present', to: s.to }), s]))
  return rowOrder.value.map((key) => {
    const gift = gifts.get(key)
    const sponsorship = sponsorshipsByKey.get(key)
    const request = sponsorship ? placement.optimistic.value.get(sponsorship.id) : undefined
    if (gift) return { key, gift, sponsorship, optimistic: false }
    if (sponsorship && request) return { key, gift: optimisticGift(sponsorship, request), sponsorship, optimistic: true }
    return { key, sponsorship, optimistic: false, error: sponsorship ? placement.errors.value.get(sponsorship.id) : undefined }
  })
})

const placeable = computed(() => presentRows.value.flatMap(row => !row.gift && row.sponsorship && !row.sponsorship.declined ? [row.sponsorship] : []))

function isLoading(status: string) {
  return status === 'idle' || status === 'pending'
}

const poll = createSponsorshipsPoll({
  read: () => refreshSponsorships({ dedupe: 'defer' }),
  last: () => sponsorshipsRead,
  visible: () => loggedIn.value && document.visibilityState === 'visible',
})

function refetchOnReturn() {
  void poll.returned()
}

onMounted(() => {
  if (sponsorshipsLoading.value) loadingMessage.value = 'Loading your sponsorships.'
  if (loggedIn.value) void poll.visited()
  window.addEventListener('focus', refetchOnReturn)
  document.addEventListener('visibilitychange', refetchOnReturn)
})

onBeforeUnmount(() => {
  window.removeEventListener('focus', refetchOnReturn)
  document.removeEventListener('visibilitychange', refetchOnReturn)
  poll.stop()
})

async function run(task: () => Promise<string>, fallback: string) {
  busy.value = true
  try {
    message.value = await task()
  }
  catch (error) {
    message.value = useAccountErrorMessage(error, fallback)
  }
  finally {
    busy.value = false
  }
}

/** One announcement per request: what was placed, and how many were refused. Each refused row says why. */
function batchText({ requests, result, error }: PlacementBatch): string {
  if (!result) {
    const reason = useAccountErrorMessage(error, 'Something went wrong.')
    return requests.length === 1
      ? `The present could not be placed: ${reason} Try again.`
      : `${requests.length} presents could not be placed: ${reason} Try again to place them.`
  }
  const placed = result.placed.length
  const refused = result.declined.length + result.optedOut.length + result.notFound.length
  const anonymous = requests.some(request => result.placed.includes(request.id) && (request.anonymous || sponsorships.value.find(s => s.id === request.id)?.isPrivate))
  const parts: string[] = []
  if (placed === 1) parts.push(anonymous ? 'Placed 1 present under the tree. It will appear there within a few hours.' : 'Placed 1 present under the tree.')
  else if (placed > 1) parts.push(`Placed ${placed} presents under the tree.${anonymous ? ' Anonymous ones appear on the tree within a few hours.' : ''}`)
  if (refused > 0) parts.push(refused === 1 ? '1 could not be placed.' : `${refused} could not be placed.`)
  return parts.join(' ') || 'Nothing new was placed. Those sponsorships are already under the tree.'
}

/** Moves focus from a place button that is about to go to the next row's, so placing can go on from the keyboard. */
async function keepFocusAfterPlacing(requests: PlaceRequest[]) {
  const buttons = () => [...presentsList.value?.querySelectorAll<HTMLButtonElement>('[data-place]') ?? []]
  const before = buttons()
  const index = before.indexOf(document.activeElement as HTMLButtonElement)
  placement.place(requests)
  if (index === -1) return
  await nextTick()
  const after = buttons()
  ;(after[index] ?? after[index - 1] ?? presentsHeading.value)?.focus()
}

function placeOne(request: PlaceRequest) {
  return keepFocusAfterPlacing([request])
}

async function placeUnplaced() {
  placement.place(placeable.value.map(s => ({ id: s.id, anonymous: s.isPrivate || anonymousChoices.get(s.id) === true })))
  await nextTick()
  presentsHeading.value?.focus()
}

function toggle(id: string, anonymous: boolean) {
  return run(async () => {
    await setAnonymous(id, anonymous)
    return anonymous
      ? 'It is anonymous now, with a new link. It will appear on the tree within a few hours.'
      : 'It is public now, with a new link.'
  }, 'That could not be changed. Try again.')
}

function removeGift(id: string, kind: string) {
  return run(async () => {
    await remove(id)
    await nextTick()
    ;(kind === 'present' ? presentsHeading : ornamentsHeading).value?.focus()
    if (kind === 'present') void refreshSponsorships()
    return 'Removed from the tree.'
  }, 'That could not be removed. Try again.')
}

function removeForMe(id: string) {
  return run(async () => {
    await removeReceived(id)
    await nextTick()
    receivedHeading.value?.focus()
    return 'Removed from the tree. The same person cannot place it for you again.'
  }, 'That could not be removed. Try again.')
}

function changeOptOut(optedOut: boolean) {
  return run(async () => {
    await setOptedOut(optedOut)
    return optedOut ? 'Gifts are off. Every gift for you has been removed.' : 'Gifts are on again.'
  }, 'That could not be changed. Try again.')
}

watch(sponsorshipsLoading, (loading) => {
  if (!loading) loadingMessage.value = ''
})

/** Time after a message appears before its close button takes taps, so a tap already on its way to a row reaches the row. */
const TOAST_ARM_MS = 600
const toastArmed = ref(false)
let armTimer: ReturnType<typeof setTimeout> | undefined
let toastRoom = 0
let returnFocus: HTMLElement | undefined

/** Keeps a focused control clear of the toast, including at the very end of the page. */
function keepRoomForToast() {
  if (!toast.value || !message.value) return
  const { offsetTop: top, offsetHeight: height } = toast.value
  const viewport = document.documentElement.clientHeight
  const room = Math.ceil(2 * (viewport - top) - height)
  document.documentElement.style.scrollPaddingBottom = `${room}px`
  if (room > toastRoom) {
    toastRoom = room
    document.body.style.paddingBottom = `${room}px`
  }
}

/** Scrolls a control the toast now covers out from under it. Only one it overlaps, reached from the keyboard, so pointer taps and a visitor scrolled elsewhere are left alone. */
function revealFocus() {
  const focused = document.activeElement
  if (!toast.value || !message.value || !(focused instanceof HTMLElement) || toast.value.contains(focused) || !focused.matches(':focus-visible')) return
  const { offsetTop: top, offsetLeft: left, offsetHeight: height, offsetWidth: width } = toast.value
  const box = focused.getBoundingClientRect()
  if (box.bottom > top && box.top < top + height && box.right > left && box.left < left + width) focused.scrollIntoView({ block: 'nearest' })
}

watch(message, async (text, previous) => {
  if (!text) {
    clearTimeout(armTimer)
    toastArmed.value = false
    document.documentElement.style.scrollPaddingBottom = ''
    return
  }
  if (!previous) {
    clearTimeout(armTimer)
    armTimer = setTimeout(() => toastArmed.value = true, TOAST_ARM_MS)
  }
  await nextTick()
  keepRoomForToast()
  revealFocus()
})

function onToastFocus(event: FocusEvent) {
  const from = event.relatedTarget
  if (from instanceof Node && toast.value?.contains(from)) return
  returnFocus = from instanceof HTMLElement && from !== document.body ? from : undefined
}

async function dismiss() {
  const focused = document.activeElement
  const hadFocus = !!focused && !!toast.value?.contains(focused)
  const keyboard = !!focused?.matches(':focus-visible')
  message.value = ''
  if (!hadFocus) return
  await nextTick()
  ;(returnFocus?.isConnected ? returnFocus : title.value)?.focus({ preventScroll: !keyboard })
}

let toastObserver: ResizeObserver | undefined
onMounted(() => {
  toastObserver = new ResizeObserver(() => {
    keepRoomForToast()
    revealFocus()
  })
  if (toast.value) toastObserver.observe(toast.value)
})

onBeforeUnmount(() => {
  toastObserver?.disconnect()
  clearTimeout(armTimer)
  document.documentElement.style.scrollPaddingBottom = ''
  document.body.style.paddingBottom = ''
})
</script>

<template>
  <div class="page account">
    <div class="account__header">
      <h1
        ref="title"
        class="display"
        tabindex="-1"
      >
        Your presents and ornaments
      </h1>
      <template v-if="loggedIn">
        <p class="account__lead">
          Signed in as <strong>{{ user?.login }}</strong>.
        </p>
        <p class="account__lead">
          Public gifts carry your name and theirs. Anonymous gifts carry only theirs and appear on the tree a few hours after you place them.
        </p>
        <div
          ref="toast"
          class="account__toast"
          :class="message ? ['account__toast--shown', 'frame'] : undefined"
          @focusin="onToastFocus"
          @keydown.esc="dismiss"
        >
          <p
            role="status"
            class="account__status"
          >
            {{ message }}
          </p>
          <button
            v-if="message"
            type="button"
            class="button button--icon account__toast-close"
            :class="{ 'account__toast-close--armed': toastArmed }"
            aria-label="Close message"
            @click="dismiss"
          >
            <TreeIcon name="close" />
          </button>
        </div>
      </template>
    </div>

    <AccountSignIn
      v-if="!loggedIn"
      reason="Sign in to see your GitHub sponsorships and place them under the tree."
      :failed="route.query.signin === 'failed'"
    />

    <template v-else>
      <p class="account__noscript frame">
        This page reads your sponsorships and changes your gifts with JavaScript. Turn it on to place, change or remove them.
      </p>

      <AccountTotals
        v-if="totals"
        :totals="totals"
      />

      <p v-if="user?.moderates">
        <NuxtLink
          to="/admin"
          class="button"
        >
          Review ornament messages
        </NuxtLink>
      </p>

      <section
        aria-labelledby="received-heading"
        :aria-busy="receivedLoading ? 'true' : undefined"
      >
        <h2
          id="received-heading"
          ref="receivedHeading"
          tabindex="-1"
        >
          Gifts for you
        </h2>
        <AccountOptOut
          :opted-out="received.optedOut"
          :busy="busy"
          @change="changeOptOut"
        />
        <p
          v-if="receivedError"
          role="alert"
        >
          {{ useAccountErrorMessage(receivedError, 'The gifts placed for you could not be read.') }}
        </p>
        <p
          v-else-if="receivedLoading"
          class="account__note"
        >
          Reading the gifts placed for you.
        </p>
        <p v-else-if="received.gifts.length === 0">
          {{ received.optedOut ? 'You have turned gifts off.' : 'Nothing has been placed for you yet.' }}
        </p>
        <template v-else>
          <p>{{ receivedSummary }}</p>
          <p class="account__share">
            <NuxtLink
              v-if="sharePagePath"
              class="button button--primary"
              :to="sharePagePath"
            >
              Share your page
            </NuxtLink>
            <span>It lists every gift for you, ready to share.</span>
          </p>
          <p v-if="received.gifts.some(gift => gift.anonymous)">
            Gifts from Santa are anonymous. Their senders chose not to be named.
          </p>
          <ul class="items items--cards">
            <AccountReceivedItem
              v-for="gift in received.gifts"
              :key="gift.id"
              :gift="gift"
              :busy="busy"
              @remove="removeForMe(gift.id)"
            />
          </ul>
        </template>
      </section>

      <section
        aria-labelledby="ornaments-heading"
        :aria-busy="ornamentsLoading ? 'true' : undefined"
      >
        <h2
          id="ornaments-heading"
          ref="ornamentsHeading"
          tabindex="-1"
        >
          Your ornaments
        </h2>
        <p
          v-if="giftsError"
          role="alert"
        >
          {{ useAccountErrorMessage(giftsError, 'Your gifts could not be read.') }}
        </p>
        <p
          v-else-if="declinedError"
          role="alert"
        >
          {{ useAccountErrorMessage(declinedError, 'The ornaments your recipients removed could not be read.') }}
        </p>
        <p
          v-else-if="ornaments.length === 0 && declinedOrnaments.length === 0 && ornamentsLoading"
          class="account__note"
        >
          Reading your ornaments.
        </p>
        <p v-else-if="ornaments.length === 0 && declinedOrnaments.length === 0">
          You have not hung any ornaments yet. <NuxtLink to="/discover">Find people to thank</NuxtLink>.
        </p>
        <ul
          v-else
          class="items"
        >
          <AccountDeclinedItem
            v-for="item in declinedOrnaments"
            :key="`declined:${item.to.login.toLowerCase()}`"
            :login="item.to.login"
          />
          <AccountGiftItem
            v-for="gift in ornaments"
            :key="rowKey(gift)"
            :gift="gift"
            :busy="busy"
            @set-anonymous="toggle(gift.id, $event)"
            @remove="removeGift(gift.id, gift.kind)"
          />
        </ul>
      </section>

      <section aria-labelledby="presents-heading">
        <h2
          id="presents-heading"
          ref="presentsHeading"
          tabindex="-1"
        >
          Your presents
        </h2>
        <p>
          Each active GitHub sponsorship can become a present. Nothing goes under the tree until you place it, and amounts are never shown.
          Started a sponsorship on GitHub? Come back to this tab and it appears here.
        </p>
        <p
          class="visually-hidden"
          role="status"
        >
          {{ loadingMessage }}
        </p>
        <div
          v-if="presentRows.length > 0 || sponsorshipsLoading"
          class="account__place-all"
        >
          <span
            v-if="sponsorshipsLoading"
            class="account__place-all-skeleton"
            aria-hidden="true"
          />
          <button
            v-else-if="placeable.length > 1"
            type="button"
            class="button button--primary"
            @click="placeUnplaced"
          >
            Place all {{ placeable.length }} under the tree
          </button>
        </div>
        <ul
          v-if="presentRows.length > 0 || sponsorshipsLoading"
          ref="presentsList"
          class="items"
          :aria-busy="sponsorshipsLoading ? 'true' : undefined"
        >
          <template
            v-for="row in presentRows"
            :key="row.key"
          >
            <AccountGiftItem
              v-if="row.gift"
              :gift="row.gift"
              :sponsorship="row.sponsorship"
              :busy="busy || row.optimistic"
              :placing="row.optimistic"
              @set-anonymous="toggle(row.gift.id, $event)"
              @remove="removeGift(row.gift.id, 'present')"
            />
            <AccountSponsorshipItem
              v-else-if="row.sponsorship"
              :sponsorship="row.sponsorship"
              :error="row.error"
              :anonymous-choice="anonymousChoices.get(row.sponsorship.id)"
              @update:anonymous="anonymousChoices.set(row.sponsorship.id, $event)"
              @place="placeOne"
            />
          </template>
          <template v-if="sponsorshipsLoading">
            <AccountRowSkeleton
              v-for="n in SKELETON_ROWS"
              :key="`skeleton:${n}`"
            />
          </template>
        </ul>
        <p
          v-if="sponsorshipsError"
          role="alert"
        >
          {{ useAccountErrorMessage(sponsorshipsError, 'Your sponsorships could not be read from GitHub.') }}
        </p>
        <AccountEmpty v-else-if="!sponsorshipsLoading && sponsorships.length === 0 && presents.length === 0" />
        <p v-if="senderPage">
          <NuxtLink
            class="button"
            :to="`/from/${senderPage}`"
          >
            Share my presents
          </NuxtLink>
        </p>
      </section>
    </template>
  </div>
</template>

<style scoped>
.account {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 2.5rem;
  max-width: 60rem;
}

.account__header {
  display: grid;
  gap: 0.5rem;
  padding-top: 1rem;
}

.account__lead {
  color: var(--color-text-soft);
}

.account__note {
  color: var(--color-text-soft);
}

.account__share {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 1rem;
}

.account__share span {
  color: var(--color-text-soft);
  font-size: 0.9375rem;
}

.account__noscript {
  display: none;
  justify-self: start;
  padding: 0.5rem 1rem;
  font-weight: 700;
}

.account__toast {
  position: fixed;
  z-index: 2;
  right: 1rem;
  bottom: 1rem;
  display: flex;
  align-items: end;
  gap: 0.5rem;
  max-width: min(28rem, 100% - 2rem);
  pointer-events: none;
}

.account__toast--shown {
  padding: 0.25rem;
}

.account__toast--shown .account__status {
  align-self: center;
  padding: 0.25rem 0 0.25rem 0.75rem;
  font-weight: 700;
}

.account__toast-close--armed {
  pointer-events: auto;
}

@media (prefers-reduced-motion: no-preference) {
  .account__toast--shown {
    animation: toast-in 0.2s steps(3, jump-none);
  }
}

@keyframes toast-in {
  from {
    opacity: 0;
    translate: 0 calc(var(--unit) * 4);
  }
}

section {
  display: grid;
  gap: 1rem;
}

section > p {
  color: var(--color-text-soft);
}

h2 {
  font-family: var(--font-display);
  font-size: 2.25rem;
}

h2:focus-visible {
  outline-offset: 0.25rem;
}

.items {
  display: grid;
  gap: 1rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.account__place-all {
  min-height: 2.75rem;
}

.account__place-all-skeleton {
  display: block;
  width: 15rem;
  max-width: 100%;
  height: 2.75rem;
  background: var(--color-panel-raised);
  animation: place-all-blink 1.2s steps(2, jump-none) infinite alternate;
}

@keyframes place-all-blink {
  to {
    background: var(--color-line);
  }
}

@media (prefers-reduced-motion: reduce) {
  .account__place-all-skeleton {
    animation: none;
  }
}

.items--cards {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 20rem), 1fr));
}
</style>
