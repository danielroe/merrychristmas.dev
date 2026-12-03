<script setup lang="ts">
import { themeCss } from '#shared/utils/art/renderer'
import { siteTheme } from '#shared/utils/art/style'
import { WORDMARK } from '#shared/utils/wordmark'
import type { CachedAccount } from '~/composables/useAccountCache'
import { useRememberedAccount } from '~/composables/useAccountCache'

/** A transparent pixel, so the empty menu's avatar element is valid markup before the script fills it. */
const PLACEHOLDER_AVATAR = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

const route = useRoute()
const { user } = useUserSession()
const remembered = useRememberedAccount()
const account = computed(() => user.value ?? remembered.value)
const onTree = computed(() => route.path === '/')
// A prerendered page holds the menu empty for the pre-hydration script to fill.
const prerendered = Boolean(useNuxtApp().payload.prerenderedAt)
const placeholder: CachedAccount = { id: 0, login: '', avatarUrl: PLACEHOLDER_AVATAR }

// The tree draws the account's own gifts in its panels and tags, so only that page reads them before rendering.
const { publicIds, ready } = useAccountGifts({ eager: onTree.value })
if (import.meta.server && onTree.value) await ready
const sequence = useTreeSequence()
watch(publicIds, ids => ids.length > 0 ? sequence.set(ids) : sequence.clear(), { immediate: true })

useHead({
  style: [{ key: 'theme', innerHTML: themeCss(siteTheme) }],
  meta: [{ key: 'theme-color', name: 'theme-color', content: siteTheme.colors.page }],
  titleTemplate: title => title && title !== 'merrychristmas.dev' ? `${title} · merrychristmas.dev` : 'merrychristmas.dev',
})

const links = [
  { to: '/gifts', label: 'All gifts' },
  { to: '/discover', label: 'Discover' },
]
</script>

<template>
  <div
    class="site"
    :class="{ 'site--tree': onTree }"
  >
    <a
      class="site__skip button button--primary"
      href="#main"
    >Skip to content</a>
    <template v-if="onTree">
      <nav
        v-if="prerendered || account"
        v-show="account"
        id="account-controls"
        class="site__corner"
        aria-label="Account"
      >
        <div class="site__account site__account--surface frame">
          <AccountControls :user="account ?? placeholder" />
        </div>
      </nav>
    </template>
    <header
      v-else
      class="site__header"
    >
      <NuxtLink
        to="/"
        class="site__wordmark"
        aria-label="merrychristmas.dev, home"
      >
        {{ WORDMARK.name }}<span>{{ WORDMARK.domain }}</span>
      </NuxtLink>
      <nav
        class="site__nav"
        aria-label="Main"
      >
        <ul>
          <li
            v-for="link in links"
            :key="link.to"
          >
            <NuxtLink
              :to="link.to"
              :aria-current="route.path === link.to ? 'page' : undefined"
            >
              {{ link.label }}
            </NuxtLink>
          </li>
        </ul>
      </nav>
      <div
        id="account-controls"
        class="site__account"
      >
        <AccountControls :user="account" />
      </div>
    </header>
    <main
      id="main"
      class="site__main"
    >
      <slot />
    </main>
    <SiteFooter :snow="onTree" />
    <NuxtRouteAnnouncer />
  </div>
</template>

<style scoped>
.site {
  display: grid;
  grid-template-rows: var(--header-height) 1fr auto;
  min-height: 100dvh;
}

.site--tree {
  --panel-top: 1rem;
  --intro-inline: min(24rem, calc(100% - 2rem));
  --account-block: calc(2.75rem + var(--unit) * 8);

  position: relative;
  grid-template-rows: 1fr auto;
  min-height: 100svh;
}

@media (width >= 80rem) and (height >= 40rem) {
  .site--tree {
    grid-template-rows: minmax(0, 1fr);
    height: 100svh;
  }
}

@media (width < 48rem) {
  .site--tree {
    --intro-inline: min(36rem, calc(100% - 2rem));
    --account-pad: calc(var(--unit) + 2px);
    --account-block: calc(2.75rem + var(--account-pad) * 2);
    /* The account menu's toggle on its surface, which the home panel's heading leaves room for. */
    --account-inline: calc(2.25rem + var(--unit) * 4 + var(--account-pad) * 2);
  }
}

@media (width < 40rem) {
  .site--tree {
    --panel-top: 0.5rem;
  }
}

.site__skip {
  position: absolute;
  top: 0.5rem;
  left: 0.5rem;
  z-index: 10;
  translate: 0 -200%;
}

.site__skip:focus-visible {
  translate: 0 0;
}

.site__header {
  position: relative;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: 1.5rem;
  padding-inline: 1rem;
  background: var(--color-ink);
  border-bottom: var(--unit) solid var(--color-line);
}

.site__wordmark {
  font-family: var(--font-wordmark);
  font-size: 2.25rem;
  line-height: 1;
  color: var(--color-text);
  text-decoration: none;
  white-space: nowrap;
}

.site__wordmark span {
  color: var(--color-accent);
}

.site__wordmark:hover {
  color: var(--color-accent-strong);
}

.site__nav ul {
  display: flex;
  gap: 0.25rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.site__nav a {
  display: inline-flex;
  align-items: center;
  min-height: 2.75rem;
  padding-inline: 0.75rem;
  color: var(--color-text-soft);
  font-weight: 700;
  text-decoration: none;
  white-space: nowrap;
}

.site__nav a:hover {
  color: var(--color-accent-strong);
}

.site__nav a[aria-current='page'] {
  color: var(--color-text);
  text-decoration: underline;
  text-decoration-thickness: var(--unit);
  text-decoration-color: var(--color-accent);
  text-underline-offset: 0.35em;
}

.site__account {
  margin-inline-start: auto;
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.site__corner {
  position: absolute;
  z-index: 4;
  top: var(--panel-top);
  right: 1rem;
  display: flex;
  justify-content: flex-end;
}

.site__account--surface {
  height: var(--account-block);
  padding: calc(var(--unit) * 2);
}

@media (width < 48rem) {
  .site__corner {
    top: calc(var(--panel-top) + var(--unit) * 2);
    right: calc(100% - 1rem - var(--intro-inline) + var(--unit) * 2);
  }

  .site__account--surface {
    border: 0;
    padding: var(--account-pad);
  }
}

.site__main {
  min-width: 0;
}

@media (width < 46rem) {
  .site__header {
    gap: 0.5rem;
    padding-inline: 0.5rem;
  }

  .site__wordmark {
    font-size: 1.25rem;
  }

  .site__nav a {
    padding-inline: 0.5rem;
  }
}

@media (width < 26rem) {
  .site {
    --header-height: 6rem;
  }

  .site__header {
    flex-wrap: wrap;
    align-content: center;
    row-gap: 0;
  }

  .site__nav {
    order: 1;
    flex-basis: 100%;
  }

  .site__nav ul {
    margin-inline-start: -0.5rem;
  }
}
</style>
