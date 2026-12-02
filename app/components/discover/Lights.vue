<script setup lang="ts">
const { bulbs = 24, lit = 0, swags = 3, stagger = false } = defineProps<{
  /** How many bulbs the string has. */
  bulbs?: number
  /** How many of them are lit, from the left. */
  lit?: number
  /** How many times the string dips between its ends. */
  swags?: number
  /** Whether bulbs lit together come on one after another. */
  stagger?: boolean
}>()

/** How far each bulb hangs below the string's ends, in art pixels, so the string droops between them. */
const drops = computed(() => {
  const per = bulbs / swags
  return Array.from({ length: bulbs }, (_, i) => Math.round(Math.sin(Math.PI * (((i + 0.5) % per) / per)) * 5))
})
</script>

<template>
  <div
    class="lights"
    :class="{ 'lights--stagger': stagger }"
    aria-hidden="true"
  >
    <span
      v-for="(drop, i) in drops"
      :key="i"
      class="lights__slot"
      :class="{ 'lights__slot--lit': i < lit }"
      :style="{ '--drop': drop, '--n': i }"
    ><TreeStatIcon icon="light" /></span>
  </div>
</template>

<style scoped>
.lights {
  container-type: inline-size;
  display: flex;
}

.lights__slot {
  --s: 1;
  display: flex;
  flex: 1 1 0;
  justify-content: center;
  min-width: 0;
  height: calc(12px * var(--s));
  padding-top: calc(var(--drop) * 1px * var(--s));
  background: linear-gradient(var(--color-pine), var(--color-pine)) 0 calc((var(--drop) + 3) * 1px * var(--s)) / 100% calc(1px * var(--s)) no-repeat;
}

@container (width < 30rem) {
  .lights__slot {
    --s: 2;
  }

  .lights__slot:nth-child(even) {
    display: none;
  }
}

@container (width >= 30rem) {
  .lights__slot {
    --s: 2;
  }
}

@container (width >= 44rem) {
  .lights__slot {
    --s: 3;
  }
}

.lights__slot :deep(svg) {
  width: calc(9px * var(--s));
  height: calc(7px * var(--s));
  filter: grayscale(1) brightness(0.45);
}

.lights__slot--lit :deep(svg) {
  filter: none;
}

@media (prefers-reduced-motion: no-preference) {
  .lights__slot--lit :deep(svg) {
    animation: bulb-on 300ms steps(3, jump-none) both;
  }

  .lights--stagger .lights__slot--lit :deep(svg) {
    animation-delay: calc(var(--n) * 40ms);
  }
}

@keyframes bulb-on {
  from {
    filter: grayscale(1) brightness(0.45);
  }

  50% {
    filter: brightness(1.5);
  }

  to {
    filter: none;
  }
}
</style>
