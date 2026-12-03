<script setup lang="ts">
import type { Gift } from '#shared/types/gift'
import { giftDescription } from '#shared/utils/art/description'
import { artRenderer } from '#shared/utils/art/style'

const { gift, headingLevel } = defineProps<{
  gift: Gift
  /** Level of the tag's visually hidden title, which names the gift for the controls beside it. */
  headingLevel?: 1 | 2 | 3
}>()

const text = useGiftText()

const size = computed(() => artRenderer.giftSize(giftDescription(gift.id, gift.kind)))
</script>

<template>
  <li class="gift-card">
    <div
      class="gift-card__art"
      :class="`gift-card__art--${gift.kind}`"
    >
      <GiftRibbon :placed-at="gift.placedAt" />
      <div class="gift-card__hang">
        <TreeSprite
          :id="gift.id"
          :kind="gift.kind"
          :scale="3"
          class="gift-card__sprite"
          :style="{ '--w': size.width, '--h': size.height }"
        />
      </div>
    </div>
    <div class="gift-card__body">
      <TreeTag
        :gift="gift"
        :heading-level="headingLevel"
      />
      <p class="gift-card__meta gift-card__links">
        <NuxtLink
          class="button gift-card__link"
          :to="`/gift/${gift.id}`"
          :aria-label="`View it: ${text.title(gift)}`"
        >
          View it
        </NuxtLink>
        <NuxtLink
          class="button gift-card__link"
          :to="{ path: '/', query: { gift: gift.id } }"
          :aria-label="`Show it on the tree: ${text.title(gift)}`"
        >
          Show it on the tree
        </NuxtLink>
        <slot name="actions" />
      </p>
      <slot />
    </div>
  </li>
</template>

<style scoped>
.gift-card {
  display: grid;
  grid-template-columns: clamp(6rem, 36%, 9rem) minmax(0, 1fr);
  align-items: start;
  column-gap: 1.25rem;
  min-width: 0;
}

.gift-card__art {
  container-type: size;
  position: relative;
  overflow: hidden;
  display: grid;
  place-items: end center;
  aspect-ratio: 1;
  padding-bottom: 13%;
  background:
    linear-gradient(to top, var(--color-text-soft) 0 12%, var(--color-text-muted) 12% 15%, transparent 15%),
    var(--color-panel-raised);
  border: var(--unit) solid var(--color-ink);
}

.gift-card__art--ornament {
  place-items: start center;
  padding-bottom: 0;
  background:
    linear-gradient(to bottom, var(--color-text-soft) 0 3%, var(--color-pine) 3% 10%, var(--color-pine-shade) 10% 13%, transparent 13%),
    var(--color-panel-raised);
}

.gift-card__hang {
  display: grid;
  justify-items: center;
}

.gift-card__art--ornament .gift-card__hang::before {
  content: '';
  width: var(--unit);
  height: 12cqb;
  background: var(--color-accent);
}

.gift-card__sprite {
  --s: max(2px, min(round(down, 80cqi / var(--w), 1px), round(down, 74cqb / var(--h), 1px)));
  width: calc(var(--w) * var(--s));
  height: calc(var(--h) * var(--s));
}

.gift-card__body {
  display: grid;
  gap: 0.5rem;
  min-width: 0;
  --tag-string: 1.25rem;
}

.gift-card__meta {
  font-size: 0.875rem;
  color: var(--color-text-soft);
}

.gift-card__links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  padding-top: 0.25rem;
}

.gift-card__meta a {
  white-space: nowrap;
}

.gift-card__link {
  flex: 1 1 auto;
  padding-inline: 0.75rem;
}

@media (width < 30rem) {
  .gift-card {
    grid-template-columns: minmax(0, 1fr);
    row-gap: 0.75rem;
  }

  .gift-card__art {
    aspect-ratio: auto;
    height: 8rem;
  }

  .gift-card__art--present {
    padding-bottom: 1rem;
  }

  .gift-card__body :deep(.tree-tag__string) {
    display: none;
  }

  .gift-card__body :deep(.tree-tag)::before {
    content: '';
    position: absolute;
    z-index: 1;
    top: -0.75rem;
    left: calc(var(--unit) * 7.5);
    width: var(--unit);
    height: calc(50% + 0.75rem - var(--unit) * 2);
    background: var(--color-accent);
  }
}
</style>
