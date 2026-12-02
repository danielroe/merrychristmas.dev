<script setup lang="ts">
import { homeCard } from '#shared/utils/art/share-card'
import { siteTheme } from '#shared/utils/art/style'
import { WORDMARK } from '#shared/utils/wordmark'

const { title = 'Merry Christmas', description = 'To everyone who makes open source' } = defineProps<{
  title?: string
  description?: string
}>()

const { colors, fonts } = siteTheme
const card = homeCard()
</script>

<template>
  <div
    class="w-full h-full flex"
    :style="{ position: 'relative', backgroundColor: colors.page, color: colors.text }"
  >
    <svg
      :width="card.scene.width * card.unit"
      :height="card.scene.height * card.unit"
      :viewBox="`0 0 ${card.scene.width} ${card.scene.height}`"
      shape-rendering="crispEdges"
      :style="{ position: 'absolute', left: 0, top: 0 }"
    >
      <path
        v-for="path in card.scene.paths"
        :key="path.color"
        :fill="path.color"
        :d="path.d"
      />
    </svg>
    <div
      :style="{ position: 'absolute', left: '64px', top: '40px', fontFamily: fonts.wordmark, fontSize: '40px', lineHeight: 1 }"
    >
      {{ WORDMARK.name }}<span :style="{ color: colors.accent }">{{ WORDMARK.domain }}</span>
    </div>
    <div
      class="flex flex-col"
      :style="{ position: 'absolute', left: '64px', top: '176px', width: '640px' }"
    >
      <div :style="{ fontFamily: fonts.display, fontSize: '120px', lineHeight: 0.9 }">
        {{ title }}
      </div>
      <div :style="{ fontFamily: fonts.body, fontSize: '38px', lineHeight: 1.25, marginTop: '32px', color: colors['text-soft'] }">
        {{ description }}
      </div>
    </div>
  </div>
</template>
