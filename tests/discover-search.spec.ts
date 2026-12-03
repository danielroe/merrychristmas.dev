import AxeBuilder from '@axe-core/playwright'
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
      if (!world.repos.some(repo => repo.owner === 'dave' && repo.name === name)) {
        world.repos.push({ ...app, name })
      }
    }
    const shared = world.repos.find(repo => repo.owner === 'four' && repo.name === 'lib')!
    if (!shared.access?.includes('dave')) {
      shared.access = [...(shared.access ?? []), 'dave']
    }
  })
})

async function choose(page: Page) {
  await signIn(page, 'dave')
  await page.goto('/discover')
  const input = page.getByRole('combobox', { name: 'Repository' })
  await input.click()
  return { input }
}

function options(page: Page) {
  return page.getByRole('listbox', { name: 'Repositories' }).getByRole('option')
}

function optionNames(page: Page) {
  return options(page).locator(':scope > span:first-child')
}

function status(page: Page) {
  return page.getByRole('main').getByRole('status')
}

test('lists the repositories the visitor can access, in their namespace and beyond', async ({ page }) => {
  const { input } = await choose(page)
  await expect(optionNames(page)).toHaveText(['four/lib', 'dave/app', 'dave/docs', 'dave/site', 'dave/tools'])
  await expect(page.getByText('5 repositories you can access. Type to search all of GitHub.')).toBeVisible()
  await expect(input).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('#repo-search')).toHaveCount(0)
  const ids = await page.evaluate(() => [...document.querySelectorAll('[id]')].map(element => element.id))
  expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([])
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .options({ rules: { 'label-content-name-mismatch': { enabled: true } } })
    .analyze()
  expect(results.violations.map(violation => `${violation.id}: ${violation.nodes.map(node => node.target.join(' ')).join(', ')}`)).toEqual([])
})

test('filters the repositories as the visitor types', async ({ page }) => {
  const { input } = await choose(page)
  await input.fill('docs')
  await expect(optionNames(page)).toHaveText(['dave/docs'])
  await expect(page.getByText('1 of your 5 repositories matches. 0 other public repositories found.')).toBeVisible()
  await expect(input).toHaveAttribute('aria-expanded', 'true')

  await input.fill('dave')
  await expect(optionNames(page)).toHaveText(['dave/app', 'dave/docs', 'dave/site', 'dave/tools'])
  await expect(input).toBeFocused()
})

test('searches all of GitHub and scans a repository the visitor does not own', async ({ page }) => {
  const { input } = await choose(page)
  await input.fill('alice')
  const option = page.getByRole('option', { name: 'alice/app' })
  await expect(option).toBeVisible()
  await option.click()
  await expect(input).toHaveValue('alice/app')
  await expect(input).toHaveAttribute('aria-expanded', 'false')

  await page.getByRole('button', { name: 'Scan this repository' }).click()
  await expect(page.getByRole('heading', { name: 'The people behind it' })).toBeFocused()
  await expect(status(page)).toHaveText('Scan finished: 5 people and 3 projects.', { timeout: FIRST_LOAD_TIMEOUT })
  const url = new URL(page.url())
  expect(url.searchParams.get('step')).toBe('people')
  expect(url.searchParams.get('repo')).toBe('alice/app')
})

test('scans a repository typed in full without choosing a result', async ({ page }) => {
  const { input } = await choose(page)
  await input.fill('alice/app')
  await input.press('Enter')
  await expect(status(page)).toHaveText('Scan finished: 5 people and 3 projects.', { timeout: FIRST_LOAD_TIMEOUT })
})

test('says when no repository matches', async ({ page }) => {
  const { input } = await choose(page)
  await input.fill('nothing-like-it')
  await expect(page.getByText('0 of your 5 repositories match. 0 other public repositories found.')).toBeVisible()
  await expect(page.getByRole('listbox')).toHaveCount(0)
  await expect(input).toHaveAttribute('aria-expanded', 'false')
  await page.getByRole('button', { name: 'Scan this repository' }).click()
  await expect(page.getByRole('alert')).toHaveText('Type a repository as owner/name.')
})

test('validates the repository on submit and scans a single partial match', async ({ page }) => {
  const { input } = await choose(page)
  await page.getByRole('button', { name: 'Scan this repository' }).click()
  await expect(page.getByRole('alert')).toHaveText('Choose a repository first.')

  await input.fill('dave')
  await expect(page.getByText('4 of your 5 repositories match. 0 other public repositories found.')).toBeVisible()
  await page.getByRole('button', { name: 'Scan this repository' }).click()
  await expect(page.getByRole('alert')).toHaveText('Choose one of the matching repositories, or type a full owner/name.')

  await input.fill('docs')
  await expect(page.getByText('1 of your 5 repositories matches. 0 other public repositories found.')).toBeVisible()
  await input.press('Enter')
  await expect(status(page)).toHaveText('Scan finished: 5 people and 3 projects.', { timeout: FIRST_LOAD_TIMEOUT })
  expect(new URL(page.url()).searchParams.get('repo')).toBe('dave/docs')
})

test('does not offer a private repository, even to a search that names it', async ({ page }) => {
  const { input } = await choose(page)
  await input.fill('secret/repo')
  await expect(page.getByText('0 of your 5 repositories match. 0 other public repositories found.')).toBeVisible()
  await expect(page.getByRole('option', { name: /secret/ })).toHaveCount(0)
})

test('selects a repository with the keyboard', async ({ page }) => {
  const { input } = await choose(page)
  await input.fill('dave')
  await input.press('ArrowDown')
  await expect(page.getByRole('option', { name: 'dave/app yours' })).toHaveAttribute('aria-selected', 'true')
  await input.press('Enter')
  await expect(input).toHaveValue('dave/app')
  await input.press('Enter')
  await expect(status(page)).toHaveText(/^Scan finished/, { timeout: FIRST_LOAD_TIMEOUT })
})

test('keeps the step in the address, and follows the back and forward buttons', async ({ page }) => {
  const { input } = await choose(page)
  await input.fill('dave/app')
  await input.press('Enter')
  const heading = page.getByRole('heading', { name: 'The people behind it' })
  await expect(heading).toBeFocused()
  await expect(page.getByRole('navigation', { name: 'Progress' }).locator('[aria-current="step"]')).toContainText('The people behind it')
  expect(new URL(page.url()).searchParams.get('step')).toBe('people')
  await expect(status(page)).toHaveText(/^Scan finished/, { timeout: FIRST_LOAD_TIMEOUT })

  const progress = page.getByRole('navigation', { name: 'Progress' })
  await progress.getByRole('button', { name: 'Choose what to scan' }).click()
  const chooseHeading = page.getByRole('heading', { name: 'Choose what to scan' })
  await expect(chooseHeading).toBeFocused()
  expect(new URL(page.url()).searchParams.get('step')).toBeNull()

  await page.goBack()
  await expect(heading).toBeVisible()
  expect(new URL(page.url()).searchParams.get('step')).toBe('people')

  await page.goForward()
  await expect(chooseHeading).toBeFocused()
  expect(new URL(page.url()).searchParams.get('step')).toBeNull()

  await progress.getByRole('button', { name: /The people behind it/ }).click()
  await expect(heading).toBeFocused()
  expect(new URL(page.url()).searchParams.get('step')).toBe('people')
})

test('offers to start a deep-linked scan again after a reload', async ({ page }) => {
  const { input } = await choose(page)
  await input.fill('dave/app')
  await input.press('Enter')
  await expect(status(page)).toHaveText(/^Scan finished/, { timeout: FIRST_LOAD_TIMEOUT })

  await page.reload()
  await expect(page.getByText('Nothing is being scanned right now.')).toBeVisible()
  await page.getByRole('button', { name: 'Scan dave/app' }).click()
  await expect(status(page)).toHaveText(/^Scan finished/, { timeout: FIRST_LOAD_TIMEOUT })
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
  const { input } = await choose(page)
  await input.fill('dave/app')

  const duringComposition = await input.evaluate(async (node) => {
    const sent = (window as unknown as { __manifests__: string[] }).__manifests__
    sent.length = 0
    node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }))
    await new Promise((resolve) => {
      setTimeout(resolve, 0)
    })
    return [...sent]
  })
  expect(duringComposition).toEqual([])

  await input.press('Enter')
  await expect(status(page)).toHaveText(/^Scan finished/, { timeout: FIRST_LOAD_TIMEOUT })
})
