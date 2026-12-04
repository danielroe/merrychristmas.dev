<script setup lang="ts">
import type { GiftKind, GiftPage } from '#shared/types/gift'
import { isGiftId } from '#shared/utils/account/validation'
import type { PageCursor } from '#shared/utils/paging'

const PAGE_SIZE = 24

const description = 'Every present and ornament on the merrychristmas.dev tree, as a searchable list.'
useSeoMeta({
  title: 'Every gift on the tree',
  description,
  ogTitle: 'Every gift on the tree',
  ogDescription: description,
})
defineOgImage('Home', { title: 'Every gift on the tree', description: 'Presents and ornaments for the people behind open source' }, { alt: 'Every gift on the tree. A pixel-art Christmas tree on a snowy night, with presents under it.' })

const route = useRoute()
const router = useRouter()
const base = useGiftApiBase()

function single(value: unknown): string {
  return typeof value === 'string' ? value : Array.isArray(value) && typeof value[0] === 'string' ? value[0] : ''
}

const q = computed(() => single(route.query.q).trim())
const kind = computed<GiftKind | ''>(() => {
  const value = single(route.query.kind)
  return value === 'present' || value === 'ornament' ? value : ''
})
/** The page the URL asks for: the gifts after one, before one, or the first. */
const cursor = computed<PageCursor>(() => ({
  after: giftIdOrUndefined(single(route.query.after)),
  before: giftIdOrUndefined(single(route.query.before)),
}))

function giftIdOrUndefined(value: string) {
  return isGiftId(value) ? value : undefined
}

const { data, status, error, refresh } = await useFetch<GiftPage>(`${base}/gifts`, {
  query: computed(() => ({
    kind: kind.value || undefined,
    q: q.value || undefined,
    after: cursor.value.after,
    before: cursor.value.before,
    limit: PAGE_SIZE,
  })),
})

const draftQuery = shallowRef(q.value)
const draftKind = shallowRef(kind.value)
watch([q, kind], ([nextQ, nextKind]) => {
  draftQuery.value = nextQ
  draftKind.value = nextKind
})

const kindLabel = computed(() => kind.value === 'present' ? 'presents' : kind.value === 'ornament' ? 'ornaments' : 'gifts')
const summary = computed(() => {
  if (status.value === 'pending') return 'Loading gifts…'
  if (error.value) return ''
  const count = data.value?.items.length ?? 0
  const matching = q.value ? ` matching “${q.value}”` : ''
  if (count === 0) return `No ${kindLabel.value}${matching}.`
  const label = `${count} ${count === 1 ? kindLabel.value.replace(/s$/, '') : kindLabel.value}${matching}.`
  const position = data.value!.position
  return position.pages > 1 ? `Page ${position.page}: ${label}` : label
})

function baseQuery() {
  return {
    q: q.value || undefined,
    kind: kind.value || undefined,
  }
}

function pageLink(next: PageCursor) {
  return { path: '/gifts', query: { ...baseQuery(), ...next }, hash: '#results' }
}

const results = useTemplateRef<HTMLElement>('results')
/** What the status region says. A page change is read from the focused summary instead, so it is said once. */
const announced = shallowRef('')
const paging = shallowRef(false)

watch(summary, (text) => {
  if (!paging.value) announced.value = text
})

watch(status, async (value) => {
  if (!paging.value || value === 'pending') return
  paging.value = false
  await nextTick()
  results.value?.focus({ preventScroll: true })
})

function changePage() {
  paging.value = true
  announced.value = ''
}

function search() {
  router.push({ path: '/gifts', query: { q: draftQuery.value.trim() || undefined, kind: draftKind.value || undefined } })
}
</script>

<template>
  <div class="page gifts">
    <header class="gifts__header">
      <h1 class="display">
        Every gift on the tree
      </h1>
      <p>
        Each present is a GitHub sponsorship and each ornament is a thank-you.
      </p>
    </header>

    <form
      class="gifts__search frame"
      role="search"
      method="get"
      action="/gifts"
      @submit.prevent="search"
    >
      <div class="gifts__field">
        <label for="gift-search">GitHub login</label>
        <input
          id="gift-search"
          v-model="draftQuery"
          name="q"
          type="search"
          autocomplete="off"
          spellcheck="false"
          aria-describedby="gift-search-help"
        >
        <p
          id="gift-search-help"
          class="gifts__help"
        >
          Matches the recipient, or the sender of a public gift.
        </p>
      </div>
      <div class="gifts__field">
        <label for="gift-kind">Show</label>
        <select
          id="gift-kind"
          v-model="draftKind"
          name="kind"
        >
          <option value="">
            Presents and ornaments
          </option>
          <option value="present">
            Presents
          </option>
          <option value="ornament">
            Ornaments
          </option>
        </select>
      </div>
      <button
        type="submit"
        class="button button--primary"
      >
        Search
      </button>
    </form>

    <p
      id="results"
      ref="results"
      class="gifts__summary"
      tabindex="-1"
    >
      {{ summary }}
    </p>
    <p
      class="visually-hidden"
      role="status"
    >
      {{ announced }}
    </p>

    <div
      v-if="error"
      class="gifts__error frame"
      role="alert"
    >
      <p>The gifts could not be loaded.</p>
      <button
        type="button"
        class="button"
        @click="refresh()"
      >
        Try again
      </button>
    </div>

    <ol
      v-else-if="data?.items.length"
      class="gifts__list"
      :aria-busy="status === 'pending' ? 'true' : undefined"
    >
      <GiftCard
        v-for="gift in data.items"
        :key="gift.id"
        :gift="gift"
        :heading-level="2"
      />
    </ol>

    <PageNav
      v-if="data?.items.length"
      label="Pages of gifts"
      :position="data.position"
      :link-to="pageLink"
      @navigate="changePage"
    />
  </div>
</template>

<style scoped>
.gifts {
  display: grid;
  gap: 1.5rem;
}

.gifts__header {
  display: grid;
  gap: 0.75rem;
  padding-top: 1rem;
}

.gifts__search {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 1rem 1.5rem;
  padding: 1rem 1.25rem 1.25rem;
}

.gifts__field {
  display: grid;
  gap: 0.375rem;
  flex: 1 1 16rem;
}

.gifts__field:nth-child(2) {
  flex: 0 1 14rem;
}

.gifts__field label {
  font-weight: 700;
}

.gifts__field input,
.gifts__field select {
  min-height: 2.75rem;
  width: 100%;
  padding: 0.375rem 0.75rem;
  border: 2px solid var(--color-text-muted);
  border-radius: 0;
  background: var(--color-page);
  color: var(--color-text);
}

.gifts__field input:focus-visible,
.gifts__field select:focus-visible {
  outline-offset: 0;
  border-color: var(--color-accent-strong);
}

.gifts__help {
  font-size: 0.875rem;
  color: var(--color-text-muted);
}

.gifts__search .button {
  margin-top: 1.875rem;
}

.gifts__summary {
  font-weight: 700;
  scroll-margin-top: 1rem;
}

.gifts__error {
  display: grid;
  gap: 0.75rem;
  justify-items: start;
  padding: 1rem;
}

.gifts__list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 20rem), 1fr));
  gap: 1rem;
  margin: 0;
  padding: 0;
  list-style: none;
}
</style>
