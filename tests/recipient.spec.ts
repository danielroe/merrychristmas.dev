import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@nuxt/test-utils/playwright'
import { api, fakeGitHubServer, signIn } from './support/fake-github'

const server = fakeGitHubServer('recipient-page')
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\/(avatars\.githubusercontent\.com|github\.com)\//, route => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
})

function meta(html: string, attribute: 'name' | 'property', key: string) {
  const tag = new RegExp(`<meta[^>]*\\b${attribute}="${key}"[^>]*>`).exec(html)?.[0]
  return tag?.match(/\bcontent="([^"]*)"/)?.[1]
}

function ogImagePath(html: string): string {
  return new URL(meta(html, 'property', 'og:image')!.replaceAll('&amp;', '&')).pathname
}

test('has no page for a login with no public gifts', async ({ request }) => {
  expect((await request.get('/to/maintainer-one')).status()).toBe(404)
  expect((await request.get('/to/no-such-account')).status()).toBe(404)
  expect((await request.get('/to/not-a-login!')).status()).toBe(404)
  expect((await request.get('/api/people/maintainer-one')).status()).toBe(404)
})

test('lists the gifts a recipient received, with the sponsor action and a share image that follows the page', async ({ page, request }) => {
  await signIn(page, 'alice')
  const ref = (await api(page, 'GET', '/api/account/sponsorships')).json.find((s: { to: { login: string } }) => s.to.login === 'maintainer-one').id
  expect((await api(page, 'POST', '/api/account/presents', { presents: [{ id: ref, anonymous: false }] })).json.placed).toEqual([ref])
  await signIn(page, 'bob')
  expect((await api(page, 'POST', '/api/account/ornaments', { to: 'maintainer-one', message: 'thanks', anonymous: false })).status).toBe(201)

  await page.goto('/to/maintainer-one')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Gifts for maintainer-one')
  await expect(page.locator('#gifts')).toHaveText('2 gifts.')
  await expect(page.getByRole('main')).toContainText('1 present and 1 ornament for maintainer-one.')
  await expect(page.getByRole('link', { name: 'Sponsor maintainer-one on GitHub' })).toHaveAttribute('href', 'https://github.com/sponsors/maintainer-one')
  await expect(page.getByRole('link', { name: 'Find the people you depend on' })).toHaveAttribute('href', '/discover')

  const cards = page.locator('.gift-card')
  await expect(cards).toHaveCount(2)
  await expect(cards.filter({ hasText: 'Present for maintainer-one' })).toContainText('alice')
  await expect(cards.filter({ hasText: 'Ornament for maintainer-one' })).toContainText('bob')
  await expect(cards.first().getByRole('link', { name: 'All gifts for maintainer-one' })).toHaveCount(0)

  const url = new URL('/to/maintainer-one', page.url()).href
  const bluesky = new URL((await page.getByRole('link', { name: /Share on Bluesky/ }).getAttribute('href'))!)
  expect(`${bluesky.origin}${bluesky.pathname}`).toBe('https://bsky.app/intent/compose')
  expect(bluesky.searchParams.get('text')).toBe(`Look what’s under the tree for maintainer-one this Christmas 🎄\n\n${url}`)
  const x = new URL((await page.getByRole('link', { name: /Share on X/ }).getAttribute('href'))!)
  expect(`${x.origin}${x.pathname}`).toBe('https://x.com/intent/post')
  expect(x.searchParams.get('text')).toBe(`Look what’s under the tree for maintainer-one this Christmas 🎄\n\n${url}`)

  const shareBox = (await page.locator('.person__share').boundingBox())!
  const linksBox = (await page.locator('.person__share .share-links__links').boundingBox())!
  const padBottom = await page.locator('.person__share').evaluate(el => Number.parseFloat(getComputedStyle(el).paddingBottom) + Number.parseFloat(getComputedStyle(el).borderBottomWidth))
  expect(Math.abs((shareBox.y + shareBox.height - padBottom) - (linksBox.y + linksBox.height))).toBeLessThanOrEqual(1)

  const html = await (await request.get('/to/maintainer-one')).text()
  const description = '1 present and 1 ornament for maintainer-one under the merrychristmas.dev tree.'
  expect(html).toContain('<title>Gifts for maintainer-one')
  expect(meta(html, 'name', 'description')).toBe(description)
  expect(meta(html, 'property', 'og:title')).toBe('Gifts for maintainer-one')
  expect(meta(html, 'property', 'og:description')).toBe(description)
  expect(meta(html, 'property', 'og:image:alt')).toBe('1 present and 1 ornament for maintainer-one under a pixel-art Christmas tree.')
  const imagePath = ogImagePath(html)
  const image = await request.get(imagePath)
  expect(image.status(), imagePath).toBe(200)
  expect(image.headers()['content-type']).toContain('image/png')
  const png = await image.body()
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630])

  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).options({ rules: { 'label-content-name-mismatch': { enabled: true } } }).analyze()
  expect(results.violations.map(v => v.id)).toEqual([])
})

test('finds the same page whatever the case of the login, and shares it in the first person for the recipient', async ({ page, request }) => {
  const upper = await request.get('/to/Maintainer-One', { maxRedirects: 0 })
  expect(upper.status()).toBe(302)
  expect(upper.headers().location).toBe('/to/maintainer-one')
  await page.goto('/to/Maintainer-One')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Gifts for maintainer-one')
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/to\/maintainer-one$/)

  await signIn(page, 'maintainer-one')
  await page.goto('/to/maintainer-one')
  const bluesky = new URL((await page.getByRole('link', { name: /Share on Bluesky/ }).getAttribute('href'))!)
  expect(bluesky.searchParams.get('text')).toBe(`Look what’s under the tree for me this Christmas 🎄\n\n${new URL('/to/maintainer-one', page.url()).href}`)
})

test('links to a recipient\'s page from the gift they were given', async ({ page, request }) => {
  const gift = (await (await request.get('/api/people/maintainer-one')).json() as { items: { id: string }[] }).items[0]!
  await page.goto(`/gift/${gift.id}`)
  await expect(page.getByRole('link', { name: 'All gifts for maintainer-one' })).toHaveAttribute('href', '/to/maintainer-one')
  await expect(page.getByRole('link', { name: 'Sponsor maintainer-one on GitHub' })).toHaveAttribute('href', 'https://github.com/sponsors/maintainer-one')
})

test('drops a removed gift and redraws the page image without it, until the recipient turns gifts off and the image goes too', async ({ page, request }) => {
  const before = await request.get('/to/maintainer-one')
  expect(before.status()).toBe(200)
  const imagePath = ogImagePath(await before.text())
  const image = await request.get(imagePath)
  expect(image.status()).toBe(200)
  const drawn = await image.body()
  expect((await (await request.get(imagePath)).body()).equals(drawn)).toBe(true)

  await signIn(page, 'maintainer-one')
  const section = page.getByRole('region', { name: 'Gifts for you' })
  await expect(section.locator('.gift-card')).toHaveCount(2, { timeout: 30_000 })
  const present = section.getByRole('listitem').filter({ hasText: 'Present for maintainer-one' })
  await present.getByRole('button', { name: 'Remove the present for maintainer-one' }).click()
  await present.getByRole('button', { name: 'Yes, remove it' }).click()
  await expect(present).toHaveCount(0)

  await page.goto('/to/maintainer-one')
  await expect(page.getByRole('main')).toContainText('1 ornament for maintainer-one.')
  await expect(page.getByRole('main')).not.toContainText('Present for maintainer-one')
  const redrawn = await request.get(imagePath)
  expect(redrawn.status()).toBe(200)
  expect((await redrawn.body()).equals(drawn)).toBe(false)

  await page.goto('/me')
  await section.getByRole('switch', { name: 'No gifts for me' }).click()
  await section.getByRole('button', { name: 'Yes, remove them' }).click()
  await expect(section).toContainText('You have turned gifts off.')
  expect((await request.get('/to/maintainer-one')).status()).toBe(404)
  expect((await request.get(imagePath)).status()).toBe(404)
})
