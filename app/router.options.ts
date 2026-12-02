import type { RouterConfig } from 'nuxt/schema'
import type { NuxtApp } from '#app'
import { START_LOCATION } from 'vue-router'

const SETTLE_TIMEOUT_MS = 1500

/** Resolves once the new page has rendered, or after a short wait if that has already happened. */
function pageRendered(nuxtApp: NuxtApp): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer)
      off()
      resolve()
    }
    const timer = setTimeout(done, 300)
    const off = nuxtApp.hooks.hook('page:finish', () => {
      requestAnimationFrame(done)
    })
  })
}

/** Resolves once the page is tall enough to scroll to `top`, or after a bounded wait. */
function tallEnough(top: number): Promise<void> {
  const started = performance.now()
  return new Promise((resolve) => {
    const check = () => {
      const reachable = document.documentElement.scrollHeight - window.innerHeight >= top
      if (reachable || performance.now() - started > SETTLE_TIMEOUT_MS) resolve()
      else requestAnimationFrame(check)
    }
    check()
  })
}

export default {
  async scrollBehavior(to, from, savedPosition) {
    if (from === START_LOCATION) {
      return savedPosition ?? (to.hash ? { el: to.hash } : false)
    }
    if (to.path === from.path && !savedPosition) {
      return to.hash ? { el: to.hash } : false
    }
    const nuxtApp = useNuxtApp()
    const router = useRouter()
    await pageRendered(nuxtApp)
    if (router.currentRoute.value.fullPath !== to.fullPath) {
      return false
    }
    if (savedPosition) {
      await tallEnough(savedPosition.top)
      return savedPosition
    }
    return to.hash ? { el: to.hash } : { left: 0, top: 0 }
  },
} satisfies RouterConfig
