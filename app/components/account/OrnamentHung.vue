<script setup lang="ts">
import type { Gift } from '#shared/types/gift'

const { giftId, to } = defineProps<{
  /** Public ID of the ornament just hung. */
  giftId: string
  /** The recipient's login, which names them before their gift has loaded. */
  to: string
}>()

const heading = useTemplateRef('heading')
const { load } = useGiftLookup()
const gift = shallowRef<Gift | null>(null)

onMounted(async () => {
  await nextTick()
  heading.value?.focus()
  gift.value = await load(giftId).catch(() => null)
})
</script>

<template>
  <div class="ornament-hung">
    <h3
      ref="heading"
      class="ornament-hung__title"
      tabindex="-1"
    >
      Your ornament for {{ to }} is on the tree.
    </h3>
    <TreeTag
      v-if="gift"
      :gift="gift"
      :titled="false"
    />
    <p class="ornament-hung__actions">
      <NuxtLink
        class="button button--primary"
        :to="{ path: '/', query: { gift: giftId } }"
      >
        Show it on the tree
      </NuxtLink>
      <NuxtLink
        class="button"
        :to="`/gift/${giftId}`"
      >
        View its page
      </NuxtLink>
    </p>
    <GiftShare
      v-if="gift"
      :gift="gift"
      :heading-level="3"
    />
  </div>
</template>

<style scoped>
.ornament-hung {
  display: grid;
  gap: 0.75rem;
  margin-top: 0.25rem;
  padding: 1rem;
  background: var(--color-panel-raised);
  border: 2px solid var(--color-line);
}

.ornament-hung__title {
  font-family: var(--font-label);
  font-size: 1.25rem;
  line-height: 1.3;
}

.ornament-hung__title:focus-visible {
  outline-offset: 0.25rem;
}

.ornament-hung__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 0.75rem;
  max-width: none;
}
</style>
