<script setup lang="ts">
import type { Gift, GiftParty } from '#shared/types/gift'
import { artRenderer } from '#shared/utils/art/style'
import { avatarSources } from '#shared/utils/avatar'

const { gift, headingLevel, titled = true, allGifts = true, string = 'left' } = defineProps<{
  /** The gift to show. Without one, the tag holds only its slot, for a gift that is gone or could not be read. */
  gift?: Gift
  /** Gives the tag its title, "Present for <login>", as a visually hidden heading of this level instead of text. */
  headingLevel?: 1 | 2 | 3
  /** Whether the tag carries its visually hidden title. Turn it off where the page shows the title itself. */
  titled?: boolean
  /** Whether the tag links to every gift for its recipient. */
  allGifts?: boolean
  /** The side the tag's string leaves from, towards its gift, or `none`. */
  string?: 'left' | 'right' | 'none'
}>()

const text = useGiftText()
const santa = artRenderer.santaImage()

const line = computed(() => gift ? text.tagLine(gift) : null)

function profile(party: GiftParty) {
  return `https://github.com/${encodeURIComponent(party.login)}`
}
</script>

<template>
  <div
    class="tree-tag"
    :class="`tree-tag--${string}`"
  >
    <span
      v-if="string !== 'none'"
      class="tree-tag__string"
      aria-hidden="true"
    />
    <div class="tree-tag__card">
      <div class="tree-tag__paper">
        <span
          class="tree-tag__hole"
          aria-hidden="true"
        />
        <component
          :is="headingLevel ? `h${headingLevel}` : 'p'"
          v-if="gift && titled"
          class="visually-hidden"
        >
          {{ text.title(gift) }}
        </component>
        <dl
          v-if="gift"
          class="tree-tag__parties"
        >
          <div class="tree-tag__party">
            <dt>To</dt>
            <dd>
              <img
                v-bind="avatarSources(gift.to.avatarUrl, 20)"
                alt=""
                width="20"
                height="20"
                loading="lazy"
                decoding="async"
                referrerpolicy="no-referrer"
              >
              <span class="tree-tag__handle">
                <a :href="profile(gift.to)">{{ gift.to.login }}</a>
              </span>
            </dd>
          </div>
          <div class="tree-tag__party">
            <dt>From</dt>
            <dd v-if="gift.anonymous">
              <svg
                class="tree-tag__santa"
                :viewBox="`0 0 ${santa.width} ${santa.height}`"
                :shape-rendering="santa.crisp ? 'crispEdges' : undefined"
                aria-hidden="true"
                focusable="false"
              >
                <path
                  v-for="path in santa.paths"
                  :key="path.color"
                  :fill="path.color"
                  :d="path.d"
                />
              </svg>
              <span class="tree-tag__handle">Santa</span>
            </dd>
            <dd v-else>
              <img
                v-bind="avatarSources(gift.from.avatarUrl, 20)"
                alt=""
                width="20"
                height="20"
                loading="lazy"
                decoding="async"
                referrerpolicy="no-referrer"
              >
              <span class="tree-tag__handle">
                <a :href="profile(gift.from)">{{ gift.from.login }}</a>
              </span>
            </dd>
          </div>
        </dl>
        <p
          v-if="line"
          class="tree-tag__line"
        >
          {{ line }}
        </p>
        <NuxtLink
          v-if="gift && allGifts"
          class="tree-tag__all"
          :to="`/to/${encodeURIComponent(gift.to.login)}`"
        >
          All gifts for {{ gift.to.login }}
        </NuxtLink>
        <slot />
      </div>
    </div>
  </div>
</template>

<style scoped>
.tree-tag {
  --tag-ink: var(--color-ink);
  position: relative;
  min-width: 0;
  color: var(--tag-ink);
}

.tree-tag__card {
  filter:
    drop-shadow(var(--unit) 0 0 var(--tag-ink))
    drop-shadow(calc(var(--unit) * -1) 0 0 var(--tag-ink))
    drop-shadow(0 var(--unit) 0 var(--tag-ink))
    drop-shadow(0 calc(var(--unit) * -1) 0 var(--tag-ink));
}

.tree-tag__paper {
  position: relative;
  display: grid;
  gap: 0.5rem;
  padding: 0.75rem 1rem 0.875rem;
  background: var(--color-paper);
  font-size: 0.9375rem;
  line-height: 1.4;
}

.tree-tag--left .tree-tag__paper,
.tree-tag--none .tree-tag__paper {
  padding-inline-start: calc(var(--tag-notch) + 1.75rem);
  clip-path: var(--clip-tag-left);
}

.tree-tag--right .tree-tag__paper {
  padding-inline-end: calc(var(--tag-notch) + 1.75rem);
  clip-path: var(--clip-tag-right);
}

.tree-tag__hole {
  position: absolute;
  top: calc(50% - var(--unit) * 2);
  width: calc(var(--unit) * 4);
  height: calc(var(--unit) * 4);
  background: var(--color-page);
  box-shadow: 0 0 0 var(--unit) var(--color-paper-line);
}

.tree-tag--left .tree-tag__hole,
.tree-tag--none .tree-tag__hole {
  left: calc(var(--tag-notch) + var(--unit) * 2);
}

.tree-tag--right .tree-tag__hole {
  right: calc(var(--tag-notch) + var(--unit) * 2);
}

.tree-tag__string {
  position: absolute;
  z-index: 1;
  top: calc(50% - var(--unit) / 2);
  height: var(--unit);
  background: var(--color-accent);
  pointer-events: none;
}

.tree-tag--left .tree-tag__string {
  left: calc(var(--tag-string, 1rem) * -1);
  width: calc(var(--tag-string, 1rem) + var(--tag-notch) + var(--unit) * 4);
}

.tree-tag--right .tree-tag__string {
  right: calc(var(--tag-string, 1rem) * -1);
  width: calc(var(--tag-string, 1rem) + var(--tag-notch) + var(--unit) * 4);
}

.tree-tag__handle a {
  color: inherit;
  text-decoration-line: underline;
  text-decoration-thickness: 2px;
  text-underline-offset: 0.2em;
}

.tree-tag__handle a:hover {
  text-decoration-thickness: 4px;
}

.tree-tag a:focus-visible,
.tree-tag :slotted(a:focus-visible),
.tree-tag :slotted(button:focus-visible) {
  outline-color: var(--tag-ink);
}

.tree-tag__parties {
  display: grid;
  gap: 0.5rem;
  margin: 0;
}

.tree-tag__party {
  display: grid;
  gap: 0.125rem;
}

.tree-tag__party dt {
  font-family: var(--font-label);
  font-size: 1.5rem;
  line-height: 1;
}

.tree-tag__party dd {
  display: flex;
  align-items: flex-start;
  gap: 0.375rem;
  margin: 0;
  min-width: 0;
}

.tree-tag__santa {
  flex: none;
  width: 1.5rem;
  height: 1.25rem;
  margin-top: 0.0625rem;
}

.tree-tag__party img {
  flex: none;
  width: 1.25rem;
  height: 1.25rem;
  margin-top: 0.0625rem;
}

.tree-tag__handle {
  min-width: 0;
}

.tree-tag__handle a {
  overflow-wrap: anywhere;
}

.tree-tag__line {
  max-width: none;
  overflow-wrap: anywhere;
}

.tree-tag__all {
  justify-self: start;
  color: inherit;
}
</style>
