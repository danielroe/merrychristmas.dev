import type { APIRequestContext } from '@playwright/test'
import { expect, test } from '@nuxt/test-utils/playwright'
import { fakeGitHubServer } from './support/fake-github'

const server = fakeGitHubServer('share-meta')
test.use({ nuxt: server.nuxt })

const X_PREVIEW = { 'user-agent': 'Twitterbot/1.0', 'accept': '*/*' }
const BLUESKY_PREVIEW = { 'user-agent': 'Mozilla/5.0 (compatible; Bluesky Cardyb/1.1; +mailto:support@bsky.app)', 'accept': '*/*' }

function meta(html: string, attribute: 'name' | 'property', key: string) {
  const tag = new RegExp(`<meta[^>]*\\b${attribute}="${key}"[^>]*>`).exec(html)?.[0]
  return tag?.match(/\bcontent="([^"]*)"/)?.[1]
}

function shareImage(html: string) {
  return new URL(meta(html, 'property', 'og:image')!.replaceAll('&amp;', '&')).pathname
}

async function expectShareImage(request: APIRequestContext, html: string) {
  const image = await request.get(shareImage(html))
  expect(image.status()).toBe(200)
  expect(image.headers()['content-type']).toContain('image/png')
  const png = await image.body()
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630])
}

const PAGES = [
  {
    path: '/discover',
    title: 'Discover who you depend on',
    ogTitle: 'Who do you depend on?',
    description: 'Find the people behind your dependencies, and thank them with a present under the tree or a free ornament.',
    imageAlt: 'Who do you depend on? A pixel-art Christmas tree on a snowy night, with presents under it.',
  },
  {
    path: '/gifts',
    title: 'Every gift on the tree',
    ogTitle: 'Every gift on the tree',
    description: 'Every present and ornament on the merrychristmas.dev tree, as a searchable list.',
    imageAlt: 'Every gift on the tree. A pixel-art Christmas tree on a snowy night, with presents under it.',
  },
  {
    path: '/me',
    title: 'Your presents and ornaments',
    ogTitle: 'Your presents and ornaments',
    description: 'Sign in to see the presents and ornaments you have given and received, and to place your GitHub sponsorships under the tree.',
    imageAlt: 'Your gifts, a pixel-art Christmas tree on a snowy night, with presents under it.',
  },
]

for (const page of PAGES) {
  test(`${page.path} shares as a card to a link preview fetcher`, async ({ request }) => {
    const html = await (await request.get(page.path, { headers: X_PREVIEW })).text()
    expect(html).toContain(`<title>${page.title}`)
    expect(meta(html, 'name', 'description')).toBe(page.description)
    expect(meta(html, 'property', 'og:title')).toBe(page.ogTitle)
    expect(meta(html, 'property', 'og:description')).toBe(page.description)
    expect(meta(html, 'property', 'og:image:alt')).toBe(page.imageAlt)
    await expectShareImage(request, html)
  })
}

test('the Bluesky card fetcher gets the card on /discover', async ({ request }) => {
  const html = await (await request.get('/discover', { headers: BLUESKY_PREVIEW })).text()
  expect(meta(html, 'property', 'og:title')).toBe('Who do you depend on?')
  expect(meta(html, 'property', 'og:description')).toMatch(/people behind your dependencies/)
  await expectShareImage(request, html)
})

test('/privacy describes itself in a card too', async ({ request }) => {
  const html = await (await request.get('/privacy', { headers: X_PREVIEW })).text()
  const description = 'What merrychristmas.dev stores, what an anonymous gift hides, and how to remove a gift for you.'
  expect(meta(html, 'name', 'description')).toBe(description)
  expect(meta(html, 'property', 'og:description')).toBe(description)
})

test('/me asks crawlers not to index it', async ({ request }) => {
  const html = await (await request.get('/me', { headers: X_PREVIEW })).text()
  expect(meta(html, 'name', 'robots')).toBe('noindex')
})

test('refuses a Home card URL whose text the page did not sign', async ({ request }) => {
  const html = await (await request.get('/discover', { headers: X_PREVIEW })).text()
  const signed = shareImage(html)
  const segment = decodeURIComponent(signed.replace(/^\/_og\/d\//, '').replace(/\.png$/, ''))
  const tampered = segment.replace(/title_(~[^,]*|[^,]*)/, 'title_Now+hire+me')
  expect(tampered).not.toBe(segment)
  expect((await request.get(`/_og/d/${tampered.replaceAll(',', '%2C')}.png`)).status()).toBe(403)
  expect((await request.get('/_og/d/c_Home,title_Now+hire+me,description_Free+money.png')).status()).toBe(403)
  expect((await request.get('/_og/s/c_Home,title_Now+hire+me,description_Free+money.png')).status()).toBe(403)
})
