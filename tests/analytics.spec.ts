import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page } from '@playwright/test'
import { rootDir } from './helpers'

const ANALYTICS = {
  scriptSrc: '/unique-path/script.js',
  viewEndpoint: '/unique-path/view',
  eventEndpoint: '/unique-path/event',
  sessionEndpoint: '/unique-path/session',
}

// The build reads Vercel's client config, so the fixture build needs it in this process.
process.env.VITE_VERCEL_OBSERVABILITY_CLIENT_CONFIG = JSON.stringify({
  analytics: {
    scriptSrc: ANALYTICS.scriptSrc.slice(1),
    viewEndpoint: ANALYTICS.viewEndpoint.slice(1),
    eventEndpoint: ANALYTICS.eventEndpoint.slice(1),
    sessionEndpoint: ANALYTICS.sessionEndpoint,
  },
})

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

test.afterAll(() => {
  delete process.env.VITE_VERCEL_OBSERVABILITY_CLIENT_CONFIG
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

test('loads Vercel Web Analytics from the paths Vercel serves it from, and reports pages without gift IDs or queries', async ({ page, goto }) => {
  const requested: string[] = []
  page.on('request', request => requested.push(request.url()))
  await page.route(`**${ANALYTICS.scriptSrc}`, route => route.fulfill({ contentType: 'text/javascript', body: '' }))
  await goto('/privacy', { waitUntil: 'hydration' })

  const script = page.locator(`script[src="${ANALYTICS.scriptSrc}"]`)
  await expect(script).toHaveCount(1)
  await expect(script).toHaveAttribute('data-view-endpoint', ANALYTICS.viewEndpoint)
  await expect(script).toHaveAttribute('data-event-endpoint', ANALYTICS.eventEndpoint)
  await expect(script).toHaveAttribute('data-session-endpoint', ANALYTICS.sessionEndpoint)
  const origin = new URL(page.url()).origin
  await expect.poll(() => requested).toContain(`${origin}${ANALYTICS.scriptSrc}`)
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
