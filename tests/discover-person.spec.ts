import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page } from '@playwright/test'
import { api, fakeGitHubServer, scanRepo, signIn, waitForHydration } from './support/fake-github'

const server = fakeGitHubServer('discover-person')
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

test.beforeEach(async ({ page, context }) => {
  await context.route(/^https:\/\/(avatars\.githubusercontent\.com|github\.com)\//, route => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
  page.on('pageerror', error => expect(error.message).toBe(''))
})

async function search(page: Page, login: string, username: string) {
  await signIn(page, login)
  await page.goto('/discover')
  await waitForHydration(page)
  const input = page.getByRole('combobox', { name: 'GitHub username' })
  await input.fill(username)
  return input
}

function options(page: Page) {
  return page.getByRole('listbox', { name: 'GitHub accounts' }).getByRole('option')
}

function chosen(page: Page) {
  return page.getByRole('list', { name: 'Chosen person' }).locator(':scope > li')
}

test('suggests accounts with their avatars as the visitor types, and offers a present once one is chosen', async ({ page }) => {
  const input = await search(page, 'dave', '@maint')
  await expect(input).toHaveAccessibleDescription('8 accounts match. Choose one to thank them.')
  await expect(options(page).first()).toHaveText('maintainer-one sponsorable')
  await expect(options(page).first().locator('img')).toHaveAttribute('src', /avatars\.githubusercontent\.com/)
  await expect(input).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByText('Not started')).toBeVisible()

  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .options({ rules: { 'label-content-name-mismatch': { enabled: true } } })
    .analyze()
  expect(results.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([])

  await input.press('ArrowDown')
  await input.press('ArrowDown')
  await expect(options(page).nth(1)).toHaveAttribute('aria-selected', 'true')
  await input.press('Enter')
  await expect(input).toHaveValue('maintainer-two')
  await expect(input).toHaveAccessibleDescription('Thank maintainer-two below, or type another username.')
  await expect(input).toHaveAttribute('aria-expanded', 'false')
  await expect(chosen(page).getByRole('link', { name: 'maintainer-two', exact: true })).toBeVisible()

  const opener = chosen(page).getByRole('button', { name: 'Give a present to maintainer-two' })
  await opener.click()
  const dialog = page.getByRole('dialog', { name: 'Give a present to maintainer-two' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('link', { name: 'Sponsor maintainer-two on GitHub' })).toHaveAttribute('href', 'https://github.com/sponsors/maintainer-two')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(opener).toBeFocused()
})

test('finds an organisation and chooses an exact username with Enter', async ({ page }) => {
  const input = await search(page, 'dave', 'tiny-org')
  await expect(options(page)).toHaveText(['tiny-org organisation sponsorable'])
  await input.press('Enter')
  await expect(chosen(page).getByRole('button', { name: 'Give a present to tiny-org' })).toBeVisible()
})

test('offers only an ornament to someone without a Sponsors listing, and hangs it', async ({ page }) => {
  const input = await search(page, 'dave', 'helper')
  await expect(options(page)).toHaveText(['helper'])
  await options(page).click()
  await expect(input).toHaveValue('helper')
  await expect(chosen(page).getByRole('button', { name: /^Give a present/ })).toHaveCount(0)
  await chosen(page).getByRole('button', { name: 'Hang an ornament for helper' }).click()
  await chosen(page).getByRole('radio', { name: 'Thank you for your work.' }).check()
  await chosen(page).getByRole('button', { name: 'Hang the ornament' }).click()
  await expect(chosen(page).getByRole('heading', { name: 'Your ornament for helper is on the tree.' })).toBeFocused()
  const view = chosen(page).getByRole('link', { name: 'View your ornament for helper' })
  const id = (await view.getAttribute('href'))!.split('/').pop()!
  await expect(chosen(page).getByRole('link', { name: 'Show it on the tree' })).toHaveAttribute('href', `/?gift=${id}`)
  const share = chosen(page).getByRole('region', { name: 'Share this ornament' })
  await expect(share).toBeVisible()
  await expect(share.getByRole('link', { name: /^Share on Bluesky/ })).toHaveAttribute('href', /^https:\/\/bsky\.app\/intent\/compose/)
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .options({ rules: { 'label-content-name-mismatch': { enabled: true } } })
    .analyze()
  expect(results.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([])
})

test('still links to the ornament on a later visit, in search results and in a scan', async ({ page, goto }) => {
  const input = await search(page, 'dave', 'helper')
  await options(page).click()
  await expect(chosen(page).getByRole('link', { name: 'View your ornament for helper' })).toBeVisible()
  await expect(input).toHaveValue('helper')

  await page.goto('/')
  await goto('/discover', { waitUntil: 'hydration' })
  const again = page.getByRole('combobox', { name: 'GitHub username' })
  await again.fill('helper')
  await options(page).click()
  await expect(chosen(page).getByRole('link', { name: 'View your ornament for helper' })).toHaveAttribute('href', /^\/gift\/[0-9a-f]{20}$/)
  await expect(chosen(page).getByRole('button', { name: 'Hang an ornament for helper' })).toHaveCount(0)

  await scanRepo(page, 'dave/app')
  const row = page.getByRole('list', { name: 'People and organisations' }).locator(':scope > li').filter({ has: page.getByRole('link', { name: 'helper', exact: true }) })
  await expect(row.getByRole('link', { name: 'View your ornament for helper' })).toBeVisible({ timeout: 30_000 })
  await expect(row.getByRole('button', { name: 'Hang an ornament for helper' })).toHaveCount(0)
})

test('says when nobody matches, and leaves out the visitor', async ({ page }) => {
  const input = await search(page, 'dave', 'dave')
  await expect(input).toHaveAccessibleDescription('No GitHub account matches dave.')
  await expect(input).toHaveAttribute('aria-expanded', 'false')
})

test('announces the result count once a search settles, and says when it fails', async ({ page }) => {
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  let fail = false
  await page.route('**/api/account/people/search?*', async (route) => {
    await held
    if (fail) {
      await route.fulfill({ status: 502, contentType: 'application/json', body: '{}' })
    }
    else {
      await route.continue()
    }
  })
  const input = await search(page, 'carol', 'maint')
  const announcement = page.getByRole('search', { name: 'Search people' }).getByRole('status')
  await expect(input).toHaveAccessibleDescription('Searching GitHub…')
  await expect(announcement).toHaveText('')
  release()
  await expect(announcement).toHaveText(/^8 accounts match\. Choose one to thank them\.$/)

  fail = true
  await input.fill('maintainer')
  await expect(announcement).toHaveText('GitHub could not search its accounts.')
  await expect(input).toHaveAccessibleDescription('GitHub could not search its accounts.')
  await expect(input).toHaveAttribute('aria-invalid', 'true')
})

test('announces a result it keeps from an earlier search, without asking GitHub again', async ({ page }) => {
  const searches = () => server.requests().filter(request => request.url.startsWith('https://api.github.com/search/users')).length
  const input = await search(page, 'bob', 'maint')
  const announcement = page.getByRole('search', { name: 'Search people' }).getByRole('status')
  await expect(announcement).toHaveText('8 accounts match. Choose one to thank them.')
  const before = searches()

  await input.fill('maintx')
  await expect(input).toHaveAccessibleDescription('No GitHub account matches maintx.')
  expect(searches()).toBe(before + 1)

  await input.fill('maint')
  await expect(input).toHaveAccessibleDescription('8 accounts match. Choose one to thank them.')
  await expect(announcement).toHaveText('8 accounts match. Choose one to thank them.')
  expect(searches()).toBe(before + 1)
})

test('says a username starting with a hyphen cannot be searched, and asks GitHub nothing', async ({ page }) => {
  const queries: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname === '/api/account/people/search') {
      queries.push(url.searchParams.get('q')!)
    }
  })
  const input = await search(page, 'bob', '-maint')
  await expect(input).toHaveAccessibleDescription('A username starts with a letter or a digit.')
  await expect(input).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByRole('listbox', { name: 'GitHub accounts' })).toBeHidden()
  await expect(page.getByRole('search', { name: 'Search people' }).getByRole('status')).toHaveText('A username starts with a letter or a digit.')

  await input.fill('maint')
  await expect(input).toHaveAccessibleDescription(/^8 accounts match\./)
  await expect(input).not.toHaveAttribute('aria-invalid', 'true')
  expect(queries).toEqual(['maint'])
})

test('never offers an ai agent, a bot or an automated account', async ({ page }) => {
  server.updateWorld((world) => {
    world.accounts.push({ id: 81847, login: 'claude', type: 'User' })
  })
  await signIn(page, 'bob')
  for (const q of ['claude', 'renovate', 'busy-script', 'some-app']) {
    expect((await api(page, 'GET', `/api/account/people/search?q=${encodeURIComponent(q)}`)).json, q).toEqual([])
  }
  expect((await api(page, 'GET', '/api/account/people/search?q=helper')).json).toEqual([
    { id: 2003, login: 'helper', type: 'User', avatarUrl: expect.any(String), hasSponsorsListing: false, sponsorsCount: 0 },
  ])
})

test('validates, rate-limits and requires a session for a username search', async ({ page }) => {
  expect((await api(page, 'GET', '/api/account/people/search?q=alice')).status).toBe(401)
  await signIn(page, 'alice')
  for (const q of ['alice bob', 'a/b', 'x'.repeat(40), 'alice in:login', '-maint', '--maint']) {
    expect((await api(page, 'GET', `/api/account/people/search?q=${encodeURIComponent(q)}`)).status, q).toBe(400)
  }
  expect(await api(page, 'GET', '/api/account/people/search?q=%20')).toMatchObject({ status: 200, json: [] })
  for (let i = 0; i < 10; i++) {
    expect((await api(page, 'GET', '/api/account/people/search?q=carol')).json).toEqual([
      { id: 1003, login: 'carol', type: 'User', avatarUrl: expect.any(String), hasSponsorsListing: false, sponsorsCount: 0 },
    ])
  }
  expect((await api(page, 'GET', '/api/account/people/search?q=carol')).status).toBe(429)
})

test('marks an account that takes no gifts', async ({ page }) => {
  await signIn(page, 'carol')
  expect((await api(page, 'PUT', '/api/account/opt-out', { optedOut: true })).status).toBe(200)
  await signIn(page, 'erin')
  expect((await api(page, 'GET', '/api/account/people/search?q=carol')).json).toEqual([
    expect.objectContaining({ login: 'carol', acceptsGifts: false }),
  ])
})

test('keeps the username input still while the visitor types, chooses and fails a search', async ({ page }) => {
  let fail = false
  await page.route('**/api/account/people/search?*', async (route) => {
    if (fail) {
      await route.fulfill({ status: 502, contentType: 'application/json', body: '{}' })
    }
    else {
      await route.continue()
    }
  })
  await signIn(page, 'erin')
  for (const width of [320, 390, 1280]) {
    fail = false
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/discover')
    await expect(page.getByRole('combobox', { name: 'Repository' })).toHaveAccessibleDescription(/Type (a name )?to search all of GitHub\.$/)
    const input = page.getByRole('combobox', { name: 'GitHub username' })
    await page.evaluate(() => {
      const field = document.querySelector('[role="combobox"][name="person"]')!
      const tops: number[] = []
      Object.assign(window, { __tops__: tops })
      const sample = () => {
        let top = 0
        let element: HTMLElement | null = field as HTMLElement
        while (element) {
          top += element.offsetTop
          element = element.offsetParent as HTMLElement | null
        }
        tops.push(top)
        requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    })
    await input.pressSequentially('maint', { delay: 100 })
    await expect(input).toHaveAccessibleDescription(/^8 accounts match\./)
    await input.press('ArrowDown')
    await input.press('Enter')
    await expect(input).toHaveAccessibleDescription(/^Thank maintainer-one below/)
    for (let i = 0; i < 13; i++) {
      await input.press('Backspace')
    }
    await expect(input).toHaveAccessibleDescription('Type one more character to search GitHub.')
    fail = true
    await input.fill('nothing-like-it')
    await expect(input).toHaveAccessibleDescription('GitHub could not search its accounts.')
    const tops = await page.evaluate(() => [...new Set((window as unknown as { __tops__: number[] }).__tops__)])
    expect(tops, `${width} pixels`).toHaveLength(1)
  }
})

test('rate limits a username search on its own, beside repository search', async ({ page }) => {
  await signIn(page, 'carol')
  for (let i = 0; i < 20; i++) {
    expect((await api(page, 'GET', '/api/account/repos/search?q=core')).status).toBe(200)
  }
  expect((await api(page, 'GET', '/api/account/repos/search?q=core')).status).toBe(429)
  expect((await api(page, 'GET', '/api/account/people/search?q=helper')).json).toEqual([
    { id: 2003, login: 'helper', type: 'User', avatarUrl: expect.any(String), hasSponsorsListing: false, sponsorsCount: 0 },
  ])
})
