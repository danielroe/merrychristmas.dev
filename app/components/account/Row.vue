<script setup lang="ts">
defineProps<{
  /** Id of the element that names the row, for the controls inside it. */
  titleId?: string
  /** When the row's gift was placed, shown on a ribbon across its top-right corner. */
  placedAt?: string
}>()
</script>

<template>
  <li class="account-row frame">
    <div class="account-row__art">
      <slot name="art" />
    </div>
    <div class="account-row__body">
      <p
        :id="titleId"
        class="account-row__title"
      >
        <slot name="title" />
      </p>
      <p class="account-row__meta">
        <slot name="meta" />
      </p>
      <ul class="account-row__tags">
        <slot name="tags" />
      </ul>
      <slot />
    </div>
    <GiftRibbon
      v-if="placedAt"
      :placed-at="placedAt"
      corner="right"
    />
  </li>
</template>

<style scoped>
.account-row {
  position: relative;
  overflow: hidden;
  display: grid;
  grid-template-columns: 4.5rem minmax(0, 1fr);
  gap: 1rem;
  padding: 1rem;
}

.account-row__art {
  display: grid;
  place-items: end center;
  align-self: start;
  height: 4.5rem;
  padding: 0.375rem;
  background:
    linear-gradient(to top, var(--color-text-muted) 0 0.5rem, transparent 0.5rem),
    var(--color-panel-raised);
  border: var(--unit) solid var(--color-ink);
}

.account-row__art :deep(img) {
  align-self: center;
  width: 3rem;
  height: 3rem;
  background: var(--color-text-muted);
  outline: var(--unit) solid var(--color-ink);
}

.account-row__body {
  display: grid;
  align-content: start;
  gap: 0.5rem;
  min-width: 0;
}

.account-row__title {
  padding-inline-end: 2.5rem;
  font-weight: 700;
  overflow-wrap: anywhere;
}

.account-row__meta {
  min-height: 1.55em;
  color: var(--color-text-soft);
  overflow-wrap: anywhere;
}

.account-row__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 1rem;
  min-height: 1.55em;
  margin: 0;
  padding: 0;
  list-style: none;
}

@media (width < 30rem) {
  .account-row {
    gap: 0.75rem;
    padding: 0.75rem;
  }
}
</style>
