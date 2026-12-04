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

/**
 * Where a link to another part of the same page scrolls: nowhere while the top of the target is
 * already in view, so changing page in a list leaves the reader where they are; otherwise to the
 * target, smoothly unless the reader prefers less motion.
 */
function revealOnPage(hash: string) {
  const target = document.getElementById(decodeURIComponent(hash.slice(1)))
  if (!target) return false
  const { top } = target.getBoundingClientRect()
  if (top >= 0 && top < window.innerHeight) return false
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  return { el: hash, behavior: reduced ? 'instant' as const : 'smooth' as const }
}

export default {
  async scrollBehavior(to, from, savedPosition) {
    if (from === START_LOCATION) {
      return savedPosition ?? (to.hash ? { el: to.hash } : false)
    }
    if (to.path === from.path && !savedPosition) {
      return to.hash ? revealOnPage(to.hash) : false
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
