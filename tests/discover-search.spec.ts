import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page } from '@playwright/test'
import { fakeGitHubServer, signIn } from './support/fake-github'

const server = fakeGitHubServer('discover-search')
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

const FIRST_LOAD_TIMEOUT = 30_000

test.beforeEach(() => {
  server.updateWorld((world) => {
    const app = world.repos.find(repo => repo.owner === 'dave' && repo.name === 'app')!
    for (const name of ['docs', 'site', 'tools']) {
      if (!world.repos.some(repo => repo.owner === 'dave' && repo.name === name)) world.repos.push({ ...app, name })
    }
  })
})

async function choose(page: Page) {
  await signIn(page, 'dave')
  await page.goto('/discover')
  const repository = page.getByLabel('Repository')
  await expect(repository.locator('option')).toHaveCount(5)
  return { search: page.getByLabel('Search your repositories'), repository }
}

test('filters the repositories and counts the matches', async ({ page }) => {
  const { search, repository } = await choose(page)
  await expect(page.locator('#repo-search-count')).toHaveText('')

  await search.fill('docs')
  await expect(page.locator('#repo-search-count')).toHaveText('1 of 4 repositories match.')
  await expect(repository.locator('option')).toHaveText(['Choose a repository', 'dave/docs'])
  await expect(repository).toHaveValue('dave/docs')

  await search.fill('dave')
  await expect(page.locator('#repo-search-count')).toHaveText('4 of 4 repositories match.')
  await expect(repository).toHaveValue('dave/docs')

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  const borders = await Promise.all([search, repository].map(element => element.evaluate(node => getComputedStyle(node).borderTop)))
  expect(borders[0]).toBe(borders[1])
  const ids = await page.evaluate(() => [...document.querySelectorAll('[id]')].map(element => element.id))
  expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([])
})

test('says when no repository matches', async ({ page }) => {
  const { search, repository } = await choose(page)
  await search.fill('nothing-like-it')
  await expect(page.locator('#repo-search-count')).toHaveText('0 of 4 repositories match.')
  await expect(repository.locator('option')).toHaveText(['No repositories match'])
  await expect(repository).toHaveValue('')
})

test('reads the repository the search matched when Enter is pressed', async ({ page }) => {
  const { search, repository } = await choose(page)
  await search.fill('dave/app')
  await search.press('Enter')
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText('Scan finished: 5 people and 3 projects.', { timeout: FIRST_LOAD_TIMEOUT })
  await expect(repository).toHaveValue('dave/app')
})

test('ignores Enter while an IME composition is active', async ({ page }) => {
  await page.addInitScript(() => {
    const sent: string[] = []
    Object.assign(window, { __manifests__: sent })
    const send = window.fetch.bind(window)
    window.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.includes('/manifests')) sent.push(url)
      return send(input, init)
    }
  })
  const { search } = await choose(page)
  await search.fill('dave/app')

  const duringComposition = await search.evaluate(async (node) => {
    const sent = (window as unknown as { __manifests__: string[] }).__manifests__
    sent.length = 0
    node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }))
    await new Promise((resolve) => {
      setTimeout(resolve, 0)
    })
    return [...sent]
  })
  expect(duringComposition).toEqual([])

  await search.press('Enter')
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText('Scan finished: 5 people and 3 projects.', { timeout: FIRST_LOAD_TIMEOUT })
})
