<script setup lang="ts">
import type { GiftKind } from '#shared/types/gift'
import { describeGiftInWords, giftDescription } from '#shared/utils/art/description'
import { artRenderer } from '#shared/utils/art/style'

const { id, kind, scale = 4, decorative = false } = defineProps<{
  id: string
  kind: GiftKind
  /** Whole-number scale: CSS pixels per world pixel. */
  scale?: number
  /** Hide the image from assistive technology when adjacent text already describes it. */
  decorative?: boolean
}>()

const description = computed(() => giftDescription(id, kind))
const image = computed(() => artRenderer.giftImage(description.value))
const label = computed(() => describeGiftInWords(description.value))
const wholeScale = computed(() => Math.max(1, Math.round(scale)))
</script>

<template>
  <svg
    class="tree-sprite"
    :width="image.width * wholeScale"
    :height="image.height * wholeScale"
    :viewBox="`0 0 ${image.width} ${image.height}`"
    :shape-rendering="image.crisp ? 'crispEdges' : undefined"
    :role="decorative ? undefined : 'img'"
    :aria-label="decorative ? undefined : label"
    :aria-hidden="decorative ? 'true' : undefined"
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
.tree-sprite {
  display: block;
  flex: none;
  max-width: none;
}
</style>
