<script setup lang="ts">
import { signInHref } from '#shared/utils/account/sign-in'
import { avatarSources } from '#shared/utils/avatar'
import type { CachedAccount } from '~/composables/useAccountCache'
import { forgetAccount } from '~/composables/useAccountCache'

const { user } = defineProps<{ user: CachedAccount | null }>()
const route = useRoute()

const menu = useTemplateRef('menu')
const summary = useTemplateRef('summary')

function close({ returnFocus = false } = {}) {
  if (!menu.value?.open) return
  menu.value.open = false
  if (returnFocus) summary.value?.focus()
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') close({ returnFocus: true })
}

function onPointerdown(event: PointerEvent) {
  if (menu.value && !menu.value.contains(event.target as Node)) close()
}

watch(() => route.fullPath, () => close())
onMounted(() => document.addEventListener('pointerdown', onPointerdown))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onPointerdown))
</script>

<template>
  <details
    v-if="user"
    ref="menu"
    class="account-menu"
    @keydown="onKeydown"
  >
    <summary
      ref="summary"
      class="button account-menu__toggle"
    >
      <img
        v-bind="avatarSources(user.avatarUrl, 24)"
        alt=""
        width="24"
        height="24"
        referrerpolicy="no-referrer"
      >
      <span class="visually-hidden">Your account: </span>
      <span class="account-menu__login">{{ user.login }}</span>
    </summary>
    <div class="account-menu__panel frame">
      <p class="account-menu__who">
        Signed in as <strong>{{ user.login }}</strong>
      </p>
      <ul class="account-menu__links">
        <li>
          <NuxtLink
            to="/me"
            class="account-menu__item"
          >
            Your gifts
          </NuxtLink>
        </li>
      </ul>
      <form
        method="post"
        action="/auth/sign-out"
        @submit="forgetAccount()"
      >
        <button
          type="submit"
          class="button account-menu__sign-out"
        >
          Sign out
        </button>
      </form>
    </div>
  </details>
  <a
    v-else
    :href="signInHref(route.path)"
    class="button button--primary account-sign-in"
  ><span>Sign in<span class="account-sign-in__rest"> with GitHub</span></span></a>
</template>

<style scoped>
.account-menu {
  position: relative;
}

.account-sign-in {
  white-space: nowrap;
}

.account-menu__toggle {
  list-style: none;
  padding-inline: 0.5rem 0.75rem;
}

.account-menu__toggle::-webkit-details-marker {
  display: none;
}

.account-menu__toggle img {
  width: 1.5rem;
  height: 1.5rem;
  image-rendering: pixelated;
  background: var(--color-text-muted);
}

.account-menu__login {
  max-width: 12rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-menu__toggle::after {
  content: '';
  width: 0.5rem;
  height: 0.5rem;
  background: currentColor;
  clip-path: polygon(0 25%, 100% 25%, 50% 75%);
}

.account-menu[open] .account-menu__toggle::after {
  rotate: 180deg;
}

.account-menu__panel {
  position: absolute;
  z-index: 20;
  inset-inline-end: 0;
  top: calc(100% + 0.5rem);
  display: grid;
  gap: 0.75rem;
  width: max-content;
  min-width: 14rem;
  max-width: calc(100vw - 1rem);
  padding: 0.75rem;
}

.account-menu__who {
  color: var(--color-text-soft);
  overflow-wrap: anywhere;
}

.account-menu__who strong {
  color: var(--color-text);
}

.account-menu__links {
  display: grid;
  gap: 0.25rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.account-menu__item {
  display: flex;
  align-items: center;
  width: 100%;
  min-height: 2.75rem;
  padding: 0 0.5rem;
  border: 0;
  background: none;
  color: var(--color-accent-strong);
  font-weight: 700;
  text-align: start;
  text-decoration: underline;
  text-decoration-thickness: 2px;
  text-underline-offset: 0.2em;
  cursor: pointer;
}

.account-menu__item:hover {
  color: var(--color-text);
}

.account-menu__sign-out {
  width: 100%;
}

@media (width < 22rem), (26rem <= width < 33rem) {
  .account-sign-in__rest {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
}

@media (width < 48rem) {
  .site--tree .account-menu__login {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .site--tree .account-menu__toggle {
    padding-inline: 0.375rem;
  }

  .site--tree .account-menu__toggle::after {
    display: none;
  }
}

@media (width < 38rem) {
  .account-menu__login {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .account-menu__toggle {
    padding-inline: 0.375rem;
  }

  .account-menu__toggle::after {
    display: none;
  }

  .account-sign-in {
    padding-inline: 0.5rem;
  }
}
</style>
