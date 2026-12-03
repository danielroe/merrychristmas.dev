<script setup lang="ts">
import type { Gift } from '#shared/types/gift'
import { shareLink } from '#shared/utils/share'

const { gift, headingLevel = 2 } = defineProps<{
  gift: Gift
  headingLevel?: 2 | 3
}>()

const text = useGiftText()
const origin = useRequestURL().origin
const pageUrl = computed(() => new URL(`/gift/${gift.id}`, origin).href)
const links = computed(() => [
  { name: 'Bluesky', href: shareLink(gift, 'bluesky', pageUrl.value) },
  { name: 'X', href: shareLink(gift, 'x', pageUrl.value) },
])
</script>

<template>
  <ShareLinks
    :heading="`Share this ${gift.kind}`"
    :share-title="text.title(gift)"
    :url="pageUrl"
    :links="links"
    :heading-level="headingLevel"
  />
</template>
