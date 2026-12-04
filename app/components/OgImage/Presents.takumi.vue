<script setup lang="ts">
import type { SenderPresents } from '#shared/types/gift'
import { isGitHubLogin } from '#shared/utils/account/validation'
import { presentsCard } from '#shared/utils/art/share-card'
import { siteTheme } from '#shared/utils/art/style'
import { senderGiftsLine } from '#shared/utils/share'
import { WORDMARK } from '#shared/utils/wordmark'

const { login = '' } = defineProps<{
  login?: string
}>()

const { colors, fonts } = siteTheme
const base = useGiftApiBase()
let found: SenderPresents | null = null
if (isGitHubLogin(login)) {
  found = await $fetch<SenderPresents>(`${base}/senders/${login}`).catch(() => null)
}

// Someone who has only hung ornaments gets a pile of those instead.
const card = found
  ? found.presents.length
    ? presentsCard(found.sender.login, found.presents.map(present => present.id))
    : presentsCard(found.sender.login, found.ornaments.map(ornament => ornament.id), 'ornament')
  : null
const label = found?.total === 0 ? 'Ornaments from' : 'Presents from'
const line = found ? `${senderGiftsLine(found.total, found.ornamentTotal).replace(/^has (put|hung) /, '')} for the people behind open source` : ''
</script>

<template>
  <div
    class="w-full h-full flex"
    :style="{ position: 'relative', backgroundColor: colors.page, color: colors.text }"
  >
    <template v-if="found && card">
      <svg
        :width="card.night.width * card.unit"
        :height="card.night.height * card.unit"
        :viewBox="`0 0 ${card.night.width} ${card.night.height}`"
        shape-rendering="crispEdges"
        :style="{ position: 'absolute', left: 0, top: 0 }"
      >
        <path
          v-for="path in card.night.paths"
          :key="path.color"
          :fill="path.color"
          :d="path.d"
        />
      </svg>
      <div
        class="flex flex-col"
        :style="{ position: 'absolute', left: `${card.text.x}px`, top: `${card.text.y}px`, width: `${card.text.width}px` }"
      >
        <div :style="{ fontFamily: fonts.label, fontSize: `${card.label}px`, lineHeight: 1, color: colors['text-soft'] }">
          {{ label }}
        </div>
        <div
          class="flex flex-col"
          :style="{ marginTop: '12px' }"
        >
          <div
            v-for="part in card.login.lines"
            :key="part"
            :style="{ fontFamily: fonts.body, fontWeight: 700, fontSize: `${card.login.size}px`, lineHeight: 1.1, whiteSpace: 'nowrap' }"
          >
            {{ part }}
          </div>
        </div>
        <div :style="{ fontFamily: fonts.body, fontSize: `${card.line}px`, lineHeight: 1.3, marginTop: '24px', textWrap: 'balance', color: colors['text-soft'] }">
          {{ line }}
        </div>
      </div>
      <svg
        v-for="present in card.presents"
        :key="present.id"
        :width="present.image.width * present.scale"
        :height="present.image.height * present.scale"
        :viewBox="`0 0 ${present.image.width} ${present.image.height}`"
        shape-rendering="crispEdges"
        :style="{ position: 'absolute', left: `${present.x}px`, top: `${present.y}px` }"
      >
        <path
          v-for="path in present.image.paths"
          :key="path.color"
          :fill="path.color"
          :d="path.d"
        />
      </svg>
    </template>
    <div
      v-else
      class="flex flex-col justify-center"
      :style="{ position: 'absolute', inset: 0, padding: '0 96px', color: colors.text }"
    >
      <div :style="{ fontFamily: fonts.display, fontSize: '96px', lineHeight: 1 }">
        Presents under the tree
      </div>
      <div :style="{ fontFamily: fonts.body, fontSize: '40px', marginTop: '24px', color: colors['text-soft'] }">
        A thank-you to the people behind open source.
      </div>
    </div>
    <div
      :style="{ position: 'absolute', right: '36px', top: '30px', fontFamily: fonts.wordmark, fontSize: '40px', lineHeight: 1, color: colors.text }"
    >
      {{ WORDMARK.name }}<span :style="{ color: colors.accent }">{{ WORDMARK.domain }}</span>
    </div>
  </div>
</template>
