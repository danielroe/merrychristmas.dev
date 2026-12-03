<script setup lang="ts">
import type { DiscoverExampleSummary } from '#shared/utils/discovery/examples'

defineProps<{
  examples: DiscoverExampleSummary[]
  pending: boolean
  error: string
}>()

const emit = defineEmits<{
  choose: [slug: string]
}>()

const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

function scannedOn(iso: string) {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : `scanned ${DATE.format(date)}`
}

function meta(example: DiscoverExampleSummary) {
  const people = example.people === 1 ? '1 person' : `${example.people} people`
  return `${people} · ${scannedOn(example.scannedAt)}`
}
</script>

<template>
  <div class="examples">
    <ul
      v-if="examples.length > 0"
      class="examples__list"
      aria-label="Sample scans"
    >
      <li
        v-for="example in examples"
        :key="example.slug"
      >
        <button
          type="button"
          class="examples__choice"
          @click="emit('choose', example.slug)"
        >
          <span class="examples__source">{{ example.source }}</span>
          <span class="examples__description">{{ example.description }}</span>
          <span class="examples__meta">{{ meta(example) }}</span>
        </button>
      </li>
    </ul>
    <p
      v-else-if="pending"
      class="examples__note"
      role="status"
    >
      Loading the sample scans…
    </p>
    <p
      v-if="error"
      class="examples__note examples__note--error"
      role="alert"
    >
      {{ error }}
    </p>
    <p class="examples__note noscript-note">
      The sample scans load in your browser, so this page needs JavaScript.
    </p>
  </div>
</template>

<style scoped>
.examples {
  display: grid;
  gap: 0.75rem;
}

.examples__list {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.75rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

@media (width >= 44rem) {
  .examples__list {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (width >= 62rem) {
  .examples__list {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }
}

.examples__list > li {
  display: grid;
}

.examples__choice {
  display: grid;
  gap: 0.25rem;
  align-content: start;
  padding: 0.75rem 1rem;
  border: calc(var(--unit) * 2) solid transparent;
  border-image: var(--border-panel);
  image-rendering: pixelated;
  background: var(--color-panel) padding-box;
  color: var(--color-text);
  font: inherit;
  text-align: start;
  cursor: pointer;
}

.examples__choice:hover {
  color: var(--color-accent-strong);
}

.examples__source {
  font-family: var(--font-label);
  font-size: 1.25rem;
  line-height: 1.2;
  overflow-wrap: anywhere;
}

.examples__description {
  color: var(--color-text-soft);
  font-size: 0.9375rem;
}

.examples__meta {
  margin-top: 0.25rem;
  color: var(--color-text-muted);
  font-size: 0.8125rem;
  text-wrap: balance;
}

.examples__note {
  color: var(--color-text-soft);
}

.examples__note--error {
  color: var(--color-text);
  font-weight: 700;
}

.noscript-note {
  display: none;
}
</style>
