<script setup lang="ts">
const { heading, shareTitle, url, links, headingLevel = 2 } = defineProps<{
  heading: string
  /** The title the Web Share API shares with the address. */
  shareTitle: string
  url: string
  links: { name: string, href: string }[]
  headingLevel?: 2 | 3
}>()

const id = useId()

const canShare = shallowRef(false)
onMounted(() => {
  canShare.value = typeof navigator.share === 'function'
    && (typeof navigator.canShare !== 'function' || navigator.canShare({ title: shareTitle, url }))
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
    await navigator.share({ title: shareTitle, url })
  }
  catch (error) {
    if ((error as Error).name !== 'AbortError') await showLinkToCopy()
  }
}

async function copyLink() {
  try {
    await navigator.clipboard.writeText(url)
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
    class="share-links"
    :aria-labelledby="`${id}-title`"
  >
    <component
      :is="`h${headingLevel}`"
      :id="`${id}-title`"
      class="share-links__title"
    >
      {{ heading }}
    </component>
    <p
      class="share-links__copied"
      role="status"
    >
      {{ copied }}
    </p>
    <ul class="share-links__links">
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
        v-for="link in links"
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
    <div
      v-if="manualCopy"
      class="share-links__link"
    >
      <label :for="`${id}-link`">The link is selected below, ready to copy.</label>
      <input
        :id="`${id}-link`"
        ref="linkField"
        type="url"
        readonly
        :value="url"
        @focus="($event.target as HTMLInputElement).select()"
      >
    </div>
  </section>
</template>

<style scoped>
.share-links {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: baseline;
  gap: 0.5rem;
}

.share-links__title {
  font-family: var(--font-label);
  font-size: clamp(1.125rem, 5.6vw, 1.5rem);
}

.share-links__links {
  grid-column: 1 / -1;
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.share-links__copied {
  font-size: 0.875rem;
  line-height: 1.2;
  color: var(--color-accent-strong);
  white-space: nowrap;
}

.share-links__link {
  grid-column: 1 / -1;
  display: grid;
  gap: 0.375rem;
  font-size: 0.875rem;
}

.share-links__link input {
  width: 100%;
  min-height: 2.75rem;
  padding: 0.5rem 0.625rem;
  font: inherit;
  color: var(--color-text);
  background: var(--color-page);
  border: 2px solid var(--color-text-muted);
}

.share-links__link input:focus-visible {
  outline-offset: 0;
  border-color: var(--color-accent-strong);
}
</style>
