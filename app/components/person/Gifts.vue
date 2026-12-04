<script setup lang="ts">
import type { PersonGiftPage } from '#shared/types/gift'
import { isGiftId } from '#shared/utils/account/validation'
import { sponsorsUrl } from '#shared/utils/discovery/rank'
import type { PageCursor } from '#shared/utils/paging'
import { recipientShareLink } from '#shared/utils/share'

const PAGE_SIZE = 24

const { login } = defineProps<{
  /** The GitHub login the page is about. */
  login: string
}>()

const route = useRoute()
const origin = useRequestURL().origin
const base = useGiftApiBase()
const text = useGiftText()
const { user } = useUserSession()

function single(value: unknown): string {
  return typeof value === 'string' ? value : Array.isArray(value) && typeof value[0] === 'string' ? value[0] : ''
}

/** The page the URL asks for: the gifts after one, before one, or the first. */
const cursor = computed<PageCursor>(() => ({
  after: giftIdOrUndefined(single(route.query.after)),
  before: giftIdOrUndefined(single(route.query.before)),
}))

function giftIdOrUndefined(value: string) {
  return isGiftId(value) ? value : undefined
}

const { data, status, error, refresh } = await useFetch<PersonGiftPage>(() => `${base}/people/${encodeURIComponent(login)}`, {
  key: computed(() => `person-${login.toLowerCase()}`),
  query: computed(() => ({ after: cursor.value.after, before: cursor.value.before, limit: PAGE_SIZE })),
})

if (error.value?.status === 404 || (!error.value && !data.value)) {
  throw createError({ status: 404, statusText: 'Person not found', fatal: true })
}
if (error.value) {
  throw createError({ status: error.value.status ?? 500, statusText: 'The gifts could not be loaded', fatal: true })
}

const page = computed(() => data.value!)
if (login !== page.value.login) {
  await navigateTo({ path: `/to/${page.value.login}`, query: route.query }, { redirectCode: 302, replace: true })
}
const heading = computed(() => `Gifts for ${page.value.login}`)
const countText = computed(() => text.counts(page.value.summary))
const description = computed(() => `${countText.value} for ${page.value.login} under the merrychristmas.dev tree.`)
/** A present proves its recipient has a Sponsors listing; an ornament's recipient may not have one. */
const canSponsor = computed(() => page.value.summary.presents > 0 || page.value.person.hasSponsorsListing === true)
const canonical = computed(() => new URL(`/to/${encodeURIComponent(page.value.login)}`, origin).href)
const pageUrl = computed(() => canonical.value)
const shareLinks = computed(() => [
  { name: 'Bluesky', href: recipientShareLink(speaksFor(), 'bluesky', pageUrl.value) },
  { name: 'X', href: recipientShareLink(speaksFor(), 'x', pageUrl.value) },
])

/** The login a person page's draft names, or null when the signed-in visitor is that person. */
function speaksFor(): string | null {
  return user.value?.login?.toLowerCase() === page.value.login.toLowerCase() ? null : page.value.login
}

useSeoMeta({
  title: () => heading.value,
  description: () => description.value,
  ogTitle: () => heading.value,
  ogDescription: () => description.value,
})
useHead({ link: [{ rel: 'canonical', href: canonical }] })
defineOgImage('Person', { login: page.value.login }, { cacheMaxAgeSeconds: 300, alt: `${countText.value} for ${page.value.login} under a pixel-art Christmas tree.` })

const summary = computed(() => {
  if (status.value === 'pending') return 'Loading gifts…'
  if (error.value) return ''
  const count = data.value?.items.length ?? 0
  if (count === 0) return 'No gifts.'
  const label = `${count} ${count === 1 ? 'gift' : 'gifts'}.`
  const position = data.value!.position
  return position.pages > 1 ? `Page ${position.page}: ${label}` : label
})

function pageLink(next: PageCursor) {
  return { path: `/to/${encodeURIComponent(page.value.login)}`, query: { ...next }, hash: '#gifts' }
}

const results = useTemplateRef<HTMLElement>('results')
/** What the status region says. A page change is read from the focused summary instead, so it is said once. */
const announced = shallowRef('')
const paging = shallowRef(false)

watch(summary, (next) => {
  if (!paging.value) announced.value = next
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
</script>

<template>
  <div class="page person">
    <header class="person__header">
      <h1 class="display">
        {{ heading }}
      </h1>
      <p>{{ countText }} for {{ page.login }}.</p>
      <p class="person__links">
        <a
          v-if="canSponsor"
          class="button button--primary"
          :href="sponsorsUrl(page.login)"
        >
          Sponsor {{ page.login }} on GitHub
        </a>
        <NuxtLink
          to="/discover"
          class="button"
        >
          Find the people you depend on
        </NuxtLink>
      </p>
    </header>

    <ShareLinks
      class="person__share frame"
      heading="Share this page"
      :share-title="heading"
      :url="pageUrl"
      :links="shareLinks"
    />

    <p
      id="gifts"
      ref="results"
      class="person__summary"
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
      class="person__error frame"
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
      class="person__list"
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
.person {
  display: grid;
  gap: 1.5rem;
}

.person__header {
  display: grid;
  gap: 0.75rem;
  padding-top: 1rem;
}

.person__header > p {
  color: var(--color-text-soft);
}

.person__links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

.person__share {
  padding: 1rem 1.25rem 1.25rem;
}

.person__summary {
  font-weight: 700;
  scroll-margin-top: 1rem;
}

.person__error {
  display: grid;
  gap: 0.75rem;
  justify-items: start;
  padding: 1rem;
}

.person__list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 20rem), 1fr));
  gap: 1rem;
  margin: 0;
  padding: 0;
  list-style: none;
}
</style>
