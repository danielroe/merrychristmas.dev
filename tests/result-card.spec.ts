import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@nuxt/test-utils/playwright'
import type { Locator, Page } from '@playwright/test'
import { api, fakeGitHubServer, signIn } from './support/fake-github'

const server = fakeGitHubServer('result-card')
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

const FIRST_LOAD_TIMEOUT = 30_000
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\/(avatars\.githubusercontent\.com|github\.com)\//, route => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
})

function share(page: Page) {
  return page.getByRole('region', { name: 'Share your result' })
}

function scanStatus(page: Page) {
  return page.getByRole('region', { name: 'The people behind it' }).getByRole('status').first()
}

function peopleList(page: Page) {
  return page.getByRole('list', { name: 'People and organisations' }).getByRole('listitem')
}

async function violations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .options({ rules: { 'label-content-name-mismatch': { enabled: true } } })
    .analyze()
  return results.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)
}

/** The draft, the card's own address and the compose link, from one platform. */
async function draftOf(page: Page, platform: 'Bluesky' | 'X') {
  const href = await share(page).getByRole('link', { name: new RegExp(`Share on ${platform}`) }).getAttribute('href')
  const text = new URL(href!).searchParams.get('text')!
  const url = new URL(text.split('\n\n')[1]!)
  return { text, url, href: href! }
}

/** The card a link names, as its page and its share image read it. */
async function cardOf(page: Page, path: string) {
  return await (await page.request.get(`/api/cards/${encodeURIComponent(path.split('/').pop()!)}`)).json()
}

/** The payload a card's link carries, which anyone with the link can read. */
function payloadOf(url: URL) {
  const token = decodeURIComponent(url.pathname.split('/').pop()!)
  return JSON.parse(Buffer.from(token.split('~')[0]!, 'base64url').toString('utf8')) as Record<string, unknown>
}

/** The share image of a card page, as its page names it. */
async function imageOf(page: Page, path: string) {
  const html = await (await page.request.get(path)).text()
  const image = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1]
  expect(image, 'the card page names a share image').toBeTruthy()
  return new URL(image!.replaceAll('&amp;', '&')).pathname
}

/** The card a link names, re-signed with different numbers, which no server may accept. */
function forge(url: URL, change: (card: Record<string, unknown>) => void) {
  const token = decodeURIComponent(url.pathname.split('/').pop()!)
  const [body, signature] = token.split('~') as [string, string]
  const card = JSON.parse(Buffer.from(body!, 'base64url').toString('utf8')) as Record<string, unknown>
  change(card)
  const forged = `${Buffer.from(JSON.stringify(card), 'utf8').toString('base64url')}~${signature}`
  return { token, forged }
}

/** Scans the repository through GitHub, and returns how many people it found. */
async function scanRepo(page: Page, login: string, repo = 'alice/app') {
  await page.goto(`/discover?repo=${encodeURIComponent(repo)}&step=people`)
  await page.getByRole('button', { name: `Scan ${repo}` }).click()
  await expect(scanStatus(page)).toHaveText(/^Scan finished/, { timeout: FIRST_LOAD_TIMEOUT })
  return Number(/Scan finished: (\d+) people/.exec((await scanStatus(page).textContent())!)![1])
}

/** The row of the first person the scan lists whom the account may hang an ornament for. */
async function hangableRow(page: Page) {
  const login = (await peopleList(page).filter({ has: page.getByRole('button', { name: /^Hang an ornament for / }) }).first()
    .getByRole('button', { name: /^Hang an ornament for / }).getAttribute('aria-label'))!.replace('Hang an ornament for ', '')
  const row: Locator = peopleList(page).filter({ has: page.getByRole('link', { name: login, exact: true }) }).first()
  return { login, row }
}

async function hang(row: Locator, login: string, anonymous = false) {
  await row.getByRole('button', { name: `Hang an ornament for ${login}` }).click()
  await row.getByLabel('Merry Christmas, and thank you.').check()
  if (anonymous) {
    await row.getByLabel('Hang it anonymously').check()
  }
  await row.getByRole('button', { name: 'Hang the ornament' }).click()
}

test('a scan of a repository offers a card that names the account and what it thanked', async ({ page }) => {
  await signIn(page, 'alice')
  const people = await scanRepo(page, 'alice')
  const { login, row } = await hangableRow(page)

  await expect(share(page).getByLabel('My name and picture')).toBeChecked()
  await expect(share(page).getByLabel('The repository, alice/app')).toBeChecked()
  await expect(share(page).getByLabel('The people I thanked')).toHaveCount(0)
  expect(await violations(page)).toEqual([])
  expect(
    await share(page).evaluate((card, list) => !!(card.compareDocumentPosition(list as Node) & Node.DOCUMENT_POSITION_FOLLOWING), await page.getByRole('list', { name: 'People and organisations' }).elementHandle()),
    'the card sits between the scan summary and the people it found',
  ).toBe(true)

  const before = await share(page).getByRole('link', { name: /Share on Bluesky/ }).getAttribute('href')
  await hang(row, login)
  await expect(row.getByRole('link', { name: `View your ornament for ${login}` })).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT })
  await expect(share(page).getByLabel('The people I thanked')).toBeChecked({ timeout: FIRST_LOAD_TIMEOUT })
  await expect(share(page).getByRole('link', { name: /Share on Bluesky/ })).not.toHaveAttribute('href', before!, { timeout: FIRST_LOAD_TIMEOUT })

  const { text, url } = await draftOf(page, 'Bluesky')
  expect(text).toBe(`${people} people stand behind alice/app. I’ve thanked 1 of them this Christmas. 🎄\n\n${url.href}`)
  expect((await draftOf(page, 'X')).text).toBe(text)

  const response = await page.goto(url.pathname)
  expect(response!.status()).toBe(200)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The people behind alice/app')
  await expect(page.getByRole('definition')).toHaveText([String(people), '3', '1'])
  await expect(page.getByRole('link', { name: `@${login}` })).toHaveAttribute('href', `https://github.com/${login}`)
  await expect(page.getByRole('link', { name: 'alice/app' })).toHaveAttribute('href', 'https://github.com/alice/app')
  await expect(page.getByRole('link', { name: 'See the presents alice gave' })).toHaveAttribute('href', '/from/alice')
  await expect(page.getByRole('link', { name: 'Scan your dependencies' })).toHaveAttribute('href', '/discover')

  const picture = await page.request.get(await imageOf(page, url.pathname))
  expect(picture.status()).toBe(200)
  expect(picture.headers()['content-type']).toBe('image/png')
  expect(picture.headers()['cache-control']).toBe('public, no-cache')
  expect(await violations(page)).toEqual([])
})

test('an anonymous gift is neither counted nor listed on a card', async ({ page }) => {
  await signIn(page, 'bob')
  const people = await scanRepo(page, 'bob')
  const { login, row } = await hangableRow(page)
  await hang(row, login, true)
  await expect(row.getByText(`Your anonymous ornament for ${login} will appear on the tree within a few hours.`)).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT })

  await expect(share(page).getByLabel('The people I thanked')).toHaveCount(0)
  const before = await share(page).getByRole('link', { name: /Share on Bluesky/ }).getAttribute('href')
  const signed = page.waitForRequest(request => request.url().endsWith('/api/cards') && request.method() === 'POST')
  await share(page).getByLabel('The repository, alice/app').uncheck()
  const body = JSON.parse((await signed).postData()!) as { logins?: string[] }
  expect(body.logins ?? []).not.toContain(login)
  await expect(share(page).getByRole('link', { name: /Share on Bluesky/ })).not.toHaveAttribute('href', before!)

  const { text, url } = await draftOf(page, 'Bluesky')
  expect(text).toBe(`${people} people stand behind my dependencies. Merry Christmas! 🎄\n\n${url.href}`)
  expect(await cardOf(page, url.pathname)).toEqual({ people, packages: 3, thanked: 0, login: 'bob', thankedLogins: [], repo: null })
  await page.goto(url.pathname)
  await expect(page.getByRole('definition')).toHaveText([String(people), '3', '0'])
  await expect(page.getByRole('region', { name: /^People .* thanked$/ })).toHaveCount(0)
  expect(await page.locator('main').textContent()).not.toContain(login)
})

test('a card claims only the thank-yous the account really has in public', async ({ page }) => {
  await signIn(page, 'bob')
  const gifts = (await api(page, 'GET', '/api/account/gifts')).json as { to: { login: string }, anonymous: boolean }[]
  const anonymous = gifts.find(gift => gift.anonymous)!
  expect(anonymous).toBeTruthy()

  const forged = await api(page, 'POST', '/api/cards', { people: 2, packages: 1, name: true, listThanks: true, thanked: 5, logins: [anonymous.to.login, 'torvalds'] })
  expect(forged.status).toBe(200)
  expect(await cardOf(page, forged.json.path)).toEqual({ people: 2, packages: 1, thanked: 0, login: 'bob', thankedLogins: [], repo: null })

  expect((await api(page, 'POST', '/api/account/ornaments', { to: 'tiny-org', message: 'thanks', anonymous: false })).status).toBe(201)
  const real = await api(page, 'POST', '/api/cards', { people: 2, packages: 1, name: true, listThanks: true, logins: ['Tiny-Org', 'torvalds'] })
  expect(real.status).toBe(200)
  expect(await cardOf(page, real.json.path)).toEqual({ people: 2, packages: 1, thanked: 1, login: 'bob', thankedLogins: ['tiny-org'], repo: null })
  expect(payloadOf(new URL(real.json.path, page.url()))).toEqual({ p: 2, k: 1, t: 1, a: 1002, n: 'bob', r: ['tiny-org'] })

  expect((await api(page, 'POST', '/api/account/ornaments', { to: 'helper', message: 'thanks', anonymous: false })).status).toBe(201)
  const one = await api(page, 'POST', '/api/cards', { people: 1, packages: 1, name: true, listThanks: true, logins: ['tiny-org', 'helper'] })
  expect(await cardOf(page, one.json.path)).toEqual({ people: 1, packages: 1, thanked: 1, login: 'bob', thankedLogins: ['helper'], repo: null })
})

test('a card that names nobody counts the thank-yous without carrying them', async ({ page }) => {
  await signIn(page, 'bob')
  const created = await api(page, 'POST', '/api/cards', { people: 3, packages: 2, name: false, listThanks: true, logins: ['tiny-org', 'helper'] })
  expect(created.status).toBe(200)
  const path = created.json.path as string
  expect(await cardOf(page, path)).toEqual({ people: 3, packages: 2, thanked: 2, login: null, thankedLogins: [], repo: null })
  expect(payloadOf(new URL(path, page.url()))).toEqual({ p: 3, k: 2, t: 2 })
  await page.goto(path)
  await expect(page.getByRole('definition')).toHaveText(['3', '2', '2'])
  expect(await page.locator('main').textContent()).not.toContain('tiny-org')
  expect(await page.locator('main').textContent()).not.toContain('helper')
})

test('a gift turned anonymous after the card was made leaves its page and its image', async ({ page }) => {
  await signIn(page, 'erin')
  const people = await scanRepo(page, 'erin')
  const { login, row } = await hangableRow(page)
  await hang(row, login)
  await expect(row.getByRole('link', { name: `View your ornament for ${login}` })).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT })
  await expect(share(page).getByLabel('The people I thanked')).toBeChecked({ timeout: FIRST_LOAD_TIMEOUT })

  const { url } = await draftOf(page, 'Bluesky')
  const image = await imageOf(page, url.pathname)
  const before = await (await page.request.get(image)).body()
  expect((await (await page.request.get(image)).body()).equals(before), 'the same card renders the same image').toBe(true)
  await page.goto(url.pathname)
  await expect(page.getByRole('definition')).toHaveText([String(people), '3', '1'])
  await expect(page.getByRole('link', { name: `@${login}` })).toBeVisible()

  const gifts = (await api(page, 'GET', '/api/account/gifts')).json as { id: string, to: { login: string } }[]
  const ornament = gifts.find(gift => gift.to.login === login)!
  expect((await api(page, 'PATCH', `/api/account/gifts/${ornament.id}`, { anonymous: true })).status).toBe(200)

  await page.goto(url.pathname)
  await expect(page.getByRole('region', { name: /^People .* thanked$/ })).toHaveCount(0)
  expect(await page.locator('main').textContent()).not.toContain(login)
  expect((await (await page.request.get(image)).body()).equals(before), 'the image no longer shows them').toBe(false)
})

test('no number on a card can be edited, in its page or in its share image', async ({ page }) => {
  await signIn(page, 'bob')
  await scanRepo(page, 'bob')
  const { url } = await draftOf(page, 'Bluesky')

  const { forged } = forge(url, (card) => {
    card.p = 99_999
  })
  expect((await page.request.get(`/result/${forged}`)).status()).toBe(404)
  expect((await page.request.get(`/api/cards/${forged}`)).status()).toBe(404)

  const doubled = forged.replaceAll('_', '__')
  expect((await page.request.get(`/_og/d/c_Result,card_${doubled}.png`)).status()).toBe(404)
  for (const path of ['/_og/d/c_Result.png', '/_og/d/c_Result,card_nope.png', `/_og/d/c_Result,card_${doubled}.png`, '/_og/r.png', '/_og/debug.json']) {
    expect((await page.request.get(path)).status(), path).toBe(404)
  }
  expect((await page.request.get(url.pathname)).status()).toBe(200)
})

test('a pasted lockfile makes a card with no repository, and the account can leave out its names', async ({ page }) => {
  const world = JSON.parse(readFileSync(server.nuxt.env.FAKE_GITHUB_WORLD!, 'utf8'))
  const lockfile = world.repos.find((repo: { owner: string, name: string }) => repo.owner === 'alice' && repo.name === 'app').files['pnpm-lock.yaml']
  await signIn(page, 'alice')
  await page.goto('/discover')
  await page.getByLabel('Paste the file').fill(lockfile)
  await page.getByRole('button', { name: 'Scan the file' }).click()
  await expect(scanStatus(page)).toHaveText(/^Scan finished/, { timeout: FIRST_LOAD_TIMEOUT })
  const people = Number(/Scan finished: (\d+) people/.exec((await scanStatus(page).textContent())!)![1])

  await expect(share(page).getByLabel(/The repository/)).toHaveCount(0)
  await expect(share(page).getByLabel('The people I thanked')).toBeChecked()
  const withPeople = await draftOf(page, 'X')
  expect(payloadOf(withPeople.url)).toMatchObject({ p: people, k: 3, t: 1, a: 1001, n: 'alice' })
  expect(payloadOf(withPeople.url).r).toHaveLength(1)

  await share(page).getByLabel('The people I thanked').uncheck()
  await expect(share(page).getByRole('link', { name: /Share on X/ })).not.toHaveAttribute('href', withPeople.href)
  const { url: withoutPeople } = await draftOf(page, 'X')
  expect(payloadOf(withoutPeople)).toEqual({ p: people, k: 3, t: 1, a: 1001, n: 'alice' })
  expect(await cardOf(page, withoutPeople.pathname)).toMatchObject({ thanked: 1, thankedLogins: [] })

  await share(page).getByLabel('The people I thanked').check()
  await expect(share(page).getByRole('link', { name: /Share on X/ })).toHaveAttribute('href', withPeople.href)

  const posts: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/cards') {
      posts.push(request.url())
    }
  })
  const beforeName = await share(page).getByRole('link', { name: /Share on X/ }).getAttribute('href')
  await share(page).getByLabel('My name and picture').uncheck()
  await expect(share(page).getByLabel('The people I thanked')).toBeDisabled()
  await expect(share(page).getByLabel('The people I thanked')).not.toBeChecked()
  await expect(share(page).getByText('Only with your name.')).toBeVisible()
  expect(await violations(page)).toEqual([])
  await expect(share(page).getByRole('link', { name: /Share on X/ })).not.toHaveAttribute('href', beforeName!)
  const { url } = await draftOf(page, 'X')
  expect(posts, 'the name and its people are one change, signed once').toHaveLength(1)

  expect(await cardOf(page, url.pathname)).toEqual({ people, packages: 3, thanked: 1, login: null, thankedLogins: [], repo: null })
  expect(payloadOf(url)).toEqual({ p: people, k: 3, t: 1 })
  await page.goto(url.pathname)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The people behind these dependencies')
  await expect(page.getByRole('definition')).toHaveText([String(people), '3', '1'])
  expect(await page.locator('main').textContent()).not.toContain('alice')
})

test('copies the card link, and shows it to copy by hand when the clipboard is unavailable', async ({ page }) => {
  await signIn(page, 'alice')
  await scanRepo(page, 'alice')
  const { url } = await draftOf(page, 'Bluesky')

  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await share(page).getByRole('button', { name: 'Copy link' }).click()
  await expect(share(page).getByRole('status')).toHaveText('Link copied.')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url.href)

  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { get: () => undefined }))
  await share(page).getByRole('button', { name: 'Copy link' }).click()
  const field = share(page).getByLabel('The link is selected below, ready to copy.')
  await expect(field).toHaveValue(url.href)
  await expect(field).toBeFocused()
})

test('only a public repository read through GitHub can be named on a card', async ({ page }) => {
  await signIn(page, 'alice')
  const refused = await api(page, 'POST', '/api/cards', { people: 2, packages: 1, name: false, repo: 'secret/repo' })
  expect(refused.status).toBe(400)
  expect(refused.text).not.toContain('secret/repo')

  const allowed = await api(page, 'POST', '/api/cards', { people: 2, packages: 1, name: true, repo: 'alice/app' })
  expect(allowed.status).toBe(200)
  expect(await cardOf(page, allowed.json.path)).toEqual({ people: 2, packages: 1, thanked: 0, login: 'alice', thankedLogins: [], repo: 'alice/app' })
})

test('refuses a card whose counts, people or repository do not come from one scan', async ({ page }) => {
  await signIn(page, 'bob')
  const cases: Record<string, unknown>[] = [
    { people: 0, packages: 1, name: false },
    { people: 2, packages: 0, name: false },
    { people: 2, packages: 501, name: false },
    { people: 2.5, packages: 1, name: false },
    { people: 2, packages: 1 },
    { people: 2, packages: 1, name: false, logins: ['helper', 'helper'] },
    { people: 2, packages: 1, name: false, logins: ['<script>'] },
    { people: 2, packages: 1, name: false, logins: 'helper' },
    { people: 2, packages: 1, name: false, logins: Array.from({ length: 201 }, (_, i) => `person-${i}`) },
    { people: 2, packages: 1, name: false, repo: 'alice' },
    { people: 2, packages: 1, name: false, repo: 'alice/..' },
  ]
  for (const body of cases) {
    expect((await api(page, 'POST', '/api/cards', body)).status, JSON.stringify(body)).toBe(400)
  }
})
