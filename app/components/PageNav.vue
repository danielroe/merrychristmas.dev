<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'
import type { PagePosition } from '#shared/types/gift'
import type { PageCursor } from '#shared/utils/paging'

const { label, position, linkTo } = defineProps<{
  /** The navigation's accessible name, such as "Pages of presents". */
  label: string
  position: PagePosition
  /** The link to the page a cursor asks for. */
  linkTo: (cursor: PageCursor) => RouteLocationRaw
}>()

const emit = defineEmits<{
  /** A link to another page was followed. */
  navigate: []
}>()

const previous = computed(() => position.previousCursor ? linkTo({ before: position.previousCursor }) : undefined)
const next = computed(() => position.nextCursor ? linkTo({ after: position.nextCursor }) : undefined)
</script>

<template>
  <nav
    v-if="previous || next"
    class="page-nav"
    :aria-label="label"
  >
    <NuxtLink
      v-if="previous"
      class="button"
      :to="previous"
      @click="emit('navigate')"
    >
      Previous page
    </NuxtLink>
    <p class="page-nav__where">
      Page {{ position.page }} of {{ position.pages }}
    </p>
    <NuxtLink
      v-if="next"
      class="button button--primary"
      :to="next"
      @click="emit('navigate')"
    >
      Next page
    </NuxtLink>
  </nav>
</template>

<style scoped>
.page-nav {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 0.75rem;
}

.page-nav .button:first-child {
  justify-self: start;
}

.page-nav__where {
  grid-column: 2;
  color: var(--color-text-soft);
  font-weight: 700;
  white-space: nowrap;
}

.page-nav .button--primary {
  grid-column: 3;
  justify-self: end;
}
</style>
