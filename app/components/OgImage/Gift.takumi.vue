<script setup lang="ts">
import type { Gift } from '#shared/types/gift'
import { GIFT_ID_PATTERN } from '#shared/types/gift'
import { giftCard } from '#shared/utils/art/share-card'
import { artRenderer, siteTheme } from '#shared/utils/art/style'
import { WORDMARK } from '#shared/utils/wordmark'

const { id = '' } = defineProps<{
  id?: string
}>()

const { colors, fonts, tag: paper } = siteTheme
const base = useGiftApiBase()
const text = useGiftText()
let gift: Gift | null = null
if (GIFT_ID_PATTERN.test(id)) {
  gift = await $fetch<Gift>(`${base}/gifts/${id}`).catch(() => null)
}

const line = gift ? text.tagLine(gift) : ''
const card = gift ? giftCard(gift, line) : null
const u = card?.unit ?? 6
const santa = artRenderer.santaImage()
const outline = [`${u}px 0`, `-${u}px 0`, `0 ${u}px`, `0 -${u}px`].map(offset => `drop-shadow(${offset} 0 ${colors.ink})`).join(' ')
const handle = { fontFamily: fonts.body, fontWeight: 700, lineHeight: 1.1, whiteSpace: 'nowrap' }
</script>

<template>
  <div
    class="w-full h-full flex"
    :style="{ position: 'relative', backgroundColor: colors.page, color: colors.ink }"
  >
    <template v-if="gift && card">
      <svg
        :width="card.night.width * u"
        :height="card.night.height * u"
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
        v-if="card.hanger"
        :style="{ position: 'absolute', left: `${card.hanger.x}px`, top: 0, width: `${u}px`, height: `${card.hanger.height}px`, backgroundColor: colors.accent }"
      />
      <div
        class="flex flex-col justify-center"
        :style="{ position: 'absolute', left: `${card.tag.x}px`, top: `${card.tag.middle - 315}px`, width: `${card.tag.width}px`, height: '630px' }"
      >
        <div :style="{ display: 'flex', filter: outline }">
          <div
            class="flex flex-col"
            :style="{
              position: 'relative',
              width: '100%',
              padding: `${u * 5}px ${card.tag.padEnd}px ${u * 6}px ${card.tag.padStart}px`,
              backgroundColor: colors.paper,
              clipPath: paper.clip('left', `${u}px`),
            }"
          >
            <div
              :style="{ position: 'absolute', left: `${(paper.notch + 2) * u}px`, top: `calc(50% - ${u * 2}px)`, width: `${u * 4}px`, height: `${u * 4}px`, backgroundColor: colors.page, boxShadow: `0 0 0 ${u}px ${colors['paper-line']}` }"
            />
            <div :style="{ fontFamily: fonts.label, fontSize: `${card.label}px`, lineHeight: 1 }">
              To
            </div>
            <div
              class="flex flex-col"
              :style="{ marginTop: '6px' }"
            >
              <div
                v-for="part in card.to.lines"
                :key="part"
                :style="{ ...handle, fontSize: `${card.to.size}px` }"
              >
                {{ part }}
              </div>
            </div>
            <div :style="{ fontFamily: fonts.label, fontSize: `${card.label}px`, lineHeight: 1, marginTop: '24px' }">
              From
            </div>
            <div
              v-if="!card.from"
              class="flex items-center"
              :style="{ marginTop: '6px' }"
            >
              <svg
                :width="santa.width * card.santaScale"
                :height="santa.height * card.santaScale"
                :viewBox="`0 0 ${santa.width} ${santa.height}`"
                shape-rendering="crispEdges"
              >
                <path
                  v-for="path in santa.paths"
                  :key="path.color"
                  :fill="path.color"
                  :d="path.d"
                />
              </svg>
              <div :style="{ ...handle, fontSize: `${card.label}px`, marginLeft: '12px' }">
                Santa
              </div>
            </div>
            <div
              v-else
              class="flex flex-col"
              :style="{ marginTop: '6px' }"
            >
              <div
                v-for="part in card.from.lines"
                :key="part"
                :style="{ ...handle, fontSize: `${card.from.size}px` }"
              >
                {{ part }}
              </div>
            </div>
            <div :style="{ fontFamily: fonts.body, fontSize: `${card.line}px`, lineHeight: 1.3, marginTop: '24px', textWrap: 'balance', overflowWrap: 'anywhere' }">
              {{ line }}
            </div>
          </div>
        </div>
      </div>
      <div
        :style="{ position: 'absolute', left: `${card.string.x}px`, top: `${card.string.y}px`, width: `${card.string.width}px`, height: `${u}px`, backgroundColor: colors.accent }"
      />
      <svg
        :width="card.gift.image.width * card.gift.scale"
        :height="card.gift.image.height * card.gift.scale"
        :viewBox="`0 0 ${card.gift.image.width} ${card.gift.image.height}`"
        shape-rendering="crispEdges"
        :style="{ position: 'absolute', left: `${card.gift.x}px`, top: `${card.gift.y}px` }"
      >
        <path
          v-for="path in card.gift.image.paths"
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
        A gift under the tree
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
