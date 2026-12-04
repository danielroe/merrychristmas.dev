import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page } from '@playwright/test'
import type { Gift } from '../shared/types/gift'
import { greetingEmoji } from '../shared/utils/share'
import { api, fakeGitHubServer, signIn } from './support/fake-github'

const server = fakeGitHubServer('loop')
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

const FIRST_LOAD_TIMEOUT = 30_000
const NODE_ID = /S_kwDO|MDExOl/
const UNKNOWN = '00000000000000000000'
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\/(avatars\.githubusercontent\.com|github\.com)\//, route => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
})

function tree(page: Page) {
  return page.getByRole('application', { name: /^Christmas tree with/ })
}

function treeTag(page: Page) {
  return page.locator('.tree-view__tag')
}

async function accountGifts(page: Page) {
  return (await api(page, 'GET', '/api/account/gifts')).json as { id: string, to: { login: string }, kind: string, anonymous: boolean, pending: boolean }[]
}

async function ogImageUrl(page: Page, id: string) {
  const html = await (await page.request.get(`/gift/${id}`)).text()
  const url = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1]
  expect(url).toBeTruthy()
  return new URL(url!.replaceAll('&amp;', '&')).pathname
}

/** The same signed image under both image routes, with commas encoded and plain. */
function imageForms(path: string) {
  const segment = /^\/_og\/d\/([^/]+)\.png$/.exec(path)![1]!
  const commas = segment.includes('%2C') ? segment.replaceAll('%2C', ',') : segment.replaceAll(',', '%2C')
  return { segment, commas }
}

function canonicalImages(path: string) {
  const { segment, commas } = imageForms(path)
  return ['d', 's'].flatMap(route => [`/_og/${route}/${segment}.png`, `/_og/${route}/${commas}.png`])
}

function imageVariants(path: string) {
  const { segment, commas } = imageForms(path)
  return ['d', 's'].flatMap(route => [segment, commas].flatMap(value => [
    `/_og/${route}/${value}`,
    `/_og/${route}/${value}/`,
    `/_og/${route}/${value}.png/`,
    ...['jpeg', 'jpg', 'webp', 'html', 'json'].map(extension => `/_og/${route}/${value}.${extension}`),
  ]))
}

async function expectGiftImages(page: Page, path: string, current: boolean) {
  for (const image of canonicalImages(path)) {
    const response = await page.request.get(image)
    expect(response.status(), image).toBe(current ? 200 : 404)
    expect(response.headers()['cache-control'], image).toBe('public, no-cache')
  }
  for (const variant of imageVariants(path)) {
    expect((await page.request.get(variant)).status(), variant).toBe(404)
  }
}

async function expectHomeImage(page: Page) {
  const html = await (await page.request.get('/')).text()
  const url = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1]
  expect(url).toBeTruthy()
  const image = await page.request.get(new URL(url!.replaceAll('&amp;', '&')).pathname)
  expect(image.status()).toBe(200)
  expect(image.headers()['content-type']).toBe('image/png')
}

const { getIslandHash } = await import(pathToFileURL(join(dirname(createRequire(import.meta.url).resolve('nuxt/package.json')), 'dist/app/island-hash.js')).href) as { getIslandHash: (input: { name: string, props: unknown }) => string }

/** The share image component rendered through Nuxt's public island endpoint, as any caller can request it. */
async function giftIsland(page: Page, id: string) {
  const name = 'OgImageGiftTakumi'
  const props = { id }
  const response = await page.request.get(`/__nuxt_island/${name}_${getIslandHash({ name, props })}.json?props=${encodeURIComponent(JSON.stringify(props))}`)
  const json = await response.json() as { id: string, html: string }
  return { status: response.status(), html: json.html, body: JSON.stringify({ ...json, id: undefined }).replaceAll(id, UNKNOWN) }
}

async function openAccountMenu(page: Page) {
  await page.getByRole('banner').locator('summary').click()
}

test('the site reads the real gift API, never the fixtures', async ({ page }) => {
  const treeRequest = page.waitForRequest(request => new URL(request.url()).pathname === '/api/tree')
  await page.goto('/')
  await treeRequest
  await expect(tree(page)).toBeVisible()
  await expect(page.getByText('Sample data for development')).toHaveCount(0)
  expect((await page.request.get('/_fixtures/api/small/tree')).status()).toBe(404)
})

test('places a present and finds it on the tree, in the list and on its page', async ({ page }) => {
  await signIn(page, 'alice')
  const sponsorships = page.getByRole('region', { name: 'Your presents' })
  await sponsorships.getByRole('button', { name: 'Place under the tree Present for maintainer-one' }).click({ timeout: FIRST_LOAD_TIMEOUT })
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText('Placed 1 present under the tree.')
  const [gift] = await accountGifts(page)
  expect(gift).toMatchObject({ kind: 'present', anonymous: false, pending: false })

  const ids = (await api(page, 'GET', '/api/tree')).json
  expect(ids.presents).toContain(gift!.id)

  await page.goto('/')
  await expect(tree(page)).toHaveAccessibleName(/presents and/)
  await page.getByRole('main').getByRole('button', { name: 'Find mine' }).click()
  await expect(treeTag(page)).toContainText('Present for maintainer-one')
  await expect(treeTag(page).getByRole('link', { name: 'Open this gift\'s page' })).toHaveAttribute('href', `/gift/${gift!.id}`)

  await page.goto('/gifts?q=maintainer-one')
  const card = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Present for maintainer-one' }) })
  await expect(card).toContainText('alice')
  await expect(card.getByRole('link', { name: 'View it: Present for maintainer-one', exact: true })).toHaveAttribute('href', `/gift/${gift!.id}`)

  const response = await page.goto(`/gift/${gift!.id}`)
  expect(response!.status()).toBe(200)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Present for maintainer-one')
  expect(await response!.text()).not.toMatch(NODE_ID)
  const draft = async (name: string) => new URL((await page.getByRole('link', { name: new RegExp(`Share on ${name}`) }).getAttribute('href'))!).searchParams.get('text')
  const url = new URL(`/gift/${gift!.id}`, page.url()).href
  const emoji = greetingEmoji(gift as unknown as Gift)
  expect(await draft('Bluesky')).toBe(`Merry Christmas @maintainer-one.bsky.social! ${emoji}\n\n${url}`)
  expect(await draft('X')).toBe(`Merry Christmas @maintainer_one! ${emoji}\n\n${url}`)
  const image = await page.request.get(await ogImageUrl(page, gift!.id))
  expect(image.status()).toBe(200)
  expect(image.headers()['content-type']).toBe('image/png')
  expect(image.headers()['cache-control']).toBe('public, no-cache')
  expect((await page.request.get(`/_og/s/c_Gift,id_${gift!.id}.png`)).status()).not.toBe(200)
  const island = await giftIsland(page, gift!.id)
  expect(island.status).toBe(200)
  expect(island.html).toContain('maintainer-one')
  expect(island.html).toContain('alice')
  for (const path of [`/_og/r/gift/${gift!.id}`, `/_og/r/gift/${gift!.id}.png`, '/_og/r/', '/_og/r.png']) {
    const resolved = await page.request.get(path, { maxRedirects: 0 })
    expect(resolved.status(), path).toBe(404)
    expect(resolved.headers()['cache-control'], path).toBe('public, no-cache')
  }
})

test('hangs an ornament and finds it on the tree, in the list and on its page', async ({ page, goto }) => {
  await signIn(page, 'bob')
  await goto('/discover', { waitUntil: 'hydration' })
  const world = JSON.parse(readFileSync(server.nuxt.env.FAKE_GITHUB_WORLD, 'utf8'))
  await page.getByLabel('Paste the file').fill(world.repos.find((r: { name: string }) => r.name === 'app').files['pnpm-lock.yaml'])
  await page.getByRole('button', { name: 'Scan the file' }).click()
  await expect(page.getByRole('region', { name: 'The people behind it' }).getByRole('status').first()).toHaveText(/^Scan finished/, { timeout: FIRST_LOAD_TIMEOUT })
  const person = page.getByRole('list', { name: 'People and organisations' }).getByRole('listitem')
    .filter({ has: page.getByRole('link', { name: 'maintainer-two', exact: true }) }).first()
  await person.getByRole('button', { name: 'Hang an ornament for maintainer-two' }).click()
  await person.getByLabel('Merry Christmas, and thank you.').check()
  await person.getByRole('button', { name: 'Hang the ornament' }).click()
  await expect(person.getByRole('heading', { name: 'Your ornament for maintainer-two is on the tree.' })).toBeFocused()
  const view = person.getByRole('link', { name: 'View your ornament for maintainer-two' })
  const id = (await view.getAttribute('href'))!.split('/').pop()!
  await expect(person.getByRole('link', { name: 'Show it on the tree' })).toHaveAttribute('href', `/?gift=${id}`)
  const share = person.getByRole('region', { name: 'Share this ornament' })
  await expect(share).toBeVisible()
  const draft = async (name: string) => new URL((await share.getByRole('link', { name: new RegExp(`Share on ${name}`) }).getAttribute('href'))!).searchParams.get('text')
  expect(await draft('Bluesky')).toContain('Merry Christmas maintainer-two!')
  expect(await draft('X')).toContain('Merry Christmas @two_x!')
  await openAccountMenu(page)
  await expect(page.getByRole('banner').getByRole('link', { name: 'Your gifts' })).toBeVisible()
  await expect(page.getByRole('banner').getByRole('button', { name: 'Find mine' })).toHaveCount(0)
  await page.keyboard.press('Escape')

  await page.goto(`/?gift=${id}`)
  await expect(treeTag(page)).toContainText('Ornament for maintainer-two')
  await page.goto('/gifts?kind=ornament')
  await expect(page.getByRole('heading', { name: 'Ornament for maintainer-two' })).toBeVisible()
  await page.goto(`/gift/${id}`)
  await expect(page.getByRole('main')).toContainText('Merry Christmas, and thank you.')
})

test('shows the tree\'s own counts, refreshes for nothing when nothing changed, and sends a star for a new gift', async ({ page }) => {
  await signIn(page, 'carol')
  await page.addInitScript(() => {
    window.__TREE_REFRESH_MS__ = 400
    window.__TREE_PERF__ = { frames: [] }
  })
  const statuses: number[] = []
  page.on('response', (response) => {
    if (new URL(response.url()).pathname === '/api/tree') statuses.push(response.status())
  })
  await page.goto('/')
  await page.waitForFunction(() => !!window.__TREE_PERF__?.ready)

  const { stats } = (await api(page, 'GET', '/api/tree')).json
  const stat = (term: string) => page.locator('.tree-stats > div').filter({ has: page.getByRole('term').filter({ hasText: term }) }).getByRole('definition')
  await expect(stat('Lights')).toHaveText(new RegExp(`^${stats.newThisChristmas} new sponsorships? this Christmas$`))
  await expect(stat('Presents')).toHaveText(new RegExp(`^${stats.presents} sponsorships? in all$`))
  await expect(stat('Ornaments')).toHaveText(new RegExp(`^${stats.ornaments} thank-yous?$`))

  await expect.poll(() => statuses.filter(status => status === 304).length).toBeGreaterThanOrEqual(2)
  expect(await page.evaluate(() => window.__TREE_PERF__?.stars ?? 0)).toBe(0)

  expect((await api(page, 'POST', '/api/account/ornaments', { to: 'maintainer-one', message: 'thanks', anonymous: false })).status).toBe(201)
  await expect(stat('Ornaments')).toHaveText(`${stats.ornaments + 1} thank-yous`)
  await expect.poll(() => page.evaluate(() => window.__TREE_PERF__?.stars ?? 0)).toBe(1)
})

test('shows a placed present on the tree from the account page', async ({ page }) => {
  await signIn(page, 'alice')
  const link = page.getByRole('region', { name: 'Your presents' }).getByRole('link', { name: 'Show it on the tree Present for maintainer-one' })
  await expect(link).toHaveAttribute('href', /^\/\?gift=[0-9a-f]{20}$/, { timeout: FIRST_LOAD_TIMEOUT })
  await link.click()
  await expect(page).toHaveURL(/\/\?gift=[0-9a-f]{20}$/)
  await expect(treeTag(page)).toContainText('Present for maintainer-one')
  await expect(tree(page)).toBeFocused()
})

test('an anonymous present stays absent publicly, and its page and image are an unknown gift\'s', async ({ page, request }) => {
  await signIn(page, 'alice')
  const sponsorships = page.getByRole('region', { name: 'Your presents' })
  await sponsorships.locator('.items > li').filter({ hasText: 'tiny-org' }).getByRole('checkbox', { name: 'Place anonymously' }).check({ timeout: FIRST_LOAD_TIMEOUT })
  await sponsorships.getByRole('button', { name: 'Place under the tree Present for tiny-org' }).click()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText('Placed 1 present under the tree. It will appear there within a few hours.')
  const pending = (await accountGifts(page)).find(g => g.to.login === 'tiny-org')!
  expect(pending).toMatchObject({ anonymous: true, pending: true })

  const tree = (await api(page, 'GET', '/api/tree')).json
  expect([...tree.presents, ...tree.ornaments]).not.toContain(pending.id)
  expect((await api(page, 'GET', '/api/gifts?limit=100')).text).not.toContain(pending.id)
  expect((await api(page, 'GET', `/api/gifts/${pending.id}`)).status).toBe(404)

  const [pendingPage, unknownPage] = await Promise.all([request.get(`/gift/${pending.id}`), request.get(`/gift/${UNKNOWN}`)])
  expect(pendingPage.status()).toBe(404)
  expect(unknownPage.status()).toBe(404)
  expect((await pendingPage.text()).replaceAll(pending.id, UNKNOWN)).toBe(await unknownPage.text())

  const [pendingImage, unknownImage] = await Promise.all([
    page.request.get(`/_og/d/c_Gift,id_${pending.id}.png`),
    page.request.get(`/_og/d/c_Gift,id_${UNKNOWN}.png`),
  ])
  expect(pendingImage.status()).toBe(404)
  expect(unknownImage.status()).toBe(404)
  expect(await pendingImage.text()).toBe(await unknownImage.text())

  const [pendingIsland, unknownIsland] = await Promise.all([giftIsland(page, pending.id), giftIsland(page, UNKNOWN)])
  expect(pendingIsland.status).toBe(unknownIsland.status)
  expect(pendingIsland.body).toBe(unknownIsland.body)
  expect(pendingIsland.html).not.toMatch(/tiny-org|alice|Santa/)

  await page.goto('/gifts')
  await expect(page.getByRole('main')).not.toContainText('tiny-org')
})

async function senderImageUrl(page: Page, login: string) {
  const html = await (await page.request.get(`/from/${login}`)).text()
  const url = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1]
  expect(url).toBeTruthy()
  return new URL(url!.replaceAll('&amp;', '&')).pathname
}

test('a sender\'s page lists their open presents and never an anonymous one', async ({ page, request }) => {
  const response = await request.get('/from/Alice')
  expect(response.status()).toBe(200)
  const html = await response.text()
  expect(html).toContain('Presents from alice')
  expect(html).toContain('maintainer-one')
  expect(html).not.toContain('tiny-org')
  expect(html).toMatch(/<meta name="robots" content="noindex/)
  expect(html).not.toMatch(NODE_ID)

  const sender = await request.get('/api/senders/alice')
  expect(sender.status()).toBe(200)
  expect(await sender.json()).toMatchObject({ sender: { login: 'alice' }, total: 1, presents: [{ to: { login: 'maintainer-one' } }] })
  expect(await sender.text()).not.toContain('tiny-org')

  const image = await request.get(await senderImageUrl(page, 'alice'))
  expect(image.status()).toBe(200)
  expect(image.headers()['content-type']).toBe('image/png')
  expect(image.headers()['cache-control']).toBe('public, no-cache')
  const png = await image.body()
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630])

  // bob has hung an open ornament and placed no open present, so the ornament gives him a page.
  const bob = await request.get('/from/bob')
  expect(bob.status()).toBe(200)
  expect(await bob.text()).toContain('Ornaments from bob')

  for (const path of ['/from/nobody-here', '/from/not--valid', '/api/senders/nobody-here', '/api/senders/not--valid', '/_og/d/c_Presents,login_nobody-here.png', '/_og/s/c_Presents,login_not--valid.png']) {
    expect((await request.get(path)).status(), path).toBe(404)
  }
})

test('switching a present\'s mode stops its old page and share image at once', async ({ page }) => {
  await signIn(page, 'alice')
  const open = (await accountGifts(page)).find(g => g.to.login === 'maintainer-one')!
  const image = await ogImageUrl(page, open.id)
  const senderImage = await senderImageUrl(page, 'alice')
  await expectGiftImages(page, image, true)
  expect((await page.request.get(senderImage)).status()).toBe(200)
  const sharePresents = page.getByRole('region', { name: 'Your presents' }).getByRole('link', { name: 'Share my presents' })
  await expect(sharePresents).toHaveAttribute('href', '/from/alice')

  const tree = page.getByRole('region', { name: 'Your presents' })
  await tree.getByRole('button', { name: 'Make anonymous Present for maintainer-one' }).click()
  await tree.getByRole('button', { name: 'Make it anonymous' }).click()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText(/^It is anonymous now/)
  expect((await page.request.get(`/gift/${open.id}`)).status()).toBe(404)
  await expectGiftImages(page, image, false)
  await expectHomeImage(page)
  expect((await giftIsland(page, open.id)).body).toBe((await giftIsland(page, UNKNOWN)).body)
  expect((await page.request.get('/from/alice')).status()).toBe(404)
  expect((await page.request.get('/api/senders/alice')).status()).toBe(404)
  expect((await page.request.get(senderImage)).status()).toBe(404)
  await expect(sharePresents).toHaveCount(0)

  await tree.getByRole('button', { name: 'Make public Present for maintainer-one' }).click()
  await tree.getByRole('button', { name: 'Make it public' }).click()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText('It is public now, with a new link.')
  expect((await page.request.get(`/gift/${open.id}`)).status()).toBe(200)
  await expectGiftImages(page, image, true)
  expect((await page.request.get('/from/alice')).status()).toBe(200)
  expect((await page.request.get(senderImage)).status()).toBe(200)
  await expect(sharePresents).toHaveAttribute('href', '/from/alice')
})

test('a recipient removing a gift stops its share image at once', async ({ page }) => {
  await signIn(page, 'maintainer-one')
  const { gifts } = (await api(page, 'GET', '/api/account/received')).json as { gifts: { id: string, kind: string, from?: { login: string } }[] }
  const ornament = gifts.find(gift => gift.kind === 'ornament' && gift.from?.login === 'carol')!
  const image = await ogImageUrl(page, ornament.id)
  await expectGiftImages(page, image, true)

  expect((await api(page, 'DELETE', `/api/account/received/${ornament.id}`)).status).toBe(204)
  expect((await page.request.get(`/gift/${ornament.id}`)).status()).toBe(404)
  await expectGiftImages(page, image, false)
  expect((await giftIsland(page, ornament.id)).body).toBe((await giftIsland(page, UNKNOWN)).body)
  await expectHomeImage(page)
})

test('removing a present stops its page, image and list entry at once', async ({ page }) => {
  await signIn(page, 'alice')
  const open = (await accountGifts(page)).find(g => g.to.login === 'maintainer-one')!
  const image = await ogImageUrl(page, open.id)

  const tree = page.getByRole('region', { name: 'Your presents' })
  await tree.getByRole('button', { name: 'Remove Present for maintainer-one' }).click()
  await tree.getByRole('button', { name: 'Yes, remove it' }).click()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText('Removed from the tree.')

  expect((await page.request.get(`/gift/${open.id}`)).status()).toBe(404)
  expect((await page.request.get(image)).status()).toBe(404)
  expect((await giftIsland(page, open.id)).body).toBe((await giftIsland(page, UNKNOWN)).body)
  expect((await api(page, 'GET', '/api/tree')).json.presents).not.toContain(open.id)
  await page.goto('/gifts?q=maintainer-one')
  await expect(page.getByRole('heading', { name: 'Present for maintainer-one' })).toHaveCount(0)
})

test('the image route refuses a purge in the query string', async ({ page }) => {
  const response = await page.request.get(`/_og/d/c_Home.png?purge=${encodeURIComponent(server.nuxt.env.NUXT_APP_SECRET)}`)
  expect(response.status()).toBe(404)
})
