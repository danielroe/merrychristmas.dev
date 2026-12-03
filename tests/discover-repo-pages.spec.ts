import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page } from '@playwright/test'
import { fakeGitHubServer, signIn } from './support/fake-github'

const server = fakeGitHubServer('discover-repo-pages')
test.use({ nuxt: server.nuxt })

/** The visitor's repository of their own, past what one page of them holds. */
const BULK = 130
const TOTAL = BULK + 1
const FIRST_PAGE = 100

test.beforeAll(() => {
  server.updateWorld((world) => {
    const app = world.repos.find(repo => repo.owner === 'dave' && repo.name === 'app')!
    for (let i = 0; i < BULK; i++) {
      world.repos.push({ ...app, name: `bulk-${String(i).padStart(3, '0')}` })
    }
  })
})

function picker(page: Page) {
  return page.getByRole('search', { name: 'Search repositories' })
}

test('loads the repositories a page at a time, so they can be searched before the last page arrives', async ({ page }) => {
  let release!: () => void
  const held = new Promise<void>(resolve => release = resolve)
  await page.route(
    url => url.pathname === '/api/account/repos',
    async (route) => {
      const asked = new URL(route.request().url()).searchParams.get('page')
      const response = await route.fetch()
      if (asked !== '1') {
        await held
      }
      await route.fulfill({ response })
    },
  )
  await signIn(page, 'dave')
  await page.goto('/discover')
  const input = page.getByRole('combobox', { name: 'Repository' })
  await expect(input).toHaveAccessibleDescription(`Loading the repositories you can access… ${FIRST_PAGE} so far. Type to search all of GitHub.`)

  await input.click()
  await input.fill('bulk-00')
  await expect(input).toHaveAccessibleDescription(`10 of your ${FIRST_PAGE} repositories match. 0 other public repositories found.`)

  release()
  await expect(input).toHaveAccessibleDescription(`10 of your ${TOTAL} repositories match. 0 other public repositories found.`)

  await input.fill('')
  await expect(input).toHaveAccessibleDescription(`${TOTAL} repositories you can access. Type to search all of GitHub.`)
})

test('keeps the pages it has when a later one fails, and says when the first one does', async ({ page }) => {
  let failsFrom = 2
  await page.route(
    url => url.pathname === '/api/account/repos',
    async (route) => {
      const asked = Number(new URL(route.request().url()).searchParams.get('page') ?? 1)
      if (asked < failsFrom) {
        await route.continue()
        return
      }
      await route.fulfill({ status: 502, json: { message: 'GitHub could not list your repositories.' } })
    },
  )
  await signIn(page, 'dave')
  await page.goto('/discover')
  const input = page.getByRole('combobox', { name: 'Repository' })
  await expect(input).toHaveAccessibleDescription(`${FIRST_PAGE} repositories you can access. Type to search all of GitHub.`)
  await expect(picker(page).getByRole('alert')).toHaveCount(0)

  failsFrom = 1
  await page.reload()
  await expect(picker(page).getByRole('alert')).toHaveText('GitHub could not list your repositories.')
  await expect(input).toHaveAccessibleDescription('No repositories you can access. Type a name to search all of GitHub.')
})

test('lists a repository once when a later page repeats one it already has', async ({ page }) => {
  await signIn(page, 'dave')
  const [repeated] = (await (await page.request.get('/api/account/repos?page=1')).json()).repos as { owner: string, name: string }[]
  await page.route(
    url => url.pathname === '/api/account/repos',
    async (route) => {
      if (new URL(route.request().url()).searchParams.get('page') !== '2') {
        await route.continue()
        return
      }
      const response = await route.fetch()
      const body = await response.json() as { repos: unknown[] }
      await route.fulfill({ json: { repos: [repeated, ...body.repos], hasMore: false } })
    },
  )
  await page.goto('/discover')
  const input = page.getByRole('combobox', { name: 'Repository' })
  await expect(input).toHaveAccessibleDescription(`${TOTAL} repositories you can access. Type to search all of GitHub.`)

  await input.click()
  await input.fill(`${repeated!.owner}/${repeated!.name}`)
  await expect(picker(page).getByRole('option')).toHaveCount(1)
})
