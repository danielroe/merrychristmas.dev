import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page } from '@playwright/test'
import { fakeGitHubServer } from './support/fake-github'

const server = fakeGitHubServer('prefetch')
test.use({ nuxt: server.nuxt })

/** The scripts a page's server render asks the browser to preload. */
async function preloadedScripts(page: Page, path: string) {
  const html = await (await page.request.get(path)).text()
  return new Set([...html.matchAll(/<link\b[^>]*\brel="modulepreload"[^>]*>/g)].map(([tag]) => /\bhref="([^"]+)"/.exec(tag)![1]!))
}

test('the home panel\'s link to /discover fetches its route without any interaction', async ({ page }) => {
  const home = await preloadedScripts(page, '/')
  const discover = [...await preloadedScripts(page, '/discover')].filter(href => !home.has(href))
  expect(discover.length).toBeGreaterThan(0)

  const requested = new Set<string>()
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname.endsWith('.js')) requested.add(url.pathname)
  })
  await page.goto('/')
  await expect(page.getByRole('main').getByRole('link', { name: 'Make a gift', exact: true })).toBeVisible()
  await expect.poll(() => discover.filter(href => !requested.has(href))).toEqual([])
})
