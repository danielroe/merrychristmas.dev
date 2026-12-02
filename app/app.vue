<script setup lang="ts">
const router = useRouter()

let moveFocus = false
let travelling = false
if (import.meta.client) {
  window.addEventListener('popstate', () => {
    travelling = true
  })
}
router.beforeEach(() => {
  moveFocus = false
})
router.afterEach((to, from) => {
  moveFocus = import.meta.client && !travelling && to.path !== from.path && from.matched.length > 0
  travelling = false
})
useNuxtApp().hook('page:finish', () => {
  if (!moveFocus) return
  moveFocus = false
  const main = document.getElementById('main')
  const target = main?.querySelector<HTMLElement>('h1') ?? main
  if (!target) return
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1')
  target.focus({ preventScroll: true })
})
</script>

<template>
  <SiteShell>
    <NuxtPage />
  </SiteShell>
</template>
