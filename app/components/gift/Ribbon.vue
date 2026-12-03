<script setup lang="ts">
const { placedAt, corner = 'left' } = defineProps<{
  placedAt: string
  /** The top corner of the positioned ancestor that the ribbon crosses. */
  corner?: 'left' | 'right'
}>()

const text = useGiftText()
</script>

<template>
  <time
    class="gift-ribbon"
    :class="`gift-ribbon--${corner}`"
    :datetime="placedAt"
  >
    <span aria-hidden="true">{{ text.placedDay(placedAt) }}</span>
    <span class="visually-hidden">Placed on {{ text.placedOn(placedAt) }}</span>
  </time>
</template>

<style scoped>
.gift-ribbon {
  position: absolute;
  z-index: 1;
  top: 1.75em;
  width: 7em;
  padding: 0.0625em 0;
  border-block: var(--unit) solid var(--color-accent);
  background: var(--color-alert);
  box-shadow: 0 var(--unit) 0 var(--color-ink), 0 calc(var(--unit) * -1) 0 var(--color-ink);
  color: var(--color-text);
  font-family: var(--font-label);
  font-size: var(--ribbon-size, 1.125rem);
  line-height: 1.1;
  text-align: center;
  pointer-events: none;
}

.gift-ribbon--left {
  left: 1.75em;
  translate: -50% -50%;
  rotate: -45deg;
}

.gift-ribbon--right {
  right: 1.75em;
  translate: 50% -50%;
  rotate: 45deg;
}
</style>
