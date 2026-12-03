<script setup lang="ts">
import type { FunctionalComponent } from 'vue'

const { snow = false } = defineProps<{
  /** Lays the footer over the snow at the bottom of the tree, in windows wide and tall enough for it to clear the tree's panels. */
  snow?: boolean
}>()

const HEART_WIDTH = 9
const HEART_ROWS = [
  '.oo...oo.',
  'offo.offo',
  'ohffofffo',
  'offfffffo',
  '.offfffo.',
  '..offfo..',
  '...ofo...',
  '....o....',
]

const FLAKE_ROWS = [
  '..o..',
  'o.o.o',
  '.ooo.',
  'o.o.o',
  '..o..',
]

function cells(rows: string[], mark: string) {
  return rows.flatMap((row, y) => [...row].flatMap((cell, x) => cell === mark ? [`M${x} ${y}h1v1h-1z`] : [])).join('')
}

const heart = { outline: cells(HEART_ROWS, 'o'), fill: cells(HEART_ROWS, 'f'), shine: cells(HEART_ROWS, 'h') }
const flake = cells(FLAKE_ROWS, 'o')

const Flake: FunctionalComponent = () => h('svg', {
  'class': 'site-footer__flake',
  'viewBox': `0 0 ${FLAKE_ROWS.length} ${FLAKE_ROWS.length}`,
  'width': FLAKE_ROWS.length * 2,
  'height': FLAKE_ROWS.length * 2,
  'shape-rendering': 'crispEdges',
  'aria-hidden': 'true',
  'focusable': 'false',
}, [h('path', { d: flake })])
</script>

<template>
  <footer
    class="site-footer"
    :class="{ 'site-footer--snow': snow }"
  >
    <ul>
      <li>
        <NuxtLink to="/privacy">
          Privacy
        </NuxtLink>
      </li>
      <li>
        <Flake /><a href="https://github.com/danielroe/merrychristmas.dev">Source</a>
      </li>
      <li>
        <Flake />Made with <svg
          class="site-footer__heart"
          role="img"
          aria-label="love"
          :viewBox="`0 0 ${HEART_WIDTH} ${HEART_ROWS.length}`"
          :width="HEART_WIDTH * 2"
          :height="HEART_ROWS.length * 2"
          shape-rendering="crispEdges"
        ><path
          class="site-footer__heart-outline"
          :d="heart.outline"
        /><path
          class="site-footer__heart-fill"
          :d="heart.fill"
        /><path
          class="site-footer__heart-shine"
          :d="heart.shine"
        /></svg> by <a href="https://github.com/danielroe">@danielroe</a><span class="site-footer__coauthor"> and <a href="https://github.com/trueberryless">@trueberryless</a></span>
      </li>
      <li>
        <Flake />Hosted on <a href="https://vercel.com">Vercel</a>
      </li>
    </ul>
  </footer>
</template>

<style scoped>
.site-footer {
  position: relative;
  padding: calc(var(--unit) * 6) 1rem 1rem;
  background: var(--color-ink);
  color: var(--color-text-muted);
  font-size: 0.9375rem;
}

.site-footer::before {
  content: '';
  position: absolute;
  inset: 0 0 auto;
  height: calc(var(--unit) * 3);
  background:
    linear-gradient(var(--color-text-muted) 0 0) 0 100% / 100% var(--unit) no-repeat,
    repeating-linear-gradient(90deg, transparent 0 calc(var(--unit) * 2), var(--color-text-muted) 0 calc(var(--unit) * 8), transparent 0 calc(var(--unit) * 12)) 0 var(--unit) / 100% var(--unit) no-repeat,
    repeating-linear-gradient(90deg, transparent 0 calc(var(--unit) * 4), var(--color-text-soft) 0 calc(var(--unit) * 6), transparent 0 calc(var(--unit) * 12)) 0 0 / 100% var(--unit) no-repeat;
}

.site-footer ul {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 0 1.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.site-footer li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 0.375em;
  min-height: 3rem;
}

.site-footer a {
  color: var(--color-text-soft);
}

.site-footer a:hover {
  color: var(--color-accent-strong);
}

/* Its words and link sit in the line like the ones before them, with the same gaps. */
.site-footer__coauthor {
  display: contents;
}

.site-footer__heart {
  flex: none;
  image-rendering: pixelated;
}

.site-footer__heart-outline {
  fill: var(--color-paper);
}

.site-footer__heart-fill {
  fill: var(--color-alert);
}

.site-footer__heart-shine {
  fill: var(--color-text);
}

.site-footer :deep(.site-footer__flake) {
  display: none;
  flex: none;
  fill: var(--color-text-muted);
  image-rendering: pixelated;
}

@media (width >= 48rem) {
  .site-footer {
    padding-block: calc(var(--unit) * 3) 0;
  }

  .site-footer ul {
    column-gap: 1.5rem;
  }

  .site-footer :deep(.site-footer__flake) {
    display: block;
    margin-inline-end: 1.125rem;
  }
}

@media (width >= 80rem) and (height >= 40rem) {
  .site-footer--snow {
    --drift: polygon(
      0 100%, 0 calc(var(--unit) * 6), var(--unit) calc(var(--unit) * 6), var(--unit) calc(var(--unit) * 4),
      calc(var(--unit) * 3) calc(var(--unit) * 4), calc(var(--unit) * 3) calc(var(--unit) * 2), calc(var(--unit) * 6) calc(var(--unit) * 2), calc(var(--unit) * 6) var(--unit),
      calc(var(--unit) * 10) var(--unit), calc(var(--unit) * 10) 0, calc(100% - var(--unit) * 10) 0, calc(100% - var(--unit) * 10) var(--unit),
      calc(100% - var(--unit) * 6) var(--unit), calc(100% - var(--unit) * 6) calc(var(--unit) * 2), calc(100% - var(--unit) * 3) calc(var(--unit) * 2), calc(100% - var(--unit) * 3) calc(var(--unit) * 4),
      calc(100% - var(--unit)) calc(var(--unit) * 4), calc(100% - var(--unit)) calc(var(--unit) * 6), 100% calc(var(--unit) * 6), 100% 100%
    );

    position: absolute;
    z-index: 2;
    bottom: 0;
    left: 50%;
    translate: -50% 0;
    isolation: isolate;
    width: max-content;
    max-width: calc(100% - 42rem);
    padding: calc(var(--unit) * 3) 1.5rem var(--unit);
    background: none;
    color: var(--color-snow-ink-soft);
    font-size: 0.875rem;
    pointer-events: none;
  }

  .site-footer--snow ul {
    column-gap: 0.75rem;
  }

  .site-footer--snow li {
    min-height: 2.5rem;
  }

  /* The second credit fits on the snow, between the tree's panels, only in wider windows. */
  @media (width < 84rem) {
    .site-footer--snow .site-footer__coauthor {
      display: none;
    }
  }

  .site-footer--snow :deep(.site-footer__flake) {
    margin-inline-end: 0.4375rem;
  }

  .site-footer--snow::before,
  .site-footer--snow::after {
    content: '';
    position: absolute;
    z-index: -1;
    inset: 0;
    height: auto;
    clip-path: var(--drift);
  }

  .site-footer--snow::before {
    background: var(--color-snow-lip);
  }

  .site-footer--snow::after {
    top: var(--unit);
    background: var(--color-snow);
  }

  .site-footer--snow a {
    color: var(--color-snow-ink);
    pointer-events: auto;
  }

  .site-footer--snow a:hover {
    color: var(--color-alert);
  }

  .site-footer--snow a:focus-visible {
    outline-color: var(--color-ink);
  }

  .site-footer--snow :deep(.site-footer__flake) {
    fill: var(--color-snow-deep);
  }

  .site-footer--snow .site-footer__heart-outline {
    fill: var(--color-ink);
  }

  .site-footer--snow .site-footer__heart-shine {
    fill: var(--color-snow-lip);
  }
}
</style>
