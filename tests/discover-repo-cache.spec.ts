import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page } from '@playwright/test'
import { fakeGitHubServer, signIn } from './support/fake-github'

const server = fakeGitHubServer('discover-repo-cache')
test.use({ nuxt: server.nuxt })

const KEY = 'merrychristmas:repos'
const STATUS = '1 repository you can access. Type to search all of GitHub.'
const DAY_AND_AN_HOUR = 25 * 60 * 60 * 1000

function picker(page: Page) {
  return page.getByRole('combobox', { name: 'Repository' })
}

function counts(page: Page) {
  const reads = { value: 0 }
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/account/repos') reads.value++
  })
  return reads
}

async function expire(page: Page) {
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key) !== null, KEY)).toBe(true)
  await page.evaluate(({ key, age }) => {
    const stored = JSON.parse(localStorage.getItem(key)!) as { readAt: number }
    stored.readAt = Date.now() - age
    localStorage.setItem(key, JSON.stringify(stored))
  }, { key: KEY, age: DAY_AND_AN_HOUR })
}

test('lists the visitor\'s repositories on the first visit, keeping them for a day afterwards', async ({ page }) => {
  const reads = counts(page)
  await signIn(page, 'dave')
  await page.goto('/discover')
  await expect(picker(page)).toHaveAccessibleDescription(STATUS)
  expect(reads.value).toBe(1)

  await page.reload()
  await expect(picker(page)).toHaveAccessibleDescription(STATUS)
  expect(reads.value).toBe(1)

  await expire(page)
  await page.reload()
  await expect(picker(page)).toHaveAccessibleDescription(STATUS)
  await expect.poll(() => reads.value).toBe(2)
})

test('shows the list it kept while it reads the repositories again, then the list it read', async ({ page }) => {
  await signIn(page, 'dave')
  await page.goto('/discover')
  await expect(picker(page)).toHaveAccessibleDescription(STATUS)
  await expire(page)

  let answered = false
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    url => url.pathname === '/api/account/repos',
    async (route) => {
      await held
      const response = await route.fetch()
      const { repos } = await response.json() as { repos: { owner: string, name: string, pushedAt: string | null }[] }
      answered = true
      await route.fulfill({ response, json: { repos: [...repos, { owner: 'dave', name: 'next', pushedAt: null }], hasMore: false } })
    },
  )
  await page.reload()
  await expect(picker(page)).toHaveAccessibleDescription(STATUS)
  expect(answered).toBe(false)

  release()
  await expect(picker(page)).toHaveAccessibleDescription('2 repositories you can access. Type to search all of GitHub.')
})
