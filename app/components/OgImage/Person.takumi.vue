<script setup lang="ts">
import type { PersonGiftPage } from '#shared/types/gift'
import { PERSON_CARD_GIFTS } from '#shared/types/gift'
import { isGitHubLogin } from '#shared/utils/account/validation'
import { personCard } from '#shared/utils/art/share-card'
import { siteTheme } from '#shared/utils/art/style'
import { WORDMARK } from '#shared/utils/wordmark'

const { login = '' } = defineProps<{
  login?: string
}>()

const { colors, fonts, tag: paper } = siteTheme
const base = useGiftApiBase()
let page: PersonGiftPage | null = null
if (isGitHubLogin(login)) {
  page = await $fetch<PersonGiftPage>(`${base}/people/${encodeURIComponent(login)}`, { query: { limit: PERSON_CARD_GIFTS } }).catch(() => null)
}

const card = page ? personCard(page.login, page.items) : null
const u = card?.unit ?? 6
const outline = [`${u}px 0`, `-${u}px 0`, `0 ${u}px`, `0 -${u}px`].map(offset => `drop-shadow(${offset} 0 ${colors.ink})`).join(' ')
const handle = { fontFamily: fonts.body, fontWeight: 700, lineHeight: 1.1, whiteSpace: 'nowrap' }
const count = { fontFamily: fonts.body, fontWeight: 700, lineHeight: 1.1 }
</script>

<template>
  <div
    class="w-full h-full flex"
    :style="{ position: 'relative', backgroundColor: colors.page, color: colors.ink }"
  >
    <template v-if="page && card">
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
        v-for="hanger in card.hangers"
        :key="`hanger-${hanger.x}`"
        :style="{ position: 'absolute', left: `${hanger.x}px`, top: `${hanger.y}px`, width: `${u}px`, height: `${hanger.height}px`, backgroundColor: colors.accent }"
      />
      <div
        v-if="card.garland"
        :style="{ position: 'absolute', left: `${card.garland.x}px`, top: `${card.garland.y}px`, width: `${card.garland.width}px`, height: `${u}px`, backgroundColor: colors.accent }"
      />
      <svg
        v-for="(gift, index) in card.gifts"
        :key="`gift-${index}`"
        :width="gift.image.width * gift.scale"
        :height="gift.image.height * gift.scale"
        :viewBox="`0 0 ${gift.image.width} ${gift.image.height}`"
        shape-rendering="crispEdges"
        :style="{ position: 'absolute', left: `${gift.x}px`, top: `${gift.y}px` }"
      >
        <path
          v-for="path in gift.image.paths"
          :key="path.color"
          :fill="path.color"
          :d="path.d"
        />
      </svg>
      <div
        class="flex flex-col justify-center"
        :style="{ position: 'absolute', left: `${card.tag.x}px`, top: `${card.tag.middle - card.tag.height / 2}px`, width: `${card.tag.width}px`, height: `${card.tag.height}px` }"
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
            <div
              class="flex"
              :style="{ marginTop: '34px', gap: '40px' }"
            >
              <div class="flex flex-col">
                <div :style="{ fontFamily: fonts.label, fontSize: `${card.label}px`, lineHeight: 1 }">
                  Presents
                </div>
                <div :style="{ ...count, fontSize: `${card.count}px`, marginTop: '8px' }">
                  {{ page.summary.presents }}
                </div>
              </div>
              <div class="flex flex-col">
                <div :style="{ fontFamily: fonts.label, fontSize: `${card.label}px`, lineHeight: 1 }">
                  Ornaments
                </div>
                <div :style="{ ...count, fontSize: `${card.count}px`, marginTop: '8px' }">
                  {{ page.summary.ornaments }}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </template>
    <div
      v-else
      class="flex flex-col justify-center"
      :style="{ position: 'absolute', inset: 0, padding: '0 96px', color: colors.text }"
    >
      <div :style="{ fontFamily: fonts.display, fontSize: '96px', lineHeight: 1 }">
        Gifts under the tree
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
