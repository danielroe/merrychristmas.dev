<script setup lang="ts">
import type { SenderPresents } from '#shared/types/gift'
import { isGiftId, isGitHubLogin } from '#shared/utils/account/validation'
import { avatarSources } from '#shared/utils/avatar'
import { presentsShareLink } from '#shared/utils/share'

const MAX_BACK_ENTRIES = 20

const route = useRoute()
const login = computed(() => String(route.params.login))

if (!isGitHubLogin(login.value)) {
  throw createError({ status: 404, statusText: 'Sender not found', fatal: true })
}

const cursor = computed(() => typeof route.query.cursor === 'string' && route.query.cursor ? route.query.cursor : undefined)
const back = computed(() => {
  const value = route.query.back
  const entries = (Array.isArray(value) ? value : value === undefined ? [] : [value])
    .filter((entry): entry is string => typeof entry === 'string' && (entry === '-' || isGiftId(entry)))
  return entries.slice(-MAX_BACK_ENTRIES)
})

const base = useGiftApiBase()
const { data, error } = await useFetch<SenderPresents>(() => `${base}/senders/${login.value}`, {
  query: computed(() => ({ cursor: cursor.value })),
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
const noun = computed(() => current.value.total === 1 ? 'present' : 'presents')
const summary = computed(() => `${current.value.sender.login} has put ${current.value.total} ${noun.value} under the tree for the people behind open source.`)

const origin = useRequestURL().origin
const pageUrl = computed(() => new URL(`/from/${current.value.sender.login}`, origin).href)
const links = computed(() => [
  { name: 'Bluesky', href: presentsShareLink(current.value.sender, current.value.total, 'bluesky', pageUrl.value) },
  { name: 'X', href: presentsShareLink(current.value.sender, current.value.total, 'x', pageUrl.value) },
])

const nextLink = computed(() => current.value.nextCursor
  ? { query: { cursor: current.value.nextCursor, back: [...back.value, cursor.value ?? '-'] } }
  : undefined)

const previousLink = computed(() => {
  if (back.value.length === 0) {
    return undefined
  }
  const previous = back.value.at(-1)!
  return { query: { cursor: previous === '-' ? undefined : previous, back: back.value.slice(0, -1) } }
})

useSeoMeta({
  title: () => `${current.value.sender.login}’s presents`,
  description: () => summary.value,
  ogTitle: () => `Presents from ${current.value.sender.login}`,
  ogDescription: () => summary.value,
  robots: 'noindex',
})
// One image serves every case of a login, so the path carries the login lowercased.
defineOgImage('Presents', { login: current.value.sender.login.toLowerCase() }, { cacheMaxAgeSeconds: 300, alt: `Presents from ${current.value.sender.login}: ${current.value.total} under the tree` })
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
          Presents from {{ current.sender.login }}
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
      heading="Share these presents"
      :share-title="`Presents from ${current.sender.login}`"
      :url="pageUrl"
      :links="links"
    />

    <ul class="from__presents frame">
      <li
        v-for="present in current.presents"
        :key="present.id"
      >
        <NuxtLink
          class="from__present"
          :to="`/gift/${present.id}`"
        >
          <TreeSprite
            :id="present.id"
            kind="present"
            :scale="5"
          />
          <span class="from__recipient">{{ present.to.login }}</span>
          <span class="visually-hidden">: view this present</span>
        </NuxtLink>
      </li>
    </ul>
    <p
      v-if="current.remaining > 0"
      class="from__more"
    >
      And {{ current.remaining }} more under the tree.
    </p>

    <nav
      v-if="previousLink || nextLink"
      class="from__pages"
      aria-label="Pages of presents"
    >
      <NuxtLink
        v-if="previousLink"
        class="button"
        :to="previousLink"
      >
        Previous page
      </NuxtLink>
      <NuxtLink
        v-if="nextLink"
        class="button button--primary"
        :to="nextLink"
      >
        Next page
      </NuxtLink>
    </nav>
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

.from__presents {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: center;
  gap: 1.5rem 1.25rem;
  margin: 0;
  padding: 2rem 1rem 1.5rem;
  list-style: none;
}

.from__present {
  display: grid;
  justify-items: center;
  align-content: end;
  gap: 0.375rem;
  max-width: 7rem;
  font-weight: 700;
  text-decoration: none;
}

.from__recipient {
  max-width: 100%;
  font-size: 0.875rem;
  overflow-wrap: anywhere;
  text-align: center;
}

.from__more {
  color: var(--color-text-soft);
}

.from__pages {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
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
