<script setup lang="ts">
import type { StatIcon } from '#shared/utils/art/renderer'
import { artRenderer } from '#shared/utils/art/style'

const { icon, scale = 2 } = defineProps<{
  icon: StatIcon
  /** Whole-number scale: CSS pixels per art pixel. */
  scale?: number
}>()

const image = computed(() => artRenderer.statIcon(icon))
</script>

<template>
  <svg
    class="tree-stat-icon"
    :width="image.width * scale"
    :height="image.height * scale"
    :viewBox="`0 0 ${image.width} ${image.height}`"
    :shape-rendering="image.crisp ? 'crispEdges' : undefined"
    aria-hidden="true"
    focusable="false"
  >
    <path
      v-for="path in image.paths"
      :key="path.color"
      :fill="path.color"
      :d="path.d"
    />
  </svg>
</template>

<style scoped>
.tree-stat-icon {
  display: block;
  flex: none;
  max-width: none;
}
</style>
