<script setup lang="ts">
import type { TreeSnapshot, TreeStats } from '#shared/types/gift'
import { GIFT_ID_PATTERN } from '#shared/types/gift'
import { statRows } from '#shared/utils/art/stats'
import type { ParsedTree } from '~/composables/useTreeView'
import { treeMark } from '~/composables/useTreeView'
import { cachedTreeStats, rememberTreeStats } from '~/composables/useTreeStatsCache'

const description = 'Thank the people behind your dependencies.'
const NOT_ON_TREE = 'That gift is not on the tree. It may have been removed.'

useSeoMeta({
  title: 'merrychristmas.dev',
  description,
  ogTitle: 'Merry Christmas to everyone who makes open source',
  ogDescription: description,
})
defineOgImage('Home', {}, { alt: 'Merry Christmas. To everyone who makes open source. A pixel-art Christmas tree on a snowy night, with presents under it.' })
const copy = useTreeCopy()
const base = useGiftApiBase()
const route = useRoute()
const locale = useTreeLocale()

/**
 * On a prerendered page the session and the tree are unknown until the browser asks for them, so
 * the last visit's counts stand in until the tree arrives.
 */
const prerendered = import.meta.server
  ? Boolean(useRequestHeaders(['x-nitro-prerender'])['x-nitro-prerender'])
  : Boolean(useNuxtApp().payload.prerenderedAt) || !useNuxtApp().isHydrating
const cached = prerendered ? cachedTreeStats() : null

if (import.meta.server && prerendered) {
  useHead({
    script: [{
      tagPosition: 'bodyClose',
      innerHTML: `(() => {
  try {
    const raw = localStorage.getItem('mc:stats')
    const cached = raw ? JSON.parse(raw) : null
    const stats = cached && cached.stats
    const icons = { light: 1, present: 1, ornament: 1, tree: 1 }
    const isCount = count => typeof count === 'number' && Number.isSafeInteger(count) && count >= 0
    if (!stats || !isCount(stats.presents) || !isCount(stats.ornaments) || !isCount(stats.newThisChristmas)) return
    if (!Array.isArray(cached.rows) || cached.rows.length !== 4) return
    if (!cached.rows.every(row => row && icons[row.icon] && typeof row.value === 'string' && row.value.length > 0 && row.value.length <= 24 && typeof row.label === 'string' && row.label.length <= 64 && typeof row.shortLabel === 'string' && typeof row.qualifier === 'string')) return
    const list = document.querySelector('.tree-stats')
    if (!list) return
    for (const row of cached.rows) {
      const item = list.querySelector('.tree-stats__row--' + row.icon)
      if (!item) continue
      const value = item.querySelector('.tree-stats__value')
      if (value) value.textContent = row.value
      const label = item.querySelector('.tree-stats__label')
      if (!label) continue
      for (let node = label.firstChild; node; node = node.nextSibling) {
        if (node.nodeType === 3) {
          node.data = row.shortLabel
          break
        }
      }
      const qualifier = label.querySelector('.tree-stats__qualifier')
      if (qualifier) qualifier.textContent = row.qualifier ? ' ' + row.qualifier : ''
    }
    list.removeAttribute('aria-busy')
  } catch {}
})()`,
    }],
  })
  onPrehydrate(() => {
    try {
      const raw = localStorage.getItem('mc:account')
      const account = raw ? JSON.parse(raw) : null
      const valid = !!account && typeof account === 'object'
        && typeof account.id === 'number' && Number.isSafeInteger(account.id) && account.id > 0
        && typeof account.login === 'string' && /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i.test(account.login)
        && typeof account.avatarUrl === 'string' && /^https:\/\/avatars\.githubusercontent\.com\/[^\s"'<>]+$/.test(account.avatarUrl)
      if (!valid) {
        if (raw !== null) localStorage.removeItem('mc:account')
        return
      }
      const nav = document.querySelector<HTMLElement>('#account-controls')
      if (!nav) return
      for (const element of nav.querySelectorAll('.account-menu__login, .account-menu__who strong')) {
        element.textContent = account.login
      }
      const avatar = nav.querySelector('img')
      if (avatar) {
        const at = (scale: number) => {
          const url = new URL(account.avatarUrl)
          url.searchParams.set('s', String(24 * scale))
          return url.href
        }
        avatar.src = at(2)
        avatar.srcset = `${at(2)} 2x, ${at(3)} 3x`
      }
      nav.style.display = ''
      window.__mcAccount = { id: account.id, login: account.login, avatarUrl: account.avatarUrl }
    }
    catch {
      // Storage that is blocked or full leaves the page as it is.
    }
  })
}

if (import.meta.server) {
  useHead({
    link: [{ rel: 'preload', as: 'fetch', href: `${base}/tree`, crossorigin: 'anonymous', fetchpriority: 'high' }],
  })
}
useHead({
  noscript: [{ innerHTML: '<style>.home__noscript{display:block !important}.home__status{display:none}</style>' }],
})
const sample = base.startsWith('/_fixtures/')

const { data: initialStats, error: statsError } = await useFetch<TreeStats>(`${base}/tree/stats`, { key: 'tree-stats' })
if (import.meta.server && import.meta.prerender && statsError.value) {
  throw createError({ status: 500, message: 'The tree stats could not be read during the prerender.', fatal: true })
}

const snapshot = shallowRef<TreeSnapshot | null>(null)
const status = shallowRef<'loading' | 'ready' | 'error'>('loading')
const focusMessage = shallowRef('')
const tree = useTemplateRef<{ focusGift: (id: string) => boolean, has: (id: string) => boolean, parseSnapshot: (text: string) => Promise<ParsedTree | null> }>('tree')
const intro = useTemplateRef<HTMLElement>('intro')
const statsPanel = useTemplateRef<{ $el: HTMLElement, note: HTMLElement | null }>('statsPanel')
const keepClear = computed(() => [intro.value, statsPanel.value?.$el])
const keepClearThinned = computed(() => [statsPanel.value?.note])
/** Panels hidden while the selected gift's tag needs their room. */
const yielded = shallowRef<HTMLElement[]>([])
const footer = shallowRef(import.meta.client ? document.querySelector<HTMLElement>('.site-footer') : null)
const keepOut = computed(() => [footer.value])

function overlays() {
  const account = document.getElementById('account-controls')
  return [account, account?.querySelector<HTMLElement>('details[open] > :not(summary)')]
}
const thinned = shallowRef(false)
const drawn = shallowRef(false)
const mine = useTreeMine()
const shown = computed(() => {
  const server = snapshot.value
  if (!server) return null
  const merged = mine.merge(server)
  const added = treeSnapshotAdditions.get(server)
  if (merged !== server && added) {
    const own = new Set(mine.ids.value)
    treeSnapshotAdditions.set(merged, added.filter(id => !own.has(id)))
  }
  return merged
})
const stats = computed(() => shown.value?.stats ?? cached?.stats ?? initialStats.value)
const rows = computed(() => shown.value ? null : cached?.rows ?? null)
const expected = computed(() => opening ? null : cached?.stats ?? initialStats.value)

watch(shown, (value) => {
  if (value) rememberTreeStats(value.stats, statRows(value.stats, locale.value, 'en-GB'))
}, { immediate: true })
const empty = computed(() => shown.value && shown.value.presents.length + shown.value.ornaments.length === 0)

const refresh = useTreeRefresh(`${base}/tree`, snapshot, {
  parse: text => tree.value?.parseSnapshot(text) ?? Promise.resolve(null),
})
const { arrivals } = refresh

async function load() {
  status.value = 'loading'
  try {
    const [loaded] = await Promise.all([refresh.load(), mine.settle()])
    snapshot.value = loaded
    treeMark('snapshot')
    status.value = 'ready'
  }
  catch (error) {
    if ((error as Error).name !== 'AbortError') status.value = 'error'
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
  <div class="home">
    <section
      ref="intro"
      class="home__intro frame"
      :class="{ 'home__panel--yielded': intro && yielded.includes(intro) }"
      aria-labelledby="home-title"
    >
      <h1
        id="home-title"
        class="home__title"
      >
        <span class="home__corner" /><span class="home__greeting">{{ copy.greeting }}</span>{{ ' ' }}<span class="home__for"><span aria-hidden="true">… </span>{{ copy.forWhom }}</span>
      </h1>
      <p class="home__links">
        <NuxtLink
          to="/discover"
          class="button button--primary"
          prefetch-on="visibility"
        >
          <TreeStatIcon icon="present" />{{ copy.makeGift }}
        </NuxtLink>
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
      :class="{ 'home__panel--yielded': statsPanel && yielded.includes(statsPanel.$el) }"
      :stats="stats"
      :rows="rows"
      :thinned="thinned"
    />
    <TreeCanvas
      ref="tree"
      class="home__tree"
      :snapshot="shown"
      :expected="expected"
      :opening="opening"
      :keep-clear="keepClear"
      :keep-clear-thinned="keepClearThinned"
      :keep-out="keepOut"
      :overlays="overlays"
      @ready="onReady"
      @thinned="thinned = $event"
      @yield="yielded = $event"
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
  height: 100svh;
  min-height: 26rem;
  overflow: hidden;
}

.home__tree {
  position: absolute;
  inset: 0;
}

.home__intro {
  --intro-pad-top: 0.75rem;
  --intro-pad-inline: 1rem;

  position: absolute;
  z-index: 1;
  top: var(--panel-top, 1rem);
  left: 1rem;
  display: grid;
  gap: 0.5rem;
  width: var(--intro-inline, min(24rem, calc(100% - 2rem)));
  padding: var(--intro-pad-top) var(--intro-pad-inline) 1rem;
}

.home__corner {
  display: none;
}

.home__title {
  font-family: var(--font-display);
  line-height: 1;
  letter-spacing: 0.01em;
}

.home__greeting {
  display: block;
  font-size: 3.125rem;
  white-space: nowrap;
}

.home__for {
  display: block;
  margin-top: 0.125rem;
  font-size: 1.75rem;
  color: var(--color-text-soft);
}

.home__intro p {
  font-size: 0.9375rem;
}

.home__links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 1.25rem;
  margin-top: 0.25rem;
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

.home__panel--yielded {
  visibility: hidden;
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

@media (width < 48rem) {
  .home__corner {
    display: block;
    float: right;
    width: calc(var(--account-inline) - var(--intro-pad-inline));
    height: calc(var(--account-block) - var(--intro-pad-top) + 0.25rem);
  }
}

@media (width < 40rem) {
  .home__intro {
    --intro-pad-top: 0.5rem;
    --intro-pad-inline: 0.75rem;

    gap: 0.625rem;
    padding-bottom: 0.75rem;
  }

  .home__for {
    margin-top: 0.25rem;
  }

  .home__links {
    gap: 0.5rem 0.75rem;
    margin-top: 0;
  }

  .home__stats {
    right: 1rem;
    bottom: 4.5rem;
  }
}

@media (width < 40rem), (height < 40rem) {
  .home__greeting {
    font-size: 2.25rem;
  }

  .home__for {
    font-size: 1.25rem;
  }
}

@media (width < 22.5rem), (width < 40rem) and (height < 40rem) {
  .home__greeting {
    font-size: 1.75rem;
  }

  .home__for {
    font-size: 1.125rem;
  }
}
</style>
