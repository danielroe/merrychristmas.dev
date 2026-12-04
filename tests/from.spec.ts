import type { OpenPresent, SenderPresents } from '../shared/types/gift'
import { expect, fixtureGifts, fixtureServer, test } from './helpers'

test.use({ nuxt: fixtureServer('small') })

function ogImagePath(html: string): string {
  const match = /<meta property="og:image" content="([^"]+)"/.exec(html)
  return new URL(match![1]!.replaceAll('&amp;', '&')).pathname
}

async function sender(request: import('@playwright/test').APIRequestContext) {
  const open = (await fixtureGifts(request)).filter((g): g is OpenPresent => g.kind === 'present' && !g.anonymous)
  const login = open[0]!.from.login
  const response = await request.get(`/_fixtures/api/small/senders/${login}`)
  return await response.json() as SenderPresents
}

/** The summary's count of presents, and of ornaments when there are any. */
function counted({ total, ornamentTotal }: SenderPresents) {
  const presents = `${total} ${total === 1 ? 'present' : 'presents'}`
  return ornamentTotal ? `${presents} and ${ornamentTotal} ${ornamentTotal === 1 ? 'ornament' : 'ornaments'}` : presents
}

test.describe('sender page', () => {
  test('lists the sender\'s open presents with their recipients, and a way to give one of your own', async ({ page, goto, request }) => {
    const found = await sender(request)
    const { sender: from, presents, ornaments } = found
    await goto(`/from/${from.login}`, { waitUntil: 'hydration' })

    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Presents from ${from.login}`)
    await expect(page.getByRole('main')).toContainText(`${from.login} has put ${counted(found)} under the tree`)
    await expect(page.getByRole('list', { name: 'Presents' }).getByRole('listitem')).toHaveCount(presents.length)
    for (const present of presents.slice(0, 5)) {
      await expect(page.locator(`a[href="/gift/${present.id}"]`)).toContainText(present.to.login)
    }
    const presentBox = page.getByRole('region', { name: 'Presents', exact: true })
    await expect(presentBox.getByRole('heading', { level: 2 })).toHaveText('Presents')
    await expect(presentBox).toContainText(`${found.total} ${found.total === 1 ? 'sponsorship' : 'sponsorships'}`)
    const ornamentBox = page.getByRole('region', { name: 'Ornaments', exact: true })
    await expect(ornamentBox.getByRole('heading', { level: 2 })).toHaveText('Ornaments')
    await expect(ornamentBox).toContainText(`${found.ornamentTotal} ${found.ornamentTotal === 1 ? 'thank-you' : 'thank-yous'}`)
    await expect(page.getByRole('list', { name: 'Ornaments' }).getByRole('listitem')).toHaveCount(ornaments.length)
    for (const ornament of ornaments.slice(0, 5)) {
      await expect(page.locator(`a[href="/gift/${ornament.id}"]`)).toContainText(ornament.to.login)
    }
    await expect(page.getByRole('link', { name: 'Give a gift of your own' })).toHaveAttribute('href', '/discover')
  })

  test('shares a draft that names the sender and the page, and mentions nobody', async ({ page, goto, request, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    const found = await sender(request)
    const { sender: from } = found
    await goto(`/from/${from.login}`, { waitUntil: 'hydration' })
    const url = new URL(`/from/${from.login}`, page.url()).href
    const bluesky = new URL((await page.getByRole('link', { name: /Share on Bluesky/ }).getAttribute('href'))!)
    const x = new URL((await page.getByRole('link', { name: /Share on X/ }).getAttribute('href'))!)
    expect(`${bluesky.origin}${bluesky.pathname}`).toBe('https://bsky.app/intent/compose')
    expect(`${x.origin}${x.pathname}`).toBe('https://x.com/intent/post')
    for (const draft of [bluesky.searchParams.get('text')!, x.searchParams.get('text')!]) {
      expect(draft).toBe(`${from.login} has put ${counted(found)} under the tree for the people behind open source. 🎁\n\n${url}`)
      expect(draft).not.toContain('@')
    }
    await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible()

    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 })
      await goto(`/from/${from.login}`, { waitUntil: 'hydration' })
      await page.evaluate(() => document.fonts.ready.then(() => undefined))
      const panel = page.getByRole('region', { name: 'Share these presents' })
      const controls = panel.locator('.share-links__links')
      const before = (await panel.boundingBox())!
      const beforeControls = (await controls.boundingBox())!
      await panel.getByRole('button', { name: 'Copy link' }).click()
      await expect(panel.getByRole('status')).toHaveText('Link copied.')
      expect((await panel.boundingBox())!.height, `${width}px panel height`).toBe(before.height)
      expect((await controls.boundingBox())!.y, `${width}px controls position`).toBe(beforeControls.y)
    }
  })

  test('is hidden from search engines and carries a presents share image, 1200 by 630', async ({ goto, request }) => {
    const found = await sender(request)
    const { sender: from } = found
    const response = await goto(`/from/${from.login}`)
    const html = await response!.text()
    expect(html).toMatch(/<meta name="robots" content="noindex/)
    expect(html).toContain(`<meta property="og:description" content="${from.login} has put ${counted(found)} under the tree`)
    const path = ogImagePath(html)
    expect(path).toContain(`login_${from.login}`)
    expect(path).toContain('cache_300')

    const image = await request.get(path)
    expect(image.status()).toBe(200)
    expect(image.headers()['content-type']).toContain('image/png')
    const png = await image.body()
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630])
  })

  test('finds the sender whatever the case of the login, and redirects every spelling to one page', async ({ goto, request }) => {
    const { sender: from, presents } = await sender(request)
    const asWritten = await goto(`/from/${from.login}`)
    expect(asWritten!.status()).toBe(200)
    const image = ogImagePath(await asWritten!.text())
    expect(image).toContain(`login_${from.login.toLowerCase()}`)

    const upper = await request.get(`/from/${from.login.toUpperCase()}`, { maxRedirects: 0 })
    expect(upper.status()).toBe(302)
    expect(upper.headers().location).toBe(`/from/${from.login}`)
    const after = presents[0]!.id
    const withPage = await request.get(`/from/${from.login.toUpperCase()}?presents-after=${after}`, { maxRedirects: 0 })
    expect(withPage.status()).toBe(302)
    expect(withPage.headers().location).toBe(`/from/${from.login}?presents-after=${after}`)
    const followed = await goto(`/from/${from.login.toUpperCase()}`)
    expect(followed!.status()).toBe(200)
    expect(ogImagePath(await followed!.text())).toBe(image)
  })

  test('ignores a cursor that is not a gift ID', async ({ page, goto, request }) => {
    const { sender: from } = await sender(request)
    await goto(`/from/${from.login}?presents-after=not-a-gift&ornaments-before=0`, { waitUntil: 'hydration' })
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  })

  test('stacks the avatar above the heading on a narrow screen', async ({ page, goto, request }) => {
    const { sender: from } = await sender(request)
    await page.setViewportSize({ width: 320, height: 640 })
    await goto(`/from/${from.login}`, { waitUntil: 'hydration' })
    const avatar = (await page.locator('.from__avatar').boundingBox())!
    const heading = (await page.getByRole('heading', { level: 1 }).boundingBox())!
    expect(heading.y).toBeGreaterThanOrEqual(avatar.y + avatar.height)
    expect(heading.width).toBeGreaterThan(250)
  })

  test('shows no pages of presents when it lists them all', async ({ page, goto, request }) => {
    const { sender: from, total, presents } = await sender(request)
    await goto(`/from/${from.login}`, { waitUntil: 'hydration' })
    await expect(page.getByRole('list', { name: 'Presents' }).getByRole('listitem')).toHaveCount(presents.length)
    await expect(page.getByRole('navigation', { name: 'Pages of presents' })).toHaveCount(total > presents.length ? 1 : 0)
  })

  test('places the call to action and share controls before the first present', async ({ page, goto, request }) => {
    const { sender: from } = await sender(request)
    await page.setViewportSize({ width: 390, height: 844 })
    await goto(`/from/${from.login}`, { waitUntil: 'hydration' })

    const order = await page.evaluate(() => {
      const cta = Array.from(document.querySelectorAll('a')).find(a => a.textContent?.trim() === 'Give a gift of your own')!
      const share = document.querySelector('.from__share')!
      const firstPresent = document.querySelector('#presents li')!
      return {
        ctaBeforeShare: Boolean(cta.compareDocumentPosition(share) & Node.DOCUMENT_POSITION_FOLLOWING),
        shareBeforePresent: Boolean(share.compareDocumentPosition(firstPresent) & Node.DOCUMENT_POSITION_FOLLOWING),
        ctaBottom: cta.getBoundingClientRect().bottom,
        shareBottom: share.getBoundingClientRect().bottom,
      }
    })
    expect(order.ctaBeforeShare).toBe(true)
    expect(order.shareBeforePresent).toBe(true)
    expect(order.ctaBottom).toBeLessThanOrEqual(844)
    expect(order.shareBottom).toBeLessThanOrEqual(844)
  })

  test('responds with 404 for a login with no open present or no valid login', async ({ goto }) => {
    expect((await goto('/from/nobody-at-all'))!.status()).toBe(404)
    expect((await goto('/from/not--valid'))!.status()).toBe(404)
  })
})
