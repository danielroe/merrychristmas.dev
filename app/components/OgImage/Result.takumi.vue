<script setup lang="ts">
import type { ResultCard } from '#shared/utils/result-card'
import { RESULT_CARD_TOKEN } from '#shared/utils/result-card'
import { resultCard } from '#shared/utils/art/share-card'
import { siteTheme } from '#shared/utils/art/style'
import { WORDMARK } from '#shared/utils/wordmark'

const { card = '' } = defineProps<{
  card?: string
}>()

const { colors, fonts } = siteTheme
const scene = resultCard(card)
const found = RESULT_CARD_TOKEN.test(card)
  ? await $fetch<ResultCard>(`/api/cards/${encodeURIComponent(card)}`).catch(() => null)
  : null
const count = (n: number) => n.toLocaleString('en-GB')
/** The people's count at a size that keeps it on one line, however large the scan was. */
const peopleSize = found ? Math.min(140, Math.floor(1064 / count(found.people).length)) : 0
</script>

<template>
  <div
    class="w-full h-full flex"
    :style="{ position: 'relative', backgroundColor: colors.page, color: colors.text }"
  >
    <svg
      :width="scene.scene.width * scene.unit"
      :height="scene.scene.height * scene.unit"
      :viewBox="`0 0 ${scene.scene.width} ${scene.scene.height}`"
      shape-rendering="crispEdges"
      :style="{ position: 'absolute', left: 0, top: 0 }"
    >
      <path
        v-for="path in scene.scene.paths"
        :key="path.color"
        :fill="path.color"
        :d="path.d"
      />
    </svg>
    <div
      v-if="found"
      class="flex flex-col"
      :style="{ position: 'absolute', left: '64px', top: '60px', width: '660px' }"
    >
      <div :style="{ fontFamily: fonts.display, fontSize: `${peopleSize}px`, lineHeight: 0.85 }">
        {{ count(found.people) }}
      </div>
      <div :style="{ fontFamily: fonts.display, fontSize: '42px', lineHeight: 1.05, marginTop: '4px', overflowWrap: 'anywhere' }">
        people behind {{ found.repo ?? 'my dependencies' }}
      </div>
      <div
        class="flex"
        :style="{ marginTop: '18px', gap: '56px' }"
      >
        <div>
          <div :style="{ fontFamily: fonts.label, fontSize: '44px', lineHeight: 1 }">
            {{ count(found.packages) }}
          </div>
          <div :style="{ fontFamily: fonts.body, fontSize: '22px', lineHeight: 1.2, color: colors['text-soft'] }">
            packages
          </div>
        </div>
        <div>
          <div :style="{ fontFamily: fonts.label, fontSize: '44px', lineHeight: 1, color: colors['accent-strong'] }">
            {{ count(found.thanked) }}
          </div>
          <div :style="{ fontFamily: fonts.body, fontSize: '22px', lineHeight: 1.2, color: colors['text-soft'] }">
            thanked this Christmas
          </div>
        </div>
      </div>
      <div
        v-if="found.login"
        :style="{ fontFamily: fonts.body, fontWeight: 700, fontSize: '30px', lineHeight: 1.2, marginTop: '14px' }"
      >
        {{ found.login }}
      </div>
      <div
        v-if="found.thankedLogins.length > 0"
        :style="{ fontFamily: fonts.body, fontSize: '22px', lineHeight: 1.3, color: colors['text-soft'], marginTop: '8px', overflowWrap: 'anywhere' }"
      >
        Thanks to {{ found.thankedLogins.join(', ') }}
      </div>
    </div>
    <div
      v-else
      class="flex flex-col justify-center"
      :style="{ position: 'absolute', inset: 0, padding: '0 96px' }"
    >
      <div :style="{ fontFamily: fonts.display, fontSize: '96px', lineHeight: 1 }">
        The people behind the dependencies
      </div>
      <div :style="{ fontFamily: fonts.body, fontSize: '40px', marginTop: '24px', color: colors['text-soft'] }">
        A dependency scan on merrychristmas.dev.
      </div>
    </div>
    <div
      :style="{ position: 'absolute', right: '36px', top: '30px', fontFamily: fonts.wordmark, fontSize: '40px', lineHeight: 1 }"
    >
      {{ WORDMARK.name }}<span :style="{ color: colors.accent }">{{ WORDMARK.domain }}</span>
    </div>
  </div>
</template>
