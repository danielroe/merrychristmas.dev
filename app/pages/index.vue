<script setup lang="ts">
import type { TreeSnapshot, TreeStats } from '#shared/types/gift'
import { GIFT_ID_PATTERN } from '#shared/types/gift'
import type { ParsedTree } from '~/composables/useTreeView'
import { treeMark } from '~/composables/useTreeView'

const description = 'Thank the people behind your dependencies.'
const NOT_ON_TREE = 'That gift is not on the tree. It may have been removed.'

useSeoMeta({
  title: 'A Christmas tree of thanks for open source',
  description,
  ogTitle: 'merrychristmas.dev',
  ogDescription: description,
})
defineOgImage('Home', {}, { alt: 'Merry Christmas. To everyone who makes open source. A pixel-art Christmas tree on a snowy night, with presents under it.' })
const copy = useTreeCopy()
const base = useGiftApiBase()
const route = useRoute()

if (import.meta.server) {
  useHead({
    link: [{ rel: 'preload', as: 'fetch', href: `${base}/tree`, crossorigin: 'anonymous', fetchpriority: 'high' }],
  })
}
useHead({
  noscript: [{ innerHTML: '<style>.home__noscript{display:block !important}.home__status{display:none}</style>' }],
})
const sample = base.startsWith('/_fixtures/')

const { data: initialStats } = await useFetch<TreeStats>(`${base}/tree/stats`, { key: 'tree-stats' })

const snapshot = shallowRef<TreeSnapshot | null>(null)
const status = shallowRef<'loading' | 'ready' | 'error'>('loading')
const focusMessage = shallowRef('')
const tree = useTemplateRef<{ focusGift: (id: string) => boolean, has: (id: string) => boolean, parseSnapshot: (text: string) => Promise<ParsedTree | null> }>('tree')
const intro = useTemplateRef<HTMLElement>('intro')
const statsPanel = useTemplateRef<{ $el: HTMLElement }>('statsPanel')
const keepClear = computed(() => [intro.value, statsPanel.value?.$el])
const footer = shallowRef(import.meta.client ? document.querySelector<HTMLElement>('.site-footer') : null)
const keepOut = computed(() => [footer.value])
const thinned = shallowRef(false)
const sequence = useTreeSequence()
const drawn = shallowRef(false)
const stats = computed(() => snapshot.value?.stats ?? initialStats.value)
const empty = computed(() => snapshot.value && snapshot.value.presents.length + snapshot.value.ornaments.length === 0)

const refresh = useTreeRefresh(`${base}/tree`, snapshot, {
  parse: text => tree.value?.parseSnapshot(text) ?? Promise.resolve(null),
})
const { arrivals } = refresh

async function load() {
  status.value = 'loading'
  try {
    snapshot.value = await refresh.load()
    treeMark('snapshot')
    status.value = 'ready'
  }
  catch {
    status.value = 'error'
  }
}

if (import.meta.client) treeMark('setup')
onMounted(() => {
  treeMark('mounted')
  footer.value ??= document.querySelector<HTMLElement>('.site-footer')
  load()
})

function focusFromQuery() {
  const id = typeof route.query.gift === 'string' ? route.query.gift : undefined
  if (!id) {
    focusMessage.value = ''
    return
  }
  if (status.value !== 'ready' || !tree.value) return
  const found = GIFT_ID_PATTERN.test(id) && tree.value.focusGift(id)
  focusMessage.value = found ? '' : NOT_ON_TREE
}

const opening = typeof route.query.gift === 'string' && GIFT_ID_PATTERN.test(route.query.gift) ? route.query.gift : undefined

function onReady() {
  drawn.value = true
  if (opening && route.query.gift === opening) focusMessage.value = tree.value?.has(opening) ? '' : NOT_ON_TREE
  else focusFromQuery()
}

watch(() => route.query.gift, focusFromQuery)
</script>

<template>
  <div
    class="home"
    :class="{ 'home--mine': sequence.ids.value.length > 0 }"
  >
    <section
      ref="intro"
      class="home__intro frame"
      aria-labelledby="home-title"
    >
      <h1
        id="home-title"
        class="display"
      >
        {{ copy.greeting }}
      </h1>
      <p>
        {{ copy.forWhom }}
      </p>
      <p class="home__links">
        <NuxtLink to="/gifts">
          {{ copy.allGifts }}
        </NuxtLink>
      </p>
      <p
        v-if="sample"
        class="home__sample"
      >
        Sample data for development
      </p>
    </section>
    <TreeStats
      ref="statsPanel"
      class="home__stats"
      :stats="stats"
      :thinned="thinned"
    />
    <TreeCanvas
      ref="tree"
      class="home__tree"
      :snapshot="snapshot"
      :expected="opening ? null : initialStats"
      :opening="opening"
      :keep-clear="keepClear"
      :keep-out="keepOut"
      @ready="onReady"
      @thinned="thinned = $event"
    />
    <div
      class="visually-hidden"
      role="status"
      data-arrivals
    >
      {{ arrivals }}
    </div>
    <div
      class="home__status"
      role="status"
    >
      <p
        v-if="status === 'loading' || (status === 'ready' && !drawn && !empty)"
        class="frame home__gathering"
      >
        Gathering the presents…
      </p>
      <p
        v-else-if="empty"
        class="frame"
      >
        The tree is waiting for its first gift.
      </p>
      <p
        v-else-if="focusMessage"
        class="frame"
      >
        {{ focusMessage }}
      </p>
    </div>
    <div
      v-if="status === 'error'"
      class="home__error frame"
      role="alert"
    >
      <p>The tree could not be loaded. The list of gifts may still work.</p>
      <button
        type="button"
        class="button button--primary"
        @click="load"
      >
        Try again
      </button>
    </div>
    <p class="home__noscript frame">
      Drawing the tree needs JavaScript. Every gift is also on the <a href="/gifts">list of gifts</a>.
    </p>
  </div>
</template>

<style scoped>
.home {
  position: relative;
  height: calc(100dvh - var(--header-height));
  min-height: 26rem;
  overflow: hidden;
}

.home__tree {
  position: absolute;
  inset: 0;
}

.home__intro {
  position: absolute;
  z-index: 1;
  top: 1rem;
  left: 1rem;
  display: grid;
  gap: 0.5rem;
  width: min(24rem, calc(100% - 2rem));
  padding: 0.75rem 1rem 1rem;
}

.home__intro p {
  font-size: 0.9375rem;
}

.home__links a {
  font-weight: 700;
}

.home__sample {
  justify-self: start;
  padding: 0 0.5rem;
  background: var(--color-alert);
  color: var(--color-text);
  font-size: 0.8125rem;
  font-weight: 700;
}

.home__stats {
  position: absolute;
  z-index: 1;
  left: 1rem;
  bottom: 1rem;
}

.home__status {
  position: absolute;
  z-index: 1;
  top: 50%;
  left: 50%;
  translate: -50% -50%;
  pointer-events: none;
}

.home__status p {
  padding: 0.5rem 1rem;
}

.home__gathering {
  animation: home-gathering 0s 0.4s backwards;
}

@keyframes home-gathering {
  from {
    visibility: hidden;
  }
}

.home__error {
  position: absolute;
  z-index: 1;
  top: 50%;
  left: 50%;
  translate: -50% -50%;
  display: grid;
  gap: 0.75rem;
  justify-items: start;
  width: min(24rem, calc(100% - 2rem));
  padding: 1rem;
}

.home__noscript {
  display: none;
  position: absolute;
  z-index: 4;
  top: 50%;
  left: 50%;
  translate: -50% -50%;
  width: min(24rem, calc(100% - 2rem));
  padding: 1rem;
}

@media (width >= 48rem) {
  .home {
    height: 100%;
  }
}

@media (width < 40rem) {
  .home__intro {
    gap: 0.25rem;
    padding: 0.5rem 0.75rem 0.75rem;
  }

  .home__intro .display {
    font-size: 2.25rem;
  }

  .home__stats {
    right: 1rem;
    bottom: 4.5rem;
  }

  .home--mine .home__stats {
    bottom: 7.75rem;
  }
}
</style>
