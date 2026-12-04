<script setup lang="ts">
import type { SenderPresents } from '#shared/types/gift'
import { isGiftId, isGitHubLogin } from '#shared/utils/account/validation'
import { avatarSources } from '#shared/utils/avatar'
import type { PageCursor } from '#shared/utils/paging'
import { presentsShareLink, senderGiftsLine } from '#shared/utils/share'

const route = useRoute()
const login = computed(() => String(route.params.login))

if (!isGitHubLogin(login.value)) {
  throw createError({ status: 404, statusText: 'Sender not found', fatal: true })
}

/** The query keys of each list's cursors, which page it shows. */
const CURSOR_KEYS = ['presents-after', 'presents-before', 'ornaments-after', 'ornaments-before'] as const

/** The cursors the URL holds, as the API takes them: only gift IDs, so nothing else reaches it. */
const cursors = computed(() => Object.fromEntries(CURSOR_KEYS.flatMap((key) => {
  const value = route.query[key]
  return typeof value === 'string' && isGiftId(value) ? [[key, value]] : []
})))

const base = useGiftApiBase()
const { data, error } = await useFetch<SenderPresents>(() => `${base}/senders/${login.value}`, {
  query: cursors,
})

if (error.value?.status === 404 || (!error.value && !data.value)) {
  throw createError({ status: 404, statusText: 'Sender not found', fatal: true })
}
if (error.value) {
  throw createError({ status: error.value.status ?? 500, statusText: 'The presents could not be loaded', fatal: true })
}

const current = computed(() => data.value!)
if (login.value !== current.value.sender.login) {
  await navigateTo({ path: `/from/${current.value.sender.login}`, query: route.query }, { redirectCode: 302, replace: true })
}
/** What the page calls the sender's gifts: presents, or ornaments when they have only hung those. */
const giftsNoun = computed(() => current.value.total ? 'presents' : 'ornaments')
const heading = computed(() => `${giftsNoun.value === 'presents' ? 'Presents' : 'Ornaments'} from ${current.value.sender.login}`)
const summary = computed(() => `${current.value.sender.login} ${senderGiftsLine(current.value.total, current.value.ornamentTotal)} for the people behind open source.`)

const origin = useRequestURL().origin
const pageUrl = computed(() => new URL(`/from/${current.value.sender.login}`, origin).href)
const links = computed(() => [
  { name: 'Bluesky', href: presentsShareLink(current.value.sender, current.value.total, 'bluesky', pageUrl.value, current.value.ornamentTotal) },
  { name: 'X', href: presentsShareLink(current.value.sender, current.value.total, 'x', pageUrl.value, current.value.ornamentTotal) },
])

/** The sender's two lists, each in a box of its own, named as the tree's stats name them. Only lists with gifts are shown. */
const boxes = computed(() => {
  const { ornamentPosition, ornamentTotal, ornaments, presentPosition, presents, total } = current.value
  return [
    { list: 'presents' as const, kind: 'present' as const, title: 'Presents', count: countOf(total, 'sponsorship', 'sponsorships'), gifts: presents, position: presentPosition },
    { list: 'ornaments' as const, kind: 'ornament' as const, title: 'Ornaments', count: countOf(ornamentTotal, 'thank-you', 'thank-yous'), gifts: ornaments, position: ornamentPosition },
  ].filter(box => box.gifts.length > 0)
})

function countOf(count: number, one: string, many: string) {
  return `${count.toLocaleString('en-GB')} ${count === 1 ? one : many}`
}

/** The link to a page of one list, which keeps the other list on the page it is on. */
function pageLink(list: 'presents' | 'ornaments') {
  return (cursor: PageCursor) => ({
    query: { ...cursors.value, [`${list}-after`]: cursor.after, [`${list}-before`]: cursor.before },
    hash: `#${list}`,
  })
}

useSeoMeta({
  title: () => `${current.value.sender.login}’s ${giftsNoun.value}`,
  description: () => summary.value,
  ogTitle: () => heading.value,
  ogDescription: () => summary.value,
  robots: 'noindex',
})
// One image serves every case of a login, so the path carries the login lowercased.
defineOgImage('Presents', { login: current.value.sender.login.toLowerCase() }, { cacheMaxAgeSeconds: 300, alt: `${heading.value}: ${current.value.total || current.value.ornamentTotal} ${current.value.total ? 'under' : 'on'} the tree` })
</script>

<template>
  <div class="page from">
    <header class="from__header">
      <img
        v-bind="avatarSources(current.sender.avatarUrl, 64)"
        class="from__avatar"
        alt=""
        width="64"
        height="64"
        decoding="async"
        referrerpolicy="no-referrer"
      >
      <div class="from__intro">
        <h1 class="display">
          {{ heading }}
        </h1>
        <p>{{ summary }}</p>
      </div>
      <div class="from__actions">
        <NuxtLink
          class="button button--primary"
          to="/discover"
        >
          Give a gift of your own
        </NuxtLink>
        <NuxtLink
          class="button"
          to="/"
        >
          See the tree
        </NuxtLink>
      </div>
    </header>

    <ShareLinks
      class="from__share frame"
      :heading="`Share these ${giftsNoun}`"
      :share-title="heading"
      :url="pageUrl"
      :links="links"
    />

    <section
      v-for="box in boxes"
      :id="box.list"
      :key="box.list"
      class="from__box"
      :aria-labelledby="`${box.list}-heading`"
    >
      <div class="from__panel frame">
        <header class="from__panel-header">
          <TreeStatIcon
            :icon="box.kind"
            :scale="2"
          />
          <h2 :id="`${box.list}-heading`">
            {{ box.title }}
          </h2>
          <p class="from__count">
            {{ box.count }}
          </p>
        </header>
        <ul
          class="from__gifts"
          :aria-labelledby="`${box.list}-heading`"
        >
          <li
            v-for="gift in box.gifts"
            :key="gift.id"
          >
            <NuxtLink
              class="from__gift"
              :to="`/gift/${gift.id}`"
            >
              <TreeSprite
                :id="gift.id"
                :kind="box.kind"
                :scale="5"
              />
              <span class="from__recipient">{{ gift.to.login }}</span>
              <span class="visually-hidden">: view this {{ box.kind }}</span>
            </NuxtLink>
          </li>
        </ul>
      </div>
      <PageNav
        :label="`Pages of ${box.list}`"
        :position="box.position"
        :link-to="pageLink(box.list)"
      />
    </section>
  </div>
</template>

<style scoped>
.from {
  display: grid;
  gap: 1.5rem;
  align-content: start;
}

.from__header {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 0.75rem 1rem;
}

.from__avatar {
  width: 4rem;
  height: 4rem;
  image-rendering: pixelated;
}

.from__intro {
  display: grid;
  gap: 0.375rem;
  min-width: 0;
}

.from__intro > p {
  color: var(--color-text-soft);
}

.from__header h1 {
  overflow-wrap: anywhere;
}

@media (width < 30rem) {
  .from__header {
    grid-template-columns: minmax(0, 1fr);
  }
}

.from__panel {
  display: grid;
  gap: 1.25rem;
  padding: 1rem 1rem 1.5rem;
}

.from__panel-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem 0.625rem;
}

.from__panel-header h2 {
  font-family: var(--font-label);
  font-size: clamp(1.125rem, 5.6vw, 1.5rem);
}

.from__count {
  margin-inline-start: auto;
  color: var(--color-text-soft);
  font-variant-numeric: tabular-nums;
}

.from__gifts {
  /* Every gift gets a cell of one size, so a full page always takes the same rows and its buttons stay put. */
  --sprite-height: calc(22 * 5px);

  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(6.75rem, 1fr));
  gap: 1.5rem 1rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.from__gift {
  display: grid;
  grid-template-rows: var(--sprite-height) auto;
  justify-items: center;
  align-items: end;
  gap: 0.375rem;
  font-weight: 700;
  text-decoration: none;
}

.from__recipient {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  align-self: start;
  max-width: 100%;
  min-height: 2lh;
  overflow: hidden;
  font-size: 0.875rem;
  line-height: 1.25;
  overflow-wrap: anywhere;
  text-align: center;
}

.from__box {
  display: grid;
  gap: 0.75rem;
  scroll-margin-top: 1rem;
}

.from__actions {
  grid-column: 1 / -1;
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.from__share {
  padding: 1rem 1.25rem 1.25rem;
}
</style>
