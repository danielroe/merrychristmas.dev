import type { Gift } from '../shared/types/gift'
import { GREETING_EMOJI, greetingEmoji } from '../shared/utils/share'
import { expect, fixtureGifts, fixtureLogins, fixtureServer, test } from './helpers'

test.use({ nuxt: fixtureServer('small') })

function ogImagePath(html: string): string {
  const match = /<meta property="og:image" content="([^"]+)"/.exec(html)
  return new URL(match![1]!.replaceAll('&amp;', '&')).pathname
}

function meta(html: string, attribute: 'name' | 'property', key: string): string | undefined {
  const tag = new RegExp(`<meta[^>]*\\b${attribute}="${key}"[^>]*>`).exec(html)?.[0]
  return tag?.match(/\bcontent="([^"]*)"/)?.[1]
}

test.describe('gift page', () => {
  test('shows an open present with its tag and share links', async ({ page, goto, request }) => {
    const gift = (await fixtureGifts(request)).find(g => !g.anonymous && g.kind === 'present') as Extract<Gift, { kind: 'present', anonymous: false }>
    await goto(`/gift/${gift.id}`, { waitUntil: 'hydration' })
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Present for ${gift.to.login}`)
    await expect(page.getByRole('main')).toContainText(gift.from.login)
    await expect(page.getByRole('main')).toContainText(`Sponsoring since ${gift.since}`)
    await expect(page.getByRole('img').first()).toHaveAccessibleName(/^A .*present|^A round hatbox/)
    await expect(page.getByRole('link', { name: 'Show on the tree' })).toHaveAttribute('href', `/?gift=${gift.id}`)

    const url = new URL(`/gift/${gift.id}`, page.url()).href
    const bluesky = new URL((await page.getByRole('link', { name: /Share on Bluesky/ }).getAttribute('href'))!)
    expect(`${bluesky.origin}${bluesky.pathname}`).toBe('https://bsky.app/intent/compose')
    const x = new URL((await page.getByRole('link', { name: /Share on X/ }).getAttribute('href'))!)
    expect(`${x.origin}${x.pathname}`).toBe('https://x.com/intent/post')
    expect([...x.searchParams.keys()]).toEqual(['text'])
    const emoji = greetingEmoji(gift)
    expect(GREETING_EMOJI).toContain(emoji)
    for (const text of [bluesky.searchParams.get('text')!, x.searchParams.get('text')!]) {
      expect(text).toBe(`Merry Christmas ${gift.to.login}! ${emoji}\n\n${url}`)
      expect(text).not.toContain(gift.from.login)
    }
    const served = await (await page.request.get(`/gift/${gift.id}`)).text()
    expect(served).toContain(`href="${(await page.getByRole('link', { name: /Share on Bluesky/ }).getAttribute('href'))!.replaceAll('&', '&amp;')}"`)
    await expect(page.getByRole('main')).not.toContainText('draft post')
  })

  test.describe('sharing', () => {
    async function openGift(page: import('@playwright/test').Page, goto: (url: string, options: { waitUntil: 'hydration' }) => Promise<unknown>, request: import('@playwright/test').APIRequestContext) {
      const gift = (await fixtureGifts(request)).find(g => !g.anonymous && g.kind === 'present')!
      const errors: string[] = []
      page.on('console', (message) => {
        if (/hydration/i.test(message.text())) errors.push(message.text())
      })
      await goto(`/gift/${gift.id}`, { waitUntil: 'hydration' })
      return { gift, errors, url: new URL(`/gift/${gift.id}`, page.url()).href }
    }

    test('shares the title and address with the Web Share API where there is one', async ({ page, goto, request }) => {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'share', {
          value: async (data: ShareData) => {
            (window as unknown as { shared: ShareData }).shared = data
          },
        })
      })
      const { gift, errors, url } = await openGift(page, goto, request)
      await page.getByRole('button', { name: 'Share', exact: true }).click()
      expect(await page.evaluate(() => (window as unknown as { shared: ShareData }).shared)).toEqual({ title: `Present for ${(gift as Extract<Gift, { anonymous: false }>).to.login}`, url })
      await expect(page.getByRole('link', { name: /Share on Bluesky/ })).toBeVisible()
      expect(errors).toEqual([])
    })

    test('has no Share button without the Web Share API', async ({ page, goto, request }) => {
      const { errors } = await openGift(page, goto, request)
      await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0)
      expect(errors).toEqual([])
    })

    test('copies the link when the clipboard allows it, without reserving blank space or shifting the layout', async ({ page, goto, request, context }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write'])
      await page.setViewportSize({ width: 390, height: 844 })
      const { url } = await openGift(page, goto, request)
      const share = page.locator('.share-links')
      const links = page.locator('.share-links__links')
      const before = (await share.boundingBox())!
      const linksBox = (await links.boundingBox())!
      const padBottom = await share.evaluate(el => Number.parseFloat(getComputedStyle(el).paddingBottom) + Number.parseFloat(getComputedStyle(el).borderBottomWidth))
      expect(Math.abs((before.y + before.height - padBottom) - (linksBox.y + linksBox.height))).toBeLessThanOrEqual(1)

      await page.getByRole('button', { name: 'Copy link' }).click()
      await expect(page.getByRole('status').filter({ hasText: 'Link copied.' })).toBeVisible()
      const after = (await share.boundingBox())!
      expect(after.height).toBe(before.height)
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url)
      await expect(page.getByRole('textbox')).toHaveCount(0)
    })

    test('selects the link in a field to copy by hand when the clipboard refuses', async ({ page, goto, request }) => {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'clipboard', { value: undefined })
      })
      const { url } = await openGift(page, goto, request)
      await page.getByRole('button', { name: 'Copy link' }).click()
      const field = page.getByRole('textbox', { name: 'The link is selected below, ready to copy.' })
      await expect(field).toBeFocused()
      await expect(field).toHaveValue(url)
      await expect(field).toHaveAttribute('readonly', '')
      expect(await field.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd])).toEqual([0, url.length])
      await expect(page.getByRole('main')).not.toContainText('address bar')
    })
  })

  test('shows an anonymous gift with its recipient and from Santa, naming no one else in the page or its metadata', async ({ page, goto, request }) => {
    const gift = (await fixtureGifts(request)).find(g => g.anonymous)!
    const logins = (await fixtureLogins(request)).filter(login => login.length >= 5 && !login.includes(gift.to.login) && !gift.to.login.includes(login))
    expect(logins.length).toBeGreaterThan(10)
    const response = await goto(`/gift/${gift.id}`, { waitUntil: 'hydration' })
    const html = await response!.text()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${gift.kind === 'present' ? 'Present' : 'Ornament'} for ${gift.to.login}`)
    await expect(page.locator('.tree-tag').getByRole('definition')).toHaveText([gift.to.login, 'Santa'])
    expect(html).toContain(`content="${gift.kind === 'present' ? 'Present' : 'Ornament'} for ${gift.to.login} from Santa`)
    const rendered = await page.content()
    for (const login of logins) {
      expect(html, login).not.toContain(login)
      expect(rendered, login).not.toContain(login)
    }
    expect(html).not.toContain('Sponsoring since')
    const bluesky = new URL((await page.getByRole('link', { name: /Share on Bluesky/ }).getAttribute('href'))!)
    expect(bluesky.searchParams.get('text')).toBe(`Merry Christmas ${gift.to.login}! 🎅\n\n${new URL(`/gift/${gift.id}`, page.url()).href}`)
    if (gift.kind === 'present') await expect(page.locator('.tree-tag')).toContainText('A sponsorship')

    const image = await request.get(ogImagePath(html))
    expect(image.status()).toBe(200)
    expect(image.headers()['content-type']).toContain('image/png')
    const png = await image.body()
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630])
  })

  test('describes itself to a crawler with the sentence its tag shows, and an image alt that starts with the gift', async ({ request }) => {
    const gifts = await fixtureGifts(request)
    const gift = gifts.find(g => !g.anonymous && g.kind === 'present') as Extract<Gift, { kind: 'present', anonymous: false }>
    const html = await (await request.get(`/gift/${gift.id}`)).text()
    const description = meta(html, 'property', 'og:description')
    expect(description).toBe(meta(html, 'name', 'description'))
    expect(description).toContain(`Present for ${gift.to.login} from ${gift.from.login}`)
    const alt = meta(html, 'property', 'og:image:alt')!
    expect(alt.startsWith('A ')).toBe(true)
    expect(alt.endsWith(`. ${description}`)).toBe(true)

    const anonymous = gifts.find(g => g.anonymous)!
    const santa = await (await request.get(`/gift/${anonymous.id}`)).text()
    expect(meta(santa, 'property', 'og:description')).toBe(meta(santa, 'name', 'description'))
    expect(meta(santa, 'property', 'og:description')).toContain('from Santa')
  })

  for (const width of [1440, 390, 320]) {
    test(`draws the gift large and whole-pixel, a present on the ground and an ornament hanging, at ${width} pixels wide`, async ({ page, goto, request }) => {
      await page.setViewportSize({ width, height: 900 })
      const gifts = await fixtureGifts(request)
      for (const kind of ['present', 'ornament'] as const) {
        const gift = gifts.find(g => g.kind === kind && !g.anonymous)!
        await goto(`/gift/${gift.id}`, { waitUntil: 'hydration' })
        const stage = (await page.locator('.gift__stage').boundingBox())!
        const sprite = page.locator('.gift__sprite')
        const box = (await sprite.boundingBox())!
        const viewBox = (await sprite.getAttribute('viewBox'))!.split(' ').map(Number)
        const scale = box.width / viewBox[2]!
        expect(scale, kind).toBe(Math.round(scale))
        expect(box.height / viewBox[3]!).toBe(scale)
        expect(box.height, kind).toBeGreaterThan(stage.height * 0.4)
        expect(box.x).toBeGreaterThanOrEqual(stage.x)
        expect(box.x + box.width).toBeLessThanOrEqual(stage.x + stage.width)
        const ground = stage.y + stage.height - 3 - 30
        if (kind === 'present') expect(Math.abs(box.y + box.height - ground), kind).toBeLessThanOrEqual(2)
        else expect(box.y - stage.y - 3, kind).toBeLessThanOrEqual(41)
        if (width >= 768) await expect(page.locator('.gift__card .tree-tag__string'), kind).toBeVisible()
        else await expect(page.locator('.gift__card .tree-tag__string'), kind).toBeHidden()
      }
    })
  }

  test('responds with 404 for an unknown or malformed ID', async ({ goto }) => {
    expect((await goto('/gift/00000000000000000000'))!.status()).toBe(404)
    expect((await goto('/gift/not-a-gift'))!.status()).toBe(404)
  })

  test('draws the share image of a public or Santa present or ornament, 1200 by 630', async ({ request }) => {
    const gifts = await fixtureGifts(request)
    for (const kind of ['present', 'ornament'] as const) {
      for (const anonymous of [false, true]) {
        const gift = gifts.find(g => g.kind === kind && g.anonymous === anonymous && g.to.login.length < 20 && (g.anonymous || g.from.login.length < 20))!
        const label = `${anonymous ? 'Santa' : 'public'} ${kind}`
        const image = await request.get(ogImagePath(await (await request.get(`/gift/${gift.id}`)).text()))
        expect(image.status(), label).toBe(200)
        expect(image.headers()['content-type'], label).toContain('image/png')
        const png = await image.body()
        expect([png.readUInt32BE(16), png.readUInt32BE(20)], label).toEqual([1200, 630])
      }
    }
  })

  test('caches gift OG images briefly so a change to anonymous shows up soon', async ({ request }) => {
    const gift = (await fixtureGifts(request)).find(g => !g.anonymous)!
    const html = await (await request.get(`/gift/${gift.id}`)).text()
    const path = ogImagePath(html)
    expect(path).toContain(`id_${gift.id}`)
    expect(path).not.toContain(gift.to.login)
    expect(path).toContain('cache_300')
  })
})
