<script setup lang="ts">
import type { ResultCard } from '#shared/utils/result-card'
import { RESULT_CARD_TOKEN } from '#shared/utils/result-card'
import { avatarSources } from '#shared/utils/avatar'

const route = useRoute()
const token = String(route.params.card)

if (!RESULT_CARD_TOKEN.test(token)) {
  throw createError({ status: 404, statusText: 'Card not found', fatal: true })
}

const { data, error } = await useFetch<ResultCard>(() => `/api/cards/${encodeURIComponent(token)}`, { key: `card-${token}` })

if (error.value?.status === 404 || (!error.value && !data.value)) {
  throw createError({ status: 404, statusText: 'Card not found', fatal: true })
}
if (error.value) {
  throw createError({ status: error.value.status ?? 500, statusText: 'The card could not be loaded', fatal: true })
}

const card = computed(() => data.value!)
const count = (n: number) => n.toLocaleString('en-GB')
const people = computed(() => `${count(card.value.people)} ${card.value.people === 1 ? 'person' : 'people'}`)
/** The scan reads one source, so the page names it: the repository when there was one, else the account. */
const subject = computed(() => {
  if (card.value.repo) {
    return card.value.repo
  }
  return card.value.login ? `${card.value.login}’s dependencies` : 'these dependencies'
})
const title = computed(() => `The people behind ${subject.value}`)
const lead = computed(() => {
  const thanks = card.value.thanked > 0
    ? ` ${card.value.login
      ? `${card.value.login} has thanked ${count(card.value.thanked)} of them this Christmas.`
      : `${count(card.value.thanked)} of them ${card.value.thanked === 1 ? 'has' : 'have'} been thanked this Christmas.`}`
    : ''
  const verb = card.value.people === 1 ? 'stands' : 'stand'
  const opening = card.value.repo
    ? `${people.value} ${verb} behind ${card.value.repo}.`
    : card.value.login
      ? `${people.value} ${verb} behind the dependencies ${card.value.login} scanned.`
      : `A scan of one project’s dependencies found ${people.value}.`
  return `${opening}${thanks}`
})
const thanksHeading = computed(() => card.value.login ? `People ${card.value.login} thanked` : 'People thanked')

useSeoMeta({
  title,
  description: lead,
  ogTitle: title,
})
defineOgImage('Result', { card: token }, {
  cacheMaxAgeSeconds: 300,
  alt: `A share card for a dependency scan: ${people.value}, ${count(card.value.packages)} packages, and ${count(card.value.thanked)} of them thanked this Christmas.`,
})
</script>

<template>
  <div class="page result">
    <header class="result__header">
      <h1 class="display">
        {{ title }}
      </h1>
      <p class="result__lead">
        {{ lead }}
      </p>
    </header>

    <section
      class="result__numbers frame"
      aria-labelledby="result-numbers-heading"
    >
      <h2
        id="result-numbers-heading"
        class="visually-hidden"
      >
        What the scan found
      </h2>
      <dl>
        <div>
          <dt>People behind the dependencies</dt>
          <dd>{{ count(card.people) }}</dd>
        </div>
        <div>
          <dt>Packages scanned</dt>
          <dd>{{ count(card.packages) }}</dd>
        </div>
        <div>
          <dt>Thanked this Christmas</dt>
          <dd>{{ count(card.thanked) }}</dd>
        </div>
      </dl>
    </section>

    <section
      v-if="card.thankedLogins.length > 0"
      class="result__people frame"
      aria-labelledby="result-people-heading"
    >
      <h2 id="result-people-heading">
        {{ thanksHeading }}
      </h2>
      <ul>
        <li
          v-for="login in card.thankedLogins"
          :key="login"
        >
          <img
            v-bind="avatarSources(`https://github.com/${login}.png?size=64`, 64)"
            alt=""
            width="64"
            height="64"
            loading="lazy"
          >
          <a :href="`https://github.com/${login}`">@{{ login }}</a>
        </li>
      </ul>
      <p v-if="card.login">
        <NuxtLink :to="`/from/${card.login}`">
          See the presents {{ card.login }} gave
        </NuxtLink>
      </p>
    </section>

    <p
      v-if="card.repo"
      class="result__repo"
    >
      Read from <a :href="`https://github.com/${card.repo}`">{{ card.repo }}</a> on GitHub.
    </p>

    <section
      class="result__invite frame"
      aria-labelledby="result-invite-heading"
    >
      <h2 id="result-invite-heading">
        Find the people behind your own dependencies
      </h2>
      <p>
        A scan of a lockfile or a public repository shows everyone who worked on the packages you use, so you can thank them with a present or an ornament.
      </p>
      <p>
        <NuxtLink
          class="button button--primary"
          to="/discover"
        >
          Scan your dependencies
        </NuxtLink>
      </p>
    </section>
  </div>
</template>

<style scoped>
.result {
  display: grid;
  gap: 1.5rem;
  max-width: 52rem;
}

.result__header {
  display: grid;
  gap: 0.75rem;
  padding-top: 0.5rem;
}

.result__lead {
  max-width: 48ch;
  color: var(--color-text-soft);
  font-size: 1.125rem;
}

.result__numbers {
  padding: 1.25rem 1.5rem;
}

.result__numbers dl {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
  gap: 1.25rem 2rem;
  margin: 0;
}

.result__numbers dl > div {
  display: flex;
  flex-direction: column-reverse;
  gap: 0.25rem;
}

.result__numbers dd {
  margin: 0;
  font-family: var(--font-label);
  font-size: 3rem;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}

.result__numbers dt {
  color: var(--color-text-soft);
  font-size: 0.9375rem;
}

.result__people {
  display: grid;
  gap: 0.75rem;
  padding: 1.25rem 1.5rem;
}

.result__people ul {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem 1.25rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.result__people li {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  font-weight: 700;
}

.result__people img {
  width: 2rem;
  height: 2rem;
  background: var(--color-text-muted);
  outline: var(--unit) solid var(--color-ink);
}

.result__repo {
  color: var(--color-text-soft);
}

.result__invite {
  display: grid;
  gap: 0.75rem;
  justify-items: start;
  padding: 1.25rem 1.5rem 1.5rem;
}

.result__invite h2 {
  font-family: var(--font-label);
  font-size: 1.5rem;
}
</style>
