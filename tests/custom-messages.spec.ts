import { readFileSync } from 'node:fs'
import { expect, test } from '@nuxt/test-utils/playwright'
import { siteTheme } from '../shared/utils/art/style'
import { FAKE_GATEWAY_KEY } from '../test/fixtures/github/fake-github'
import { api, fakeGitHubServer, signIn } from './support/fake-github'

const server = fakeGitHubServer('custom-messages', {
  NUXT_PUBLIC_CUSTOM_MESSAGES: 'true',
  NUXT_ADMIN_ACCOUNT_IDS: '1001',
  AI_GATEWAY_API_KEY: FAKE_GATEWAY_KEY,
})
server.updateWorld((world) => {
  world.accounts.find(a => a.login === 'erin')!.createdAt = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString()
})
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

const FIRST_LOAD_TIMEOUT = 30_000
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\/(avatars\.githubusercontent\.com|github\.com)\//, route => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
})

test('a sender writes their own message, which the tree shows with their name', async ({ page, goto }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await signIn(page, 'bob')
  await goto('/discover', { waitUntil: 'hydration' })
  const world = JSON.parse(readFileSync(server.nuxt.env.FAKE_GITHUB_WORLD, 'utf8'))
  await page.getByLabel('Paste the file').fill(world.repos.find((r: { name: string }) => r.name === 'app').files['pnpm-lock.yaml'])
  await page.getByRole('button', { name: 'Scan the file' }).click()
  await expect(page.getByRole('region', { name: 'The people behind it' }).getByRole('status').first()).toHaveText(/^Scan finished/, { timeout: FIRST_LOAD_TIMEOUT })
  const person = page.getByRole('list', { name: 'People and organisations' }).getByRole('listitem')
    .filter({ has: page.getByRole('link', { name: 'maintainer-two', exact: true }) }).first()
  await person.getByRole('button', { name: 'Hang an ornament for maintainer-two' }).click()

  const anonymous = person.getByLabel('Hang it anonymously')
  await anonymous.check()
  await person.getByLabel('Write your own').check()
  const text = person.getByRole('textbox', { name: 'Your message' })
  await expect(text).toBeFocused()
  await expect(anonymous).not.toBeChecked()
  await expect(anonymous).toBeDisabled()

  await text.fill('Your library is useless.')
  await person.getByRole('button', { name: 'Hang the ornament' }).click()
  await expect(person.getByRole('alert')).toHaveText('That message cannot be used. Ornament messages need to be a kind thank-you.')

  await text.fill('Thanks! More at www.example.test')
  await person.getByRole('button', { name: 'Hang the ornament' }).click()
  await expect(person.getByRole('alert')).toHaveText('Messages cannot include links.')
  await expect(text).toBeFocused()

  await text.fill('Your\u200B docs got me through my first job.')
  await person.getByRole('button', { name: 'Hang the ornament' }).click()
  await expect(person.getByRole('heading', { name: 'Your ornament for maintainer-two is on the tree.' })).toBeFocused()
  await expect(person.locator('.tree-tag')).toContainText('\u201cYour docs got me through my first job.\u201d')
  await expect(person.getByRole('region', { name: 'Share this ornament' })).toBeVisible()
  const view = person.getByRole('link', { name: 'View your ornament for maintainer-two' })
  await view.click()
  await expect(page.getByText('\u201cYour docs got me through my first job.\u201d')).toBeVisible()

  const gifts = await api(page, 'GET', '/api/gifts?kind=ornament')
  expect(gifts.json.items).toEqual([expect.objectContaining({ anonymous: false, from: expect.objectContaining({ login: 'bob' }), message: 'thanks', customMessage: 'Your docs got me through my first job.' })])
})

test('refuses an anonymous message of the sender\'s own, and one from a new account', async ({ page }) => {
  await signIn(page, 'carol')
  const anonymous = await api(page, 'POST', '/api/account/ornaments', { to: 'helper', customMessage: 'Thank you!', anonymous: true })
  expect(anonymous.status).toBe(400)
  expect(anonymous.json.message).toBe('Anonymous ornaments use one of the preset messages.')
  expect((await api(page, 'POST', '/api/account/ornaments', { to: 'helper', message: 'thanks', customMessage: 'Thank you!', anonymous: false })).status).toBe(400)

  await signIn(page, 'erin')
  const young = await api(page, 'POST', '/api/account/ornaments', { to: 'helper', customMessage: 'Thank you!', anonymous: false })
  expect(young.status).toBe(403)
  expect(young.json.message).toMatch(/30 days old/)
  expect((await api(page, 'POST', '/api/account/ornaments', { to: 'helper', message: 'thanks', anonymous: false })).status).toBe(201)
})

test('refuses a message while the decision model cannot be reached', async ({ page }) => {
  server.updateWorld(world => world.decisions = { status: 500 })
  try {
    await signIn(page, 'dave')
    const refused = await api(page, 'POST', '/api/account/ornaments', { to: 'helper', customMessage: 'Thank you!', anonymous: false })
    expect(refused.status).toBe(503)
    expect((await api(page, 'GET', '/api/account/gifts')).json).toEqual([])
  }
  finally {
    server.updateWorld(world => delete world.decisions)
  }
})

test('the admin page is a 404 for anyone not on the allowlist', async ({ page }) => {
  const ornament = (await api(page, 'GET', '/api/gifts?kind=ornament&q=bob')).json.items[0]
  expect((await api(page, 'GET', '/api/admin/messages')).status).toBe(404)
  expect((await page.goto('/admin'))!.status()).toBe(404)
  await signIn(page, 'carol')
  expect((await api(page, 'GET', '/api/admin/messages')).status).toBe(404)
  expect((await api(page, 'PATCH', `/api/admin/messages/${ornament.id}`, { hidden: true })).status).toBe(404)
  expect((await api(page, 'PUT', '/api/admin/bans/1002', { banned: true })).status).toBe(404)
  expect((await api(page, 'GET', '/api/gifts?kind=ornament&q=bob')).json.items[0].customMessage).toBe('Your docs got me through my first job.')
  expect((await page.goto('/admin'))!.status()).toBe(404)
  await page.goto('/me')
  await expect(page.getByRole('link', { name: 'Review ornament messages' })).toHaveCount(0)
})

test('an admin hides a message, and bans its sender', async ({ page }) => {
  await signIn(page, 'alice')
  await page.getByRole('link', { name: 'Review ornament messages' }).click()
  await expect(page).toHaveURL(/\/admin$/)
  const response = await api(page, 'GET', '/api/admin/messages')
  expect(response.headers['cache-control']).toBe('private, no-store')
  expect(response.json).toEqual({
    enabled: true,
    messages: [expect.objectContaining({ text: 'Your docs got me through my first job.', hidden: false, published: true, from: expect.objectContaining({ login: 'bob', id: 1002, banned: false }), to: expect.objectContaining({ login: 'maintainer-two' }) })],
    refusals: [{ id: 1002, login: 'bob', count: 1, lastRefusedAt: expect.any(String), banned: false }],
  })
  expect(JSON.stringify(response.json.refusals)).not.toContain('useless')
  const item = page.getByRole('listitem').filter({ hasText: 'Your docs got me through my first job.' })
  const refused = page.getByRole('region', { name: 'Refused messages' }).getByRole('listitem')
  const status = page.getByRole('main').getByRole('status')
  await expect(item).toContainText('From bob to maintainer-two')
  await expect(refused).toHaveCount(1)
  await expect(refused).toContainText(/^bob: 1 refused, the latest on /)

  await item.getByRole('button', { name: 'Hide it' }).click()
  await expect(status).toHaveText('Hid the message from bob.')
  await expect(item.getByText('Hidden', { exact: true })).toBeVisible()
  const [hidden] = (await api(page, 'GET', '/api/gifts?kind=ornament')).json.items
  expect(hidden.message).toBe('thanks')
  expect(hidden).not.toHaveProperty('customMessage')

  await item.getByRole('button', { name: 'Show it' }).click()
  await expect(status).toHaveText('Showing the message from bob again.')
  expect((await api(page, 'GET', '/api/gifts?kind=ornament&q=bob')).json.items[0].customMessage).toBe('Your docs got me through my first job.')

  await item.getByRole('button', { name: 'Ban bob' }).click()
  await expect(status).toHaveText('Banned bob and hid their messages.')
  await expect(item.getByText('Sender banned')).toBeVisible()
  await expect(item.getByRole('button', { name: 'Lift the ban on bob' })).toBeVisible()
  await expect(refused.getByText('Sender banned')).toBeVisible()
  await expect(refused.getByRole('button', { name: 'Lift the ban on bob' })).toBeVisible()
  expect((await api(page, 'GET', '/api/gifts?kind=ornament')).json.items[0]).not.toHaveProperty('customMessage')

  await signIn(page, 'bob')
  const banned = await api(page, 'POST', '/api/account/ornaments', { to: 'old-timer', customMessage: 'Thank you!', anonymous: false })
  expect(banned.status).toBe(403)
})

test('wraps a long unbroken message on every tag without scrolling sideways', async ({ page }) => {
  const message = `Thanks${'o'.repeat(94)}`
  await signIn(page, 'dave')
  const hung = await api(page, 'POST', '/api/account/ornaments', { to: 'old-timer', customMessage: message, anonymous: false })
  expect(hung.status, hung.text).toBe(201)
  const id = hung.json.id as string
  const line = `\u201c${message}\u201d`

  const fits = async (where: string, tag: ReturnType<typeof page.locator>) => {
    const text = tag.getByText(line)
    await expect(text, where).toBeVisible()
    const outer = (await tag.boundingBox())!
    const inner = (await text.boundingBox())!
    expect(inner.x + inner.width, where).toBeLessThanOrEqual(outer.x + outer.width + 0.5)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), where).toBeLessThanOrEqual(0)
  }
  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/gifts')
    await fits(`/gifts at ${width}`, page.locator('.tree-tag').filter({ hasText: line }))
    await page.goto(`/gift/${id}`)
    await fits(`/gift at ${width}`, page.locator('.tree-tag').filter({ hasText: line }))
    await page.goto('/', { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'Find mine' }).click()
    await fits(`tree at ${width}`, page.locator('.tree-view__tag'))
    await page.goto('/me')
    await fits(`/me at ${width}`, page.getByRole('listitem').filter({ hasText: line }))
  }

  await page.goto(`/gift/${id}`)
  const image = new URL((await page.locator('meta[property="og:image"]').getAttribute('content'))!).pathname
  const inked = await page.evaluate(async ({ path, paper }) => {
    const bitmap = await createImageBitmap(await (await fetch(path)).blob())
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext('2d')!
    context.drawImage(bitmap, 0, 0)
    const strip = { from: 1124, to: 1154 }
    const width = strip.to - strip.from
    const { data } = context.getImageData(strip.from, 0, width, bitmap.height)
    const colour = [1, 3, 5].map(i => Number.parseInt(paper.slice(i, i + 2), 16))
    const isPaper = (i: number) => colour.every((value, c) => Math.abs(data[i + c]! - value) <= 8)
    let count = 0
    for (let y = 0; y < bitmap.height; y++) {
      const pixels = Array.from({ length: width }, (_, x) => isPaper((y * width + x) * 4))
      if (pixels.includes(true)) count += pixels.filter(paper => !paper).length
    }
    return count
  }, { path: image, paper: siteTheme.colors.paper })
  expect(inked, 'text in the right padding of the share image tag').toBe(0)
})

test('draws the share image again under its old URL once its message is hidden', async ({ page }) => {
  await signIn(page, 'dave')
  const hung = await api(page, 'POST', '/api/account/ornaments', { to: 'helper', customMessage: 'Your helpers saved my week.', anonymous: false })
  expect(hung.status, hung.text).toBe(201)
  await page.goto(`/gift/${hung.json.id}`)
  const image = new URL((await page.locator('meta[property="og:image"]').getAttribute('content'))!).pathname
  const shown = await page.request.get(image)
  const cached = await page.request.get(image)
  expect(cached.headers()['x-og-cache']).toBe('HIT')
  expect(await cached.body()).toEqual(await shown.body())

  await signIn(page, 'alice')
  expect((await api(page, 'PATCH', `/api/admin/messages/${hung.json.id}`, { hidden: true })).status).toBe(200)
  const hidden = await page.request.get(image)
  expect(hidden.status()).toBe(200)
  expect(hidden.headers()['x-og-cache']).toBe('MISS')
  expect(await hidden.body()).not.toEqual(await shown.body())

  expect((await api(page, 'PATCH', `/api/admin/messages/${hung.json.id}`, { hidden: false })).status).toBe(200)
  expect(await (await page.request.get(image)).body()).toEqual(await shown.body())
})
