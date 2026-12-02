<script setup lang="ts">
import { themeCss } from '#shared/utils/art/renderer'
import { siteTheme } from '#shared/utils/art/style'
import { WORDMARK } from '#shared/utils/wordmark'

const route = useRoute()

useHead({
  style: [{ key: 'theme', innerHTML: themeCss(siteTheme) }],
  meta: [{ key: 'theme-color', name: 'theme-color', content: siteTheme.colors.page }],
  titleTemplate: title => title && title !== 'merrychristmas.dev' ? `${title} · merrychristmas.dev` : 'merrychristmas.dev',
})

const onTree = computed(() => route.path === '/')

const links = [
  { to: '/gifts', label: 'All gifts' },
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
    <header class="site__header">
      <NuxtLink
        to="/"
        class="site__wordmark"
        aria-label="merrychristmas.dev, home"
        :aria-current="onTree ? 'page' : undefined"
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
        <AccountControls />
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

@media (width >= 80rem) and (height >= 40rem) {
  .site--tree {
    position: relative;
    grid-template-rows: var(--header-height) minmax(0, 1fr);
    height: 100dvh;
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

.site__main {
  min-width: 0;
}

@media (width < 38rem) {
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

@media (width < 24rem) {
  .site__header {
    gap: 0.25rem;
  }

  .site__nav a {
    padding-inline: 0.375rem;
  }
}
</style>
