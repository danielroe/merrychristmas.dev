<script setup lang="ts">
import type { StatIcon } from '#shared/utils/art/renderer'
import { artRenderer } from '#shared/utils/art/style'

const ICONS: StatIcon[] = ['tree', 'light', 'present', 'ornament']

const images = computed(() => ICONS.map(icon => ({ icon, image: artRenderer.statIcon(icon) })))
</script>

<template>
  <svg
    class="tree-stat-sprites"
    aria-hidden="true"
    focusable="false"
  >
    <defs>
      <g
        v-for="{ icon, image } in images"
        :id="`tree-stat-${icon}`"
        :key="icon"
      >
        <path
          v-for="path in image.paths"
          :key="path.color"
          :fill="path.color"
          :d="path.d"
        />
      </g>
    </defs>
  </svg>
</template>

<style scoped>
.tree-stat-sprites {
  position: absolute;
  width: 0;
  height: 0;
  overflow: hidden;
}
</style>
