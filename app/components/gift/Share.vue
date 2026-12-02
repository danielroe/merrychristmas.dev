<script setup lang="ts">
import type { Gift } from '#shared/types/gift'
import { shareLink } from '#shared/utils/share'

const { gift, headingLevel = 2 } = defineProps<{
  gift: Gift
  headingLevel?: 2 | 3
}>()

const id = useId()
const text = useGiftText()
const origin = useRequestURL().origin
const pageUrl = computed(() => new URL(`/gift/${gift.id}`, origin).href)
const shareLinks = computed(() => [
  { name: 'Bluesky', href: shareLink(gift, 'bluesky', pageUrl.value) },
  { name: 'X', href: shareLink(gift, 'x', pageUrl.value) },
])

const canShare = shallowRef(false)
onMounted(() => {
  canShare.value = typeof navigator.share === 'function'
    && (typeof navigator.canShare !== 'function' || navigator.canShare({ title: text.title(gift), url: pageUrl.value }))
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
    await navigator.share({ title: text.title(gift), url: pageUrl.value })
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
  <section
    class="gift-share"
    :aria-labelledby="`${id}-title`"
  >
    <component
      :is="`h${headingLevel}`"
      :id="`${id}-title`"
      class="gift-share__title"
    >
      Share this {{ gift.kind }}
    </component>
    <ul class="gift-share__links">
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
      class="gift-share__copied"
      role="status"
    >
      {{ copied }}
    </p>
    <div
      v-if="manualCopy"
      class="gift-share__link"
    >
      <label :for="`${id}-link`">The link is selected below, ready to copy.</label>
      <input
        :id="`${id}-link`"
        ref="linkField"
        type="url"
        readonly
        :value="pageUrl"
        @focus="($event.target as HTMLInputElement).select()"
      >
    </div>
  </section>
</template>

<style scoped>
.gift-share {
  display: grid;
  gap: 0.5rem;
}

.gift-share__title {
  font-family: var(--font-label);
  font-size: 1.5rem;
}

.gift-share__links {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.gift-share__copied {
  min-height: 1.5em;
  font-size: 0.875rem;
}

.gift-share__link {
  display: grid;
  gap: 0.375rem;
  font-size: 0.875rem;
}

.gift-share__link input {
  width: 100%;
  min-height: 2.75rem;
  padding: 0.5rem 0.625rem;
  font: inherit;
  color: var(--color-text);
  background: var(--color-page);
  border: 2px solid var(--color-text-muted);
}

.gift-share__link input:focus-visible {
  outline-offset: 0;
  border-color: var(--color-accent-strong);
}
</style>
