<script setup lang="ts">
import type { ReceivedGift, ReceivedGifts } from '#shared/utils/account/types'

const SEEN_KEY = 'merrychristmas:received-seen'
/**
 * How often the gifts for the visitor are read again. Account reads share a rate limit, so a
 * visitor moving between pages does not spend it on this, and only a return after a while shows
 * the toast.
 */
const CHECK_EVERY_MS = 15 * 60_000
/** How long the toast stays before it closes itself. */
const SHOWN_MS = 10_000
const PREVIEW_RE = /^(\d+)x(\d+)$/

const { aboveTreeControls = false } = defineProps<{
  /** Lifts the toast above the tree's zoom and snow controls, which take the bottom-right corner on the home page. */
  aboveTreeControls?: boolean
}>()

const route = useRoute()
const { user } = useUserSession()
const $accountFetch = useAccountFetch()
const nuxtApp = useNuxtApp()
const text = useGiftText()

const counts = shallowRef<{ presents: number, ornaments: number } | null>(null)
const message = computed(() => {
  if (!counts.value) return ''
  const total = counts.value.presents + counts.value.ornaments
  return `${text.counts(counts.value)} ${total === 1 ? 'has' : 'have'} arrived for you since your last visit.`
})
let timer: ReturnType<typeof setTimeout> | undefined
let checked = false

if (import.meta.dev) previewArrivals(route.query.arrivals)

// A gift placed while the visitor is here is counted on their next visit.
watch(() => user.value?.id, (account) => {
  if (checked || account === undefined) return
  checked = true
  checkArrivals(account)
}, { immediate: true })

/**
 * Shows the toast for `?arrivals=<presents>x<ornaments>` in development, signed in or not, so it
 * can be looked at without a second account placing gifts. Nothing is read or stored.
 */
function previewArrivals(query: unknown) {
  const match = typeof query === 'string' ? PREVIEW_RE.exec(query) : null
  if (!match) return
  checked = true
  show({ presents: Number(match[1]), ornaments: Number(match[2]) })
}

/**
 * Compares the gifts for the visitor with the ones their last visit stored. Public placement times
 * are rounded down to the day, so the gift IDs are remembered rather than a time.
 */
async function checkArrivals(account: number) {
  const key = `${SEEN_KEY}:${account}`
  const last = readLastVisit(key)
  if (last && Date.now() - last.checkedAt < CHECK_EVERY_MS) return

  // A page that read them on the server, `/me`, hands them over in its payload. Only that is read,
  // with no ref kept, so the page still reads them afresh when the visitor comes back to it.
  const rendered = nuxtApp.payload.data['account-received'] as ReceivedGifts | undefined
  const received = rendered ?? await readReceived()
  if (!received) return
  try {
    localStorage.setItem(key, JSON.stringify({ checkedAt: Date.now(), seen: received.gifts.map(gift => gift.id) } satisfies LastVisit))
  }
  catch {
    // Without storage there is no last visit to compare with next time.
    return
  }
  // A first visit has nothing to compare with, so it only stores what is there.
  if (!last || received.optedOut) return

  const seen = new Set(last.seen)
  const arrived = received.gifts.filter(gift => !seen.has(gift.id))
  if (arrived.length > 0) show(countKinds(arrived))
}

/** Reads the gifts for the visitor, or null when that fails. */
async function readReceived(): Promise<ReceivedGifts | null> {
  try {
    return await $accountFetch<ReceivedGifts>('/api/account/received')
  }
  catch {
    // The next page load tries again.
    return null
  }
}

/** The last visit's check, or null for a first visit or anything unreadable. */
function readLastVisit(key: string): LastVisit | null {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<LastVisit> | null
    if (typeof stored?.checkedAt !== 'number' || !Array.isArray(stored.seen)) return null
    return { checkedAt: stored.checkedAt, seen: stored.seen.filter((id): id is string => typeof id === 'string') }
  }
  catch {
    return null
  }
}

function countKinds(gifts: ReceivedGift[]) {
  return {
    ornaments: gifts.filter(gift => gift.kind === 'ornament').length,
    presents: gifts.filter(gift => gift.kind === 'present').length,
  }
}

function show(arrived: { presents: number, ornaments: number }) {
  if (arrived.presents + arrived.ornaments === 0) return
  counts.value = arrived
  resumeClosing()
}

/** Holds the toast open while the pointer or focus is in it, so it never closes under the visitor. */
function pauseClosing() {
  clearTimeout(timer)
}

function resumeClosing(event?: FocusEvent | PointerEvent) {
  const toast = event?.currentTarget as HTMLElement | undefined
  if (toast?.matches(':hover, :focus-within')) return
  clearTimeout(timer)
  timer = setTimeout(close, window.__ARRIVALS_SHOWN_MS__ ?? SHOWN_MS)
}

function close() {
  clearTimeout(timer)
  counts.value = null
}

onBeforeUnmount(() => clearTimeout(timer))

interface LastVisit {
  checkedAt: number
  seen: string[]
}

declare global {
  interface Window {
    /** How long the toast stays, for tests on a page that may load slowly. */
    __ARRIVALS_SHOWN_MS__?: number
  }
}
</script>

<template>
  <div
    class="arrivals"
    :class="{ 'arrivals--tree': aboveTreeControls }"
    role="status"
  >
    <Transition name="arrivals">
      <div
        v-if="counts"
        class="arrivals__toast frame"
        @focusin="pauseClosing"
        @focusout="resumeClosing"
        @pointerenter="pauseClosing"
        @pointerleave="resumeClosing"
      >
        <p class="arrivals__message">
          {{ message }}
        </p>
        <NuxtLink
          to="/me#received-heading"
          class="button button--primary"
          @click="close"
        >
          See them
        </NuxtLink>
        <button
          type="button"
          class="button button--icon"
          aria-label="Dismiss"
          @click="close"
        >
          <svg
            viewBox="0 0 16 16"
            width="16"
            height="16"
            aria-hidden="true"
          >
            <path
              d="M3 3l10 10M13 3L3 13"
              stroke="currentColor"
              stroke-width="2"
            />
          </svg>
        </button>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.arrivals {
  position: fixed;
  z-index: 20;
  right: 1rem;
  bottom: 1rem;
  max-width: min(32rem, calc(100% - 2rem));
  pointer-events: none;
}

/*
 * The tree's controls take the bottom-right corner of the home page, so the toast sits just above
 * them. It is absolute rather than fixed there, so it scrolls with them on a short screen.
 */
@supports (anchor-name: --a) {
  .arrivals--tree {
    position: absolute;
    position-anchor: --tree-view-controls;
    right: anchor(right, 1rem);
    bottom: calc(anchor(top, 1rem) + 0.5rem);
  }
}

/* Without anchor positioning, clear the controls' height, two rows of them on wide screens. */
@supports not (anchor-name: --a) {
  .arrivals--tree {
    bottom: calc(1rem + 2 * 2.75rem + 0.375rem + 0.5rem);
  }
}

.arrivals__toast {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.5rem 0.5rem 0.5rem 1rem;
  pointer-events: auto;
}

.arrivals__message {
  margin: 0;
  flex: 1;
}

@media (width < 30rem) {
  .arrivals__toast {
    flex-wrap: wrap;
  }

  .arrivals__message {
    flex-basis: calc(100% - 3.5rem);
  }
}

@media (prefers-reduced-motion: no-preference) {
  .arrivals-enter-active,
  .arrivals-leave-active {
    transition: opacity 0.2s, translate 0.2s;
  }

  .arrivals-enter-from,
  .arrivals-leave-to {
    opacity: 0;
    translate: 0 1rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  .arrivals-enter-active,
  .arrivals-leave-active {
    transition: opacity 0.2s;
  }

  .arrivals-enter-from,
  .arrivals-leave-to {
    opacity: 0;
  }
}
</style>
