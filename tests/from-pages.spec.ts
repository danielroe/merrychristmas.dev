import type { Gift, OpenPresent } from '../shared/types/gift'
import { expect, fixtureServer, test } from './helpers'

// The large fixtures give a sender more than a page of both presents and ornaments.
test.use({ nuxt: fixtureServer('large') })

test('pages each box on its own, by number, and keeps the other box where it is', async ({ page, goto, request }) => {
  const large = await (await request.get('/_fixtures/api/large/gifts?limit=100')).json() as { items: Gift[] }
  const login = large.items.find((g): g is OpenPresent => g.kind === 'present' && !g.anonymous)!.from.login
  await goto(`/from/${login}`, { waitUntil: 'hydration' })

  const presentPages = page.getByRole('navigation', { name: 'Pages of presents' })
  const ornamentPages = page.getByRole('navigation', { name: 'Pages of ornaments' })
  await expect(presentPages.getByRole('link', { name: 'Previous page' })).toHaveCount(0)
  await expect(presentPages).toContainText(/Page 1 of \d+/)
  await expect(ornamentPages).toContainText(/Page 1 of \d+/)

  await presentPages.getByRole('link', { name: 'Next page' }).click()
  await expect(page).toHaveURL(new RegExp(`/from/${login}\\?presents-after=[0-9a-f]{20}#presents$`))
  await expect(presentPages).toContainText(/Page 2 of/)
  await expect(ornamentPages).toContainText(/Page 1 of/)

  await ornamentPages.getByRole('link', { name: 'Next page' }).click()
  await expect(page).toHaveURL(new RegExp(`/from/${login}\\?presents-after=[0-9a-f]{20}&ornaments-after=[0-9a-f]{20}#ornaments$`))
  await expect(presentPages).toContainText(/Page 2 of/)
  await expect(ornamentPages).toContainText(/Page 2 of/)

  await presentPages.getByRole('link', { name: 'Previous page' }).click()
  await expect(page).toHaveURL(new RegExp(`/from/${login}\\?ornaments-after=[0-9a-f]{20}&presents-before=[0-9a-f]{20}#presents$`))
  await expect(presentPages).toContainText(/Page 1 of/)
})

test('keeps the page still and the box one size when the next page is opened with the box in view', async ({ page, goto, request }) => {
  const large = await (await request.get('/_fixtures/api/large/gifts?limit=100')).json() as { items: Gift[] }
  const login = large.items.find((g): g is OpenPresent => g.kind === 'present' && !g.anonymous)!.from.login
  await page.setViewportSize({ width: 1280, height: 1400 })
  await goto(`/from/${login}`, { waitUntil: 'hydration' })
  const box = page.getByRole('region', { name: 'Presents', exact: true })
  await box.evaluate(el => window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top - 40))
  const before = await page.evaluate(() => window.scrollY)
  const height = (await box.boundingBox())!.height

  const pages = page.getByRole('navigation', { name: 'Pages of presents' })
  for (const next of [2, 3]) {
    await pages.getByRole('link', { name: 'Next page' }).click()
    await expect(pages).toContainText(`Page ${next} of`)
    expect(await page.evaluate(() => window.scrollY)).toBe(before)
    expect((await box.boundingBox())!.height).toBe(height)
  }
})
