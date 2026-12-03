<script setup lang="ts">
import type { SenderPresents } from '#shared/types/gift'
import { isGitHubLogin } from '#shared/utils/account/validation'
import { avatarSources } from '#shared/utils/avatar'
import { presentsShareLink } from '#shared/utils/share'

const route = useRoute()
const login = computed(() => String(route.params.login))

if (!isGitHubLogin(login.value)) {
  throw createError({ status: 404, statusText: 'Sender not found', fatal: true })
}

const base = useGiftApiBase()
const { data, error } = await useFetch<SenderPresents>(() => `${base}/senders/${login.value}`, { key: `sender-${login.value.toLowerCase()}` })

if (error.value?.status === 404 || (!error.value && !data.value)) {
  throw createError({ status: 404, statusText: 'Sender not found', fatal: true })
}
if (error.value) {
  throw createError({ status: error.value.status ?? 500, statusText: 'The presents could not be loaded', fatal: true })
}

const current = computed(() => data.value!)
const noun = computed(() => current.value.total === 1 ? 'present' : 'presents')
const summary = computed(() => `${current.value.sender.login} has put ${current.value.total} ${noun.value} under the tree for the people behind open source.`)
const more = computed(() => current.value.total - current.value.presents.length)

const origin = useRequestURL().origin
const pageUrl = computed(() => new URL(`/from/${current.value.sender.login}`, origin).href)
const links = computed(() => [
  { name: 'Bluesky', href: presentsShareLink(current.value.sender, current.value.total, 'bluesky', pageUrl.value) },
  { name: 'X', href: presentsShareLink(current.value.sender, current.value.total, 'x', pageUrl.value) },
])

useSeoMeta({
  title: () => `${current.value.sender.login}’s presents`,
  description: () => summary.value,
  ogTitle: () => `Presents from ${current.value.sender.login}`,
  robots: 'noindex',
})
// Keep periods out of the alt text: it goes into the image URL as it is, and a URL with a period in it is refused.
defineOgImage('Presents', { login: current.value.sender.login }, { cacheMaxAgeSeconds: 300, alt: `Presents from ${current.value.sender.login}: ${current.value.total} under the tree` })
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
      <div>
        <h1 class="display">
          Presents from {{ current.sender.login }}
        </h1>
        <p>{{ summary }}</p>
      </div>
    </header>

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
      v-if="more > 0"
      class="from__more"
    >
      And {{ more }} more under the tree.
    </p>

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

    <ShareLinks
      class="from__share"
      heading="Share these presents"
      :share-title="`Presents from ${current.sender.login}`"
      :url="pageUrl"
      :links="links"
    />
  </div>
</template>

<style scoped>
.from {
  display: grid;
  gap: 1.5rem;
  align-content: start;
}

.from__header {
  display: flex;
  align-items: center;
  gap: 1rem;
}

.from__avatar {
  flex: none;
  width: 4rem;
  height: 4rem;
  image-rendering: pixelated;
}

.from__header h1 {
  overflow-wrap: anywhere;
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

.from__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
}

.from__share {
  padding-top: 1.25rem;
  border-top: var(--unit) solid var(--color-line);
}
</style>
