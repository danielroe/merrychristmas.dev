<template>
  <li
    class="row-skeleton frame"
    aria-hidden="true"
  >
    <div class="row-skeleton__art">
      <span class="row-skeleton__block row-skeleton__avatar" />
    </div>
    <div class="row-skeleton__body">
      <span class="row-skeleton__line"><span
        class="row-skeleton__block"
        style="width: 9rem"
      /></span>
      <span class="row-skeleton__line"><span
        class="row-skeleton__block"
        style="width: 11rem"
      /></span>
      <span class="row-skeleton__actions"><span
        class="row-skeleton__block"
        style="width: 10rem"
      /><span
        class="row-skeleton__block row-skeleton__button"
        style="width: 12rem"
      /></span>
    </div>
  </li>
</template>

<style scoped>
.row-skeleton {
  display: grid;
  grid-template-columns: 4.5rem minmax(0, 1fr);
  gap: 1rem;
  padding: 1rem;
}

.row-skeleton__art {
  display: grid;
  place-items: center;
  height: 4.5rem;
  background: var(--color-panel-raised);
  border: var(--unit) solid var(--color-ink);
}

.row-skeleton__body {
  display: grid;
  align-content: start;
  gap: 0.5rem;
  min-width: 0;
}

.row-skeleton__line {
  display: flex;
  align-items: center;
  height: 1.55em;
}

.row-skeleton__tags,
.row-skeleton__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.375rem 1rem;
  min-height: 1.75rem;
}

.row-skeleton__actions {
  min-height: 2.75rem;
}

.row-skeleton__block {
  display: block;
  max-width: 100%;
  height: calc(var(--unit) * 4);
  background: var(--color-panel-raised);
  animation: row-skeleton-blink 1.2s steps(2, jump-none) infinite alternate;
}

.row-skeleton__tags .row-skeleton__block {
  height: 1.75rem;
}

.row-skeleton__avatar {
  width: 3rem;
  height: 3rem;
  background: var(--color-line);
}

.row-skeleton__button {
  height: 2.75rem;
}

@media (width < 30rem) {
  .row-skeleton {
    gap: 0.75rem;
    padding: 0.75rem;
  }
}

@keyframes row-skeleton-blink {
  to {
    background: var(--color-line);
  }
}

@media (prefers-reduced-motion: reduce) {
  .row-skeleton__block {
    animation: none;
  }
}
</style>
