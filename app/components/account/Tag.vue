<script setup lang="ts">
defineProps<{
  tone?: 'waiting' | 'new'
}>()
</script>

<template>
  <li
    class="account-tag"
    :class="tone && `account-tag--${tone}`"
  >
    <slot />
  </li>
</template>

<style scoped>
.account-tag {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  color: var(--color-text-soft);
  font-size: 0.8125rem;
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  overflow-wrap: anywhere;
}

.account-tag::before {
  content: '';
  flex: none;
  width: calc(var(--unit) * 2);
  height: calc(var(--unit) * 2);
  background: currentColor;
}

.account-tag--waiting {
  color: var(--color-accent-strong);
}

.account-tag--new {
  color: var(--color-text);
}

.account-tag--new::before {
  background: var(--color-alert);
}
</style>
