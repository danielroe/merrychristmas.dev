import { createHash } from 'node:crypto'
import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page } from '@playwright/test'
import { WORDMARK, WORDMARK_GLYPHS } from '../shared/utils/wordmark'
import { rootDir } from './helpers'

test.describe.configure({ mode: 'serial' })

test.use({
  nuxt: {
    rootDir,
    env: {
      NUXT_APP_SECRET: 'playwright-test-secret-that-is-long-enough',
      NUXT_PUBLIC_GIFTS_API_BASE: '/_fixtures/api/small',
    },
  },
})

test('fixture routes are not reachable in a production build', async ({ request }) => {
  for (const path of [
    '/_fixtures/api/small/tree',
    '/_fixtures/api/small/gifts',
    '/_fixtures/api/large/gifts/0123456789abcdef0123',
    '/_fixtures/avatars/mitten.svg',
  ]) {
    const response = await request.get(path)
    expect(response.status(), path).toBe(404)
    expect(response.headers()['content-type'] ?? '', path).not.toContain('application/json')
  }
})

test('the tree reports a failed API instead of drawing nothing', async ({ page, goto }) => {
  await goto('/', { waitUntil: 'hydration' })
  await expect(page.getByRole('alert')).toContainText('The tree could not be loaded')
  await expect(page.getByRole('link', { name: 'See all gifts' })).toBeVisible()
})

test('site metadata points at merrychristmas.dev', async ({ page, goto, request }) => {
  await goto('/', { waitUntil: 'hydration' })
  await expect(page).toHaveTitle(/merrychristmas\.dev/)
  const ogImage = await page.locator('meta[property="og:image"]').first().getAttribute('content')
  expect(ogImage).toMatch(/^https:\/\/merrychristmas\.dev\/_og\//)
  const description = await page.locator('meta[name="description"]').getAttribute('content')
  expect(description).toBe('Thank the people behind your dependencies.')
  const robots = await request.get('/robots.txt')
  expect(await robots.text()).toMatch(/^User-agent: \*$/m)
  expect((await request.get('/favicon.svg')).status()).toBe(200)
})

/** Every web font face on the page, read from its `@font-face` rules. */
function fontFaces(page: Page) {
  return page.evaluate(() => [...document.styleSheets].flatMap((sheet) => {
    try {
      return [...sheet.cssRules]
    }
    catch {
      return []
    }
  }).filter((rule): rule is CSSFontFaceRule => rule instanceof CSSFontFaceRule)
    .map(rule => ({ family: rule.style.getPropertyValue('font-family').replaceAll('"', ''), src: rule.style.getPropertyValue('src'), unicodeRange: rule.style.getPropertyValue('unicode-range') }))
    .filter(face => !face.family.includes(' Fallback: ')))
}

test('serves every font from the site itself, in subsets, and an English page downloads only the Latin ones', async ({ page, goto, request }) => {
  const fonts: URL[] = []
  page.on('request', (request) => {
    if (request.resourceType() === 'font' || /\.(woff2?|ttf|otf)(\?|$)/.test(request.url())) fonts.push(new URL(request.url()))
  })
  await goto('/privacy', { waitUntil: 'hydration' })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForLoadState('networkidle')

  const faces = await fontFaces(page)
  expect(new Set(faces.map(face => face.family))).toEqual(new Set(['Jacquard 24', 'Jersey 10', 'Atkinson Hyperlegible Next']))
  const files = new Map<string, string>()
  for (const face of faces) {
    expect(face.unicodeRange, face.family).not.toBe('')
    const url = /url\("?([^")]+)"?\)/.exec(face.src)?.[1]
    expect(url, face.family).toMatch(/^\/_nuxt\/fonts\/[\w-]+\.woff2$/)
    files.set(url!, face.unicodeRange)
  }
  for (const url of files.keys()) {
    const response = await request.get(url)
    expect(response.status(), url).toBe(200)
    expect(response.headers()['content-type'], url).toBe('font/woff2')
    expect((await response.body()).length, url).toBeGreaterThan(1000)
  }

  expect(fonts.length).toBeGreaterThan(0)
  for (const font of fonts) {
    expect(font.origin, font.href).toBe(new URL(page.url()).origin)
    expect(files.get(font.pathname), font.href).toMatch(/^U\+0-FF\b|^U\+0000-00FF\b|^U\+\?\?,/i)
  }
})

test('sets only characters the wordmark\'s font file keeps, on every page', async ({ page }) => {
  for (const path of ['/', '/gifts', '/privacy', '/me', '/discover', '/not-a-page']) {
    await page.goto(path)
    const text = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('body *')]
      .filter(el => getComputedStyle(el).fontFamily.startsWith('"Jacquard 24"'))
      .flatMap(el => [...el.childNodes].filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.textContent!.trim())))
    expect(text.join(''), path).toBe(WORDMARK.name + WORDMARK.domain)
    expect([...text.join('')].filter(c => !WORDMARK_GLYPHS.includes(c)), path).toEqual([])
  }
})

test('the share images draw the wordmark with Fontsource\'s file of Jacquard 24', async ({ request }) => {
  const response = await request.get('/_og-static-fonts/Jacquard_24-400-normal.ttf')
  expect(response.status()).toBe(200)
  expect(createHash('sha256').update(await response.body()).digest('hex')).toBe('3da35f84caedc394bd4496cf89512ad8ababf7afcf6f87d337ef605680183874')
})

test('font files are cached as immutable, under names that change with their contents', async ({ page, goto, request }) => {
  await goto('/privacy', { waitUntil: 'hydration' })
  const url = /url\("?([^")]+)"?\)/.exec((await fontFaces(page))[0]!.src)![1]!
  const response = await request.get(url)
  expect(response.headers()['cache-control']).toBe('public, max-age=31536000, immutable')
})

test('the discover page leaves its lockfile parsers unloaded until there is something to read', async ({ page, goto }) => {
  const parsers: string[] = []
  page.on('response', async (response) => {
    if (!response.url().endsWith('.js')) return
    if ((await response.text()).includes('This is not a pnpm-lock.yaml')) parsers.push(response.url())
  })
  await goto('/discover', { waitUntil: 'hydration' })
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(500)
  expect(parsers).toEqual([])
})

test('each web font has a fallback sized to match it while it loads', async ({ page, goto }) => {
  await goto('/privacy', { waitUntil: 'hydration' })
  const { stacks, fallbacks } = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement)
    return {
      stacks: ['body', 'display', 'wordmark'].map(name => root.getPropertyValue(`--font-${name}`)),
      fallbacks: [...document.fonts].filter(face => face.family.includes(' Fallback: ')).map(face => ({ family: face.family.replaceAll('"', ''), sizeAdjust: face.sizeAdjust })),
    }
  })
  for (const [stack, family] of [[stacks[0], 'Atkinson Hyperlegible Next'], [stacks[1], 'Jersey 10'], [stacks[2], 'Jacquard 24']] as const) {
    expect(stack).toMatch(new RegExp(`^"${family}", "${family} Fallback: `))
    expect(fallbacks.filter(face => face.family.startsWith(`${family} Fallback: `) && face.sizeAdjust !== '100%').length, family).toBeGreaterThan(0)
  }
})
