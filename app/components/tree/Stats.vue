<script setup lang="ts">
import type { TreeStats } from '#shared/types/gift'
import type { StatRow } from '#shared/utils/art/stats'
import { statRows } from '#shared/utils/art/stats'

const { stats, rows: shown, thinned = false } = defineProps<{
  stats: TreeStats | null | undefined
  /** Rows drawn before hydration from the last visit, instead of `stats`. */
  rows?: StatRow[] | null
  /** Whether the tree's far view is leaving some gifts out. */
  thinned?: boolean
}>()

const copy = useTreeCopy()
const locale = useTreeLocale()
const rows = computed(() => shown ?? statRows(stats, locale.value, 'en-GB'))
const note = useTemplateRef<HTMLElement>('note')

/** `note` is the tab on the panel's top edge that says to zoom in, laid out whether shown or not. */
defineExpose({ note })
</script>

<template>
  <div class="tree-stats-plate frame">
    <dl
      class="tree-stats"
      :aria-busy="stats ? undefined : 'true'"
    >
      <div
        v-for="row in rows"
        :key="row.icon"
        class="tree-stats__row"
        :class="`tree-stats__row--${row.icon}`"
      >
        <dt>
          <TreeStatIcon
            :icon="row.icon"
            :scale="row.icon === 'light' ? 3 : 2"
          />
          <span class="visually-hidden">{{ copy.statTerms[row.icon] }}</span>
        </dt>
        <dd>
          <span class="tree-stats__value">{{ row.value }}</span>{{ ' ' }}<span class="tree-stats__label">{{ row.shortLabel }}<span
            v-if="row.qualifier"
            class="tree-stats__qualifier"
          >{{ ' ' }}{{ row.qualifier }}</span></span>
        </dd>
      </div>
    </dl>
    <p
      ref="note"
      class="tree-stats__more"
      :class="{ 'tree-stats__more--off': !thinned }"
    >
      {{ copy.thinned }}
    </p>
  </div>
</template>

<style scoped>
.tree-stats-plate {
  padding: 0.625rem 1rem 0.75rem;
  max-width: 22rem;
}

.tree-stats {
  display: grid;
  gap: 0.375rem;
  margin: 0;
}

.tree-stats__row {
  display: grid;
  grid-template-columns: 2rem 1fr;
  align-items: center;
  column-gap: 0.625rem;
}

.tree-stats dt {
  display: grid;
  place-items: center;
}

.tree-stats dd {
  margin: 0;
  line-height: 1.25;
}

.tree-stats__value {
  font-family: var(--font-label);
  font-size: 1.75rem;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.tree-stats__label {
  font-size: 0.9375rem;
  color: var(--color-text-soft);
}

.tree-stats__row--light .tree-stats__value {
  display: block;
  font-size: 3rem;
  color: var(--color-accent-strong);
}

.tree-stats__more {
  position: absolute;
  right: calc(var(--unit) * -2);
  bottom: 100%;
  padding: 0.125rem 0.75rem 0;
  border: calc(var(--unit) * 2) solid transparent;
  border-bottom: 0;
  border-image: var(--border-panel);
  image-rendering: pixelated;
  background: var(--color-panel) padding-box;
  font-size: 0.9375rem;
  font-weight: 700;
  line-height: 1.25;
  white-space: nowrap;
}

.tree-stats__more--off {
  visibility: hidden;
}

@media (width < 40rem) {
  .tree-stats-plate {
    padding: 0.375rem 0.625rem 0.5rem;
    max-width: none;
  }

  .tree-stats {
    grid-template-columns: 1fr 1fr;
    gap: 0.25rem 0.75rem;
  }

  .tree-stats__row {
    grid-template-columns: 1.75rem 1fr;
    align-items: start;
    column-gap: 0.375rem;
  }

  .tree-stats dt {
    min-height: 1.5rem;
  }

  .tree-stats__value,
  .tree-stats__row--light .tree-stats__value {
    display: block;
    font-size: 1.5rem;
  }

  .tree-stats__label {
    display: block;
    font-size: 0.8125rem;
    line-height: 1.2;
  }

  .tree-stats__qualifier {
    display: none;
  }

  .tree-stats__more {
    max-width: 6.5rem;
    padding-inline: 0.5rem;
    font-size: 0.8125rem;
    line-height: 1.15;
    white-space: normal;
  }
}
</style>
