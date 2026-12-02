<script setup lang="ts">
const router = useRouter()

let moveFocus = false
let travelling = false
let lastInputWasPointer = false

function onPopState() {
  travelling = true
}

function onPointerDown() {
  lastInputWasPointer = true
}

function onKeyDown() {
  lastInputWasPointer = false
}

onMounted(() => {
  window.addEventListener('popstate', onPopState)
  window.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true })
  window.addEventListener('keydown', onKeyDown, { capture: true })
})

onBeforeUnmount(() => {
  window.removeEventListener('popstate', onPopState)
  window.removeEventListener('pointerdown', onPointerDown, { capture: true })
  window.removeEventListener('keydown', onKeyDown, { capture: true })
})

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
  // Safari reports script focus as focus-visible even when a tap started the navigation, so the
  // ring follows the input that brought the new page in.
  target.focus({ preventScroll: true, focusVisible: !lastInputWasPointer } as FocusOptions)
})
</script>

<template>
  <SiteShell>
    <NuxtPage />
  </SiteShell>
</template>
