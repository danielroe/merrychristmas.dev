import { fileURLToPath } from 'node:url'
import { test as base } from '@nuxt/test-utils/playwright'
import type { APIRequestContext, Page } from '@playwright/test'
import type { Gift, GiftPage, TreeSnapshot } from '../shared/types/gift'

export { expect } from '@nuxt/test-utils/playwright'

export const rootDir = fileURLToPath(new URL('..', import.meta.url))

/** How long a fixture server may take to compile the pages its tests use, before the first test runs. */
const WARM_UP_MS = 240_000
/** How long one load of a page may take before the warm-up loads it again. */
const WARM_UP_ATTEMPT_MS = 45_000

/** Loads a page until it hydrates, and until the tree is drawn when it is the tree page, retrying while the dev server reloads it. */
async function warm(page: Page, url: string, tree: boolean, deadline: number) {
  for (;;) {
    try {
      const wait = { timeout: Math.max(1000, Math.min(WARM_UP_ATTEMPT_MS, deadline - Date.now())) }
      await page.goto(url, wait)
      await page.waitForFunction(() => (window as unknown as { useNuxtApp?: () => { isHydrating: boolean } }).useNuxtApp?.().isHydrating === false, undefined, wait)
      if (tree) await page.waitForFunction(() => !!(window as unknown as { __TREE_PERF__?: { ready?: unknown } }).__TREE_PERF__?.ready, undefined, wait)
      return
    }
    catch (error) {
      if (Date.now() >= deadline) throw error
      console.warn(`Warming ${url} again: ${(error as Error).message.split('\n')[0]}`)
    }
  }
}

/**
 * The Nuxt fixture, with each development server compiling the tree page,
 * the list and a gift page before its first test, so no test pays for the
 * first compile.
 */
export const test = base.extend<object, { warmDevServer: undefined }>({
  warmDevServer: [async ({ _nuxtHooks, browser }, use) => {
    const { options, url } = _nuxtHooks.ctx
    if (options.dev && url) {
      const deadline = Date.now() + WARM_UP_MS - 5000
      const api = String(options.env?.NUXT_PUBLIC_GIFTS_API_BASE ?? '/api')
      const gifts = await (await fetch(new URL(`${api}/gifts?limit=1`, url))).json() as GiftPage
      const page = await browser.newPage()
      await page.addInitScript(() => {
        (window as unknown as { __TREE_PERF__: { frames: number[] } }).__TREE_PERF__ = { frames: [] }
      })
      await warm(page, new URL('/', url).href, true, deadline)
      await warm(page, new URL('/gifts', url).href, false, deadline)
      for (const gift of gifts.items) await warm(page, new URL(`/gift/${gift.id}`, url).href, false, deadline)
      await page.close()
    }
    await use()
  }, { scope: 'worker', auto: true, timeout: WARM_UP_MS }],
})

/** A development server whose gift API is the fixture dataset of the given size. */
export function fixtureServer(size = 'small') {
  return {
    rootDir,
    dev: true,
    serverStartTimeout: 180_000,
    setupTimeout: 200_000,
    env: {
      NUXT_APP_SECRET: 'playwright-test-secret-that-is-long-enough',
      NUXT_PUBLIC_GIFTS_API_BASE: `/_fixtures/api/${size}`,
    },
  }
}

export async function fixtureGifts(request: APIRequestContext, size = 'small'): Promise<Gift[]> {
  const page = await request.get(`/_fixtures/api/${size}/gifts?limit=100`)
  return (await page.json() as GiftPage).items
}

export async function fixtureTree(request: APIRequestContext, size = 'small'): Promise<TreeSnapshot> {
  return await (await request.get(`/_fixtures/api/${size}/tree`)).json() as TreeSnapshot
}

/** Every login the fixtures can produce, to prove that a page shows none of them. */
export async function fixtureLogins(request: APIRequestContext, size = 'small'): Promise<string[]> {
  const logins = new Set<string>()
  let cursor: string | null = null
  do {
    const response = await request.get(`/_fixtures/api/${size}/gifts?limit=100${cursor ? `&cursor=${cursor}` : ''}`)
    const page = await response.json() as GiftPage
    for (const gift of page.items) {
      if (gift.anonymous) continue
      logins.add(gift.to.login)
      logins.add(gift.from.login)
    }
    cursor = page.nextCursor
  } while (cursor)
  return [...logins]
}
