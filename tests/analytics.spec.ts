import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page } from '@playwright/test'
import { rootDir } from './helpers'

const SCRIPT = '/_vercel/insights/script.js'

// The build-time condition, a Vercel production deployment, sets this flag.
test.use({
  nuxt: {
    rootDir,
    env: {
      NUXT_APP_SECRET: 'playwright-test-secret-that-is-long-enough',
      NUXT_PUBLIC_GIFTS_API_BASE: '/_fixtures/api/small',
      NUXT_PUBLIC_VERCEL_ANALYTICS: 'true',
    },
  },
})

type Hook = (event: { type: string, url: string }) => { type: string, url: string } | null

/** The `beforeSend` hooks the page registered with Vercel Web Analytics, the first applied to `events`. */
function rewrite(page: Page, events: { type: string, url: string }[]) {
  return page.evaluate((events) => {
    const queue = (window as unknown as { vaq?: [string, unknown][] }).vaq ?? []
    const hooks = queue.filter(([name]) => name === 'beforeSend').map(([, hook]) => hook as Hook)
    return { hooks: hooks.length, events: events.map(event => hooks[0]?.(event)) }
  }, events)
}

test('loads Vercel Web Analytics from the site itself and reports pages without gift IDs or queries', async ({ page, goto }) => {
  const requested: string[] = []
  page.on('request', request => requested.push(request.url()))
  await page.route(`**${SCRIPT}`, route => route.fulfill({ contentType: 'text/javascript', body: '' }))
  await goto('/privacy', { waitUntil: 'hydration' })

  const script = page.locator('script[src^="/_vercel/"]')
  await expect(script).toHaveCount(1)
  expect(await script.getAttribute('src')).toBe(SCRIPT)
  const origin = new URL(page.url()).origin
  await expect.poll(() => requested).toContain(`${origin}${SCRIPT}`)
  expect(requested.filter(url => new URL(url).origin !== origin)).toEqual([])

  const { hooks, events } = await rewrite(page, [
    { type: 'pageview', url: `${origin}/gift/abc?x=1` },
    { type: 'pageview', url: `${origin}/?gift=abc` },
    { type: 'event', url: `${origin}/me` },
  ])
  expect(hooks).toBe(1)
  expect(events).toEqual([
    { type: 'pageview', url: `${origin}/gift/[id]` },
    { type: 'pageview', url: `${origin}/` },
    null,
  ])
})
