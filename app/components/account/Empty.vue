<script setup lang="ts">
const copy = useTreeCopy()
</script>

<template>
  <div class="account-empty frame">
    <div
      class="account-empty__scene"
      aria-hidden="true"
    >
      <TreeStatIcon
        icon="tree"
        :scale="5"
        class="account-empty__tree"
      />
    </div>
    <div class="account-empty__body">
      <p class="account-empty__title">
        Nothing to place yet
      </p>
      <p>Sponsor a dev whose work you use, and their present waits here.</p>
      <p>
        <NuxtLink
          to="/discover"
          class="button button--primary"
        >
          {{ copy.findDev }}
        </NuxtLink>
      </p>
    </div>
  </div>
</template>

<style scoped>
.account-empty {
  display: grid;
  grid-template-columns: 9rem minmax(0, 1fr);
  align-items: center;
  gap: 1.25rem;
  max-width: 40rem;
  padding: 1rem;
}

.account-empty__scene {
  --drift: polygon(
    0 100%, 0 calc(var(--unit) * 5), calc(var(--unit) * 4) calc(var(--unit) * 5), calc(var(--unit) * 4) calc(var(--unit) * 3),
    calc(var(--unit) * 9) calc(var(--unit) * 3), calc(var(--unit) * 9) var(--unit), calc(var(--unit) * 14) var(--unit), calc(var(--unit) * 14) 0,
    calc(100% - var(--unit) * 14) 0, calc(100% - var(--unit) * 14) var(--unit), calc(100% - var(--unit) * 9) var(--unit), calc(100% - var(--unit) * 9) calc(var(--unit) * 3),
    calc(100% - var(--unit) * 4) calc(var(--unit) * 3), calc(100% - var(--unit) * 4) calc(var(--unit) * 5), 100% calc(var(--unit) * 5), 100% 100%
  );

  position: relative;
  display: grid;
  place-items: end center;
  height: 7.5rem;
  background: var(--color-page);
  border: var(--unit) solid var(--color-ink);
  overflow: hidden;
}

.account-empty__scene::before,
.account-empty__scene::after {
  content: '';
  position: absolute;
  inset: auto 0 0;
  height: calc(var(--unit) * 9);
  clip-path: var(--drift);
}

.account-empty__scene::before {
  background: var(--color-snow-lip);
}

.account-empty__scene::after {
  height: calc(var(--unit) * 8);
  background: var(--color-snow);
}

.account-empty__tree {
  position: relative;
  z-index: 1;
  margin-bottom: calc(var(--unit) * 5);
  image-rendering: pixelated;
}

.account-empty__body {
  display: grid;
  gap: 0.5rem;
  justify-items: start;
}

.account-empty__body p:not(.account-empty__title) {
  color: var(--color-text-soft);
}

.account-empty__title {
  font-family: var(--font-display);
  font-size: 1.75rem;
  line-height: 1;
  color: var(--color-text);
}

@media (width < 30rem) {
  .account-empty {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
