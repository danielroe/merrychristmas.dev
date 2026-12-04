import { expect, test } from '@nuxt/test-utils/playwright'
import { fakeGitHubServer, signIn, waitForHydration } from './support/fake-github'

const server = fakeGitHubServer('discover-lookups')
test.use({ nuxt: server.nuxt })

const SCAN_TIMEOUT = 60_000
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

test('says which packages could not be looked up apart from those with no GitHub repository', async ({ page }) => {
  server.updateWorld((world) => {
    world.registryFailures = { 'npm:four-lib': { status: 500 } }
  })
  await page.route(/^https:\/\/(avatars\.githubusercontent\.com|github\.com)\//, route => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
  await signIn(page, 'dave')
  await page.goto('/discover')
  await waitForHydration(page)
  await page.getByLabel('Paste the file').fill(JSON.stringify({ name: 'app', dependencies: { 'one-core': '1.0.0', 'no-repo': '1.0.0', 'not-on-npm': '1.0.0', 'four-lib': '1.0.0' } }))
  await page.getByRole('button', { name: 'Scan the file' }).click()

  const results = page.getByRole('region', { name: 'The people behind it' })
  await expect(results.getByRole('status').first()).toHaveText('Scan finished: 3 people and 1 project.', { timeout: SCAN_TIMEOUT })
  await expect(results.getByText('2 packages have no GitHub repository, so they are not included.')).toBeVisible()
  await expect(results.getByText('1 package couldn\'t be looked up right now, so it is not included. Try again later.')).toBeVisible()
  await expect(results.getByRole('link', { name: 'one/core', exact: true })).toBeVisible()
})
