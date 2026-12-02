<script setup lang="ts">
import type { Gift } from '#shared/types/gift'
import { GIFT_ID_PATTERN } from '#shared/types/gift'
import { describeGiftInWords, giftDescription } from '#shared/utils/art/description'
import { artRenderer } from '#shared/utils/art/style'
import { sponsorsUrl } from '#shared/utils/discovery/rank'
import { shareLink } from '#shared/utils/share'

const route = useRoute()
const id = computed(() => String(route.params.id))

if (!GIFT_ID_PATTERN.test(id.value)) {
  throw createError({ status: 404, statusText: 'Gift not found', fatal: true })
}

const base = useGiftApiBase()
const text = useGiftText()
const { data: gift, error } = await useFetch<Gift>(() => `${base}/gifts/${id.value}`, { key: `gift-${id.value}` })

if (error.value?.status === 404 || (!error.value && !gift.value)) {
  throw createError({ status: 404, statusText: 'Gift not found', fatal: true })
}
if (error.value) {
  throw createError({ status: error.value.status ?? 500, statusText: 'The gift could not be loaded', fatal: true })
}

const current = computed(() => gift.value!)
const appearance = computed(() => describeGiftInWords(giftDescription(current.value.id, current.value.kind)))
const size = computed(() => artRenderer.giftSize(giftDescription(current.value.id, current.value.kind)))
const pageUrl = computed(() => new URL(`/gift/${id.value}`, useRequestURL().origin).href)
/** A present proves its recipient has a Sponsors listing; an ornament's recipient may not have one. */
const canSponsor = computed(() => current.value.kind === 'present' || current.value.to.hasSponsorsListing === true)
const shareLinks = computed(() => [
  { name: 'Bluesky', href: shareLink(current.value, 'bluesky', pageUrl.value) },
  { name: 'X', href: shareLink(current.value, 'x', pageUrl.value) },
])

useSeoMeta({
  title: () => text.pageTitle(current.value),
  description: () => text.summary(current.value),
  ogTitle: () => text.title(current.value),
})
defineOgImage('Gift', { id: id.value }, { cacheMaxAgeSeconds: 300, alt: `${appearance.value}. ${text.summary(current.value)}` })

const canShare = shallowRef(false)
onMounted(() => {
  canShare.value = typeof navigator.share === 'function'
    && (typeof navigator.canShare !== 'function' || navigator.canShare({ title: text.title(current.value), url: pageUrl.value }))
})

const copied = shallowRef('')
const manualCopy = shallowRef(false)
const linkField = useTemplateRef('linkField')

async function showLinkToCopy() {
  copied.value = ''
  manualCopy.value = true
  await nextTick()
  linkField.value?.focus()
  linkField.value?.select()
}

async function share() {
  copied.value = ''
  try {
    await navigator.share({ title: text.title(current.value), url: pageUrl.value })
  }
  catch (error) {
    if ((error as Error).name !== 'AbortError') await showLinkToCopy()
  }
}

async function copyLink() {
  try {
    await navigator.clipboard.writeText(pageUrl.value)
    manualCopy.value = false
    copied.value = 'Link copied.'
  }
  catch {
    await showLinkToCopy()
  }
}
</script>

<template>
  <div class="page gift">
    <div
      class="gift__stage"
      :class="`gift__stage--${current.kind}`"
    >
      <div class="gift__hang">
        <TreeSprite
          :id="current.id"
          :kind="current.kind"
          :scale="8"
          class="gift__sprite"
          :style="{ '--w': size.width, '--h': size.height }"
        />
      </div>
    </div>
    <article class="gift__card">
      <h1 class="gift__title">
        {{ text.title(current) }}
      </h1>
      <TreeTag
        :gift="current"
        :titled="false"
      />
      <p class="gift__meta">
        {{ appearance }}. Placed on {{ text.placedOn(current) }}.
      </p>
      <div class="gift__actions">
        <NuxtLink
          class="button button--primary"
          :to="{ path: '/', query: { gift: current.id } }"
        >
          Show on the tree
        </NuxtLink>
        <ul class="gift__more">
          <li v-if="canSponsor">
            <a :href="sponsorsUrl(current.to.login)">Sponsor {{ current.to.login }} on GitHub</a>
          </li>
          <li>
            <NuxtLink to="/discover">
              Find the people you depend on
            </NuxtLink>
          </li>
        </ul>
      </div>
      <section
        class="gift__share"
        aria-labelledby="share-title"
      >
        <h2
          id="share-title"
          class="gift__share-title"
        >
          Share this {{ current.kind }}
        </h2>
        <ul class="gift__share-links">
          <li v-if="canShare">
            <button
              type="button"
              class="button"
              @click="share"
            >
              Share
            </button>
          </li>
          <li
            v-for="link in shareLinks"
            :key="link.name"
          >
            <a
              class="button"
              :href="link.href"
              target="_blank"
              rel="noopener noreferrer"
            >
              Share on {{ link.name }}<span class="visually-hidden"> (opens in a new tab)</span>
            </a>
          </li>
          <li>
            <button
              type="button"
              class="button"
              @click="copyLink"
            >
              Copy link
            </button>
          </li>
        </ul>
        <p
          class="gift__copied"
          role="status"
        >
          {{ copied }}
        </p>
        <div
          v-if="manualCopy"
          class="gift__link"
        >
          <label for="gift-link">The link is selected below, ready to copy.</label>
          <input
            id="gift-link"
            ref="linkField"
            type="url"
            readonly
            :value="pageUrl"
            @focus="($event.target as HTMLInputElement).select()"
          >
        </div>
      </section>
    </article>
  </div>
</template>

<style scoped>
.gift {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 26rem);
  align-items: start;
  gap: 2rem;
}

.gift__stage {
  container-type: inline-size;
  display: grid;
  place-items: end center;
  padding: 3rem 1rem 1.75rem;
  background:
    linear-gradient(to top, var(--color-text-soft) 0 1.5rem, var(--color-text-muted) 1.5rem 1.875rem, transparent 1.875rem),
    repeating-linear-gradient(to bottom, var(--color-page) 0 4rem, var(--color-panel) 4rem 8rem, var(--color-panel-raised) 8rem 12rem);
  border: var(--unit) solid var(--color-ink);
  overflow: hidden;
}

.gift__stage--ornament {
  place-items: start center;
  padding-top: 0;
  padding-bottom: 3.5rem;
}

.gift__hang {
  display: grid;
  justify-items: center;
}

.gift__stage--ornament .gift__hang::before {
  content: '';
  width: var(--unit);
  height: 2.5rem;
  background: var(--color-accent);
}

.gift__sprite {
  --s: max(4px, min(round(down, 56cqi / var(--w), 1px), round(down, 15rem / var(--h), 1px)));
  width: calc(var(--w) * var(--s));
  height: calc(var(--h) * var(--s));
}

.gift__card {
  --tag-string: 2rem;
  display: grid;
  gap: 1.25rem;
  padding-top: 2rem;
}

.gift__title {
  font-family: var(--font-display);
  font-size: 2.5rem;
  line-height: 1;
  overflow-wrap: anywhere;
}

.gift__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem 1.5rem;
}

.gift__more {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 1.25rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.gift__more a {
  font-weight: 700;
}

.gift__meta {
  font-size: 0.9375rem;
  color: var(--color-text-soft);
}

.gift__share {
  display: grid;
  gap: 0.5rem;
  padding-top: 1.25rem;
  border-top: var(--unit) solid var(--color-line);
}

.gift__share-title {
  font-family: var(--font-label);
  font-size: 1.5rem;
}

.gift__share-links {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.gift__copied {
  min-height: 1.5em;
  font-size: 0.875rem;
}

.gift__link {
  display: grid;
  gap: 0.375rem;
  font-size: 0.875rem;
}

.gift__link input {
  width: 100%;
  min-height: 2.75rem;
  padding: 0.5rem 0.625rem;
  font: inherit;
  color: var(--color-text);
  background: var(--color-page);
  border: 2px solid var(--color-text-muted);
}

.gift__link input:focus-visible {
  outline-offset: 0;
  border-color: var(--color-accent-strong);
}

@media (width < 48rem) {
  .gift {
    grid-template-columns: 1fr;
  }

  .gift__sprite {
    --s: max(4px, min(round(down, 56cqi / var(--w), 1px), round(down, 11rem / var(--h), 1px)));
  }

  .gift__card {
    --tag-string: 0px;
    padding-top: 0;
  }
}
</style>
