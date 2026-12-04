import { expect, fixtureGifts, fixtureServer, test } from './helpers'

test.use({ nuxt: fixtureServer('small') })

test.describe('gift list', () => {
  test('lists gifts with the same tag information as the tree', async ({ page, goto, request }) => {
    const gifts = await fixtureGifts(request)
    expect(gifts.every(g => g.placedAt.endsWith('T00:00:00.000Z'))).toBe(true)
    await goto('/gifts', { waitUntil: 'hydration' })
    await expect(page).toHaveTitle('Every gift on the tree · merrychristmas.dev')
    await expect(page.locator('.gifts__header p')).toHaveText('Each present is a GitHub sponsorship and each ornament is a thank-you.')
    const items = page.getByRole('list').filter({ has: page.getByRole('heading', { level: 2 }) }).getByRole('listitem')
    await expect(items).toHaveCount(24)

    const first = gifts[0]!
    const card = items.first()
    const title = `${first.kind === 'present' ? 'Present' : 'Ornament'} for ${first.to.login}`
    await expect(card.getByRole('heading')).toHaveText(title)
    await expect(card.getByRole('heading')).toHaveClass(/visually-hidden/)
    await expect(card.getByRole('term')).toHaveText(['To', 'From'])
    await expect(card).toContainText(first.anonymous ? 'Santa' : first.from.login)
    await expect(card.getByRole('img')).toHaveAccessibleName(/^A /)
    await expect(card.getByRole('link', { name: /Show it on the tree/ })).toHaveAttribute('href', `/?gift=${first.id}`)
    await expect(card.getByRole('link', { name: /Show it on the tree/ })).toHaveAccessibleName(`Show it on the tree: ${title}`)
    await expect(card.getByRole('link', { name: /^View it/ })).toHaveAttribute('href', `/gift/${first.id}`)
    await expect(card.getByRole('link', { name: /^View it/ })).toHaveAccessibleName(`View it: ${title}`)
  })

  test('shows an anonymous gift to its recipient from Santa', async ({ page, goto, request }) => {
    const anonymous = (await fixtureGifts(request)).find(g => g.anonymous)!
    await goto('/gifts', { waitUntil: 'hydration' })
    const card = page.getByRole('listitem').filter({ has: page.locator(`a[href="/gift/${anonymous.id}"]`) })
    await expect(card.getByRole('heading')).toHaveText(`${anonymous.kind === 'present' ? 'Present' : 'Ornament'} for ${anonymous.to.login}`)
    await expect(card.getByRole('term')).toHaveText(['To', 'From'])
    await expect(card.getByRole('definition')).toHaveText([anonymous.to.login, 'Santa'])
    await expect(card.getByRole('definition').nth(1).getByRole('link')).toHaveCount(0)
    await expect(card.locator('a[href^="https://github.com/"]')).toHaveCount(1)
    await expect(card.locator('a[href^="https://github.com/"]')).toHaveAttribute('href', `https://github.com/${anonymous.to.login}`)
    await expect(card.locator('.tree-tag__hole')).toBeVisible()
    await expect(card).not.toContainText('Sponsoring since')
  })

  test('finds an anonymous gift by its recipient', async ({ page, goto, request }) => {
    const anonymous = (await fixtureGifts(request)).find(g => g.anonymous)!
    await goto(`/gifts?q=${anonymous.to.login}`, { waitUntil: 'hydration' })
    await expect(page.locator(`a[href="/gift/${anonymous.id}"]`).first()).toBeVisible()
    await expect(page.getByText('Matches the recipient, or the sender of a public gift.')).toBeVisible()
  })

  test('writes each tag in at most two type styles, with every handle a GitHub link that reads as one without colour', async ({ page, goto, request }) => {
    const gifts = (await fixtureGifts(request)).filter(g => !g.anonymous).slice(0, 6)
    await goto('/gifts', { waitUntil: 'hydration' })
    for (const gift of gifts) {
      if (gift.anonymous) continue
      const tag = page.getByRole('listitem').filter({ has: page.locator(`a[href="/gift/${gift.id}"]`) }).locator('.tree-tag')
      for (const party of [gift.to, gift.from]) {
        const link = tag.getByRole('link', { name: party.login, exact: true })
        await expect(link).toHaveAttribute('href', `https://github.com/${party.login}`)
        expect(await link.getAttribute('target')).toBeNull()
        expect(await link.evaluate(a => getComputedStyle(a).textDecorationLine)).toContain('underline')
        const avatar = tag.locator(`img[src="${party.avatarUrl}"]`)
        await expect(avatar).toHaveAttribute('alt', '')
        expect(await avatar.evaluate(img => [getComputedStyle(img).outlineStyle, getComputedStyle(img).borderStyle])).toEqual(['none', 'none'])
      }
      const styles = await tag.evaluate((root) => {
        const seen = new Set<string>()
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const el = node.parentElement!
          if (!node.textContent!.trim() || el.closest('.visually-hidden')) continue
          const s = getComputedStyle(el)
          seen.add(`${s.fontFamily}|${s.fontSize}|${s.fontWeight}|${s.fontStyle}|${s.textTransform}|${s.letterSpacing}`)
        }
        return [...seen]
      })
      expect(styles.length, styles.join('\n')).toBeLessThanOrEqual(2)
    }
  })

  for (const width of [1440, 390, 320]) {
    test(`draws each gift large, whole-pixel and lined up with its tag, with no canvas, at ${width} pixels wide`, async ({ page, goto }) => {
      await page.setViewportSize({ width, height: 900 })
      await goto('/gifts', { waitUntil: 'hydration' })
      await expect(page.locator('.gifts__list canvas')).toHaveCount(0)
      for (const card of (await page.locator('.gift-card').all()).slice(0, 6)) {
        const frame = (await card.locator('.gift-card__art').boundingBox())!
        const tag = (await card.locator('.tree-tag').boundingBox())!
        const sprite = card.locator('.gift-card__sprite')
        const box = (await sprite.boundingBox())!
        const viewBox = (await sprite.getAttribute('viewBox'))!.split(' ').map(Number)
        const scale = box.width / viewBox[2]!
        expect(scale).toBe(Math.round(scale))
        expect(scale).toBeGreaterThanOrEqual(4)
        expect(box.height).toBeGreaterThan(frame.height * 0.4)
        if (width >= 480) expect(Math.abs(frame.y - tag.y)).toBeLessThanOrEqual(1)
        else expect(frame.y + frame.height).toBeLessThanOrEqual(tag.y)
      }
    })

    test(`ties each tag to its gift with one string at ${width} pixels wide`, async ({ page, goto }) => {
      await page.setViewportSize({ width, height: 900 })
      await goto('/gifts', { waitUntil: 'hydration' })
      for (const card of (await page.locator('.gift-card').all()).slice(0, 6)) {
        const tag = card.locator('.tree-tag')
        const across = card.locator('.tree-tag__string')
        const down = await tag.evaluate(el => getComputedStyle(el, '::before').content !== 'none')
        if (width >= 480) {
          await expect(across).toBeVisible()
          expect(down).toBe(false)
        }
        else {
          await expect(across).toBeHidden()
          expect(down).toBe(true)
        }
      }
    })

    test(`shows each card's links as buttons of at least 44 pixels, inside their row, at ${width} pixels wide`, async ({ page, goto }) => {
      await page.setViewportSize({ width, height: 900 })
      await goto('/gifts', { waitUntil: 'hydration' })
      for (const card of (await page.locator('.gift-card').all()).slice(0, 6)) {
        const row = (await card.locator('.gift-card__links').boundingBox())!
        const view = (await card.getByRole('link', { name: /^View it/ }).boundingBox())!
        const show = (await card.getByRole('link', { name: /^Show it on the tree/ }).boundingBox())!
        for (const box of [view, show]) {
          expect(box.height).toBeGreaterThanOrEqual(44)
          expect(Math.round(box.x + box.width)).toBeLessThanOrEqual(Math.round(row.x + row.width))
        }
        const sideBySide = Math.abs(view.y - show.y) < 1
        if (width === 320) expect(sideBySide).toBe(true)
        if (sideBySide) expect(Math.round(view.x + view.width)).toBeLessThanOrEqual(Math.round(show.x))
        else expect(Math.round(view.y + view.height)).toBeLessThanOrEqual(Math.round(show.y))
      }
    })

    test(`keeps each "Show it on the tree" link on one line at ${width} pixels wide`, async ({ page, goto }) => {
      await page.setViewportSize({ width, height: 900 })
      await goto('/gifts', { waitUntil: 'hydration' })
      const links = page.getByRole('link', { name: /^Show it on the tree/ })
      await expect(links).toHaveCount(24)
      for (const link of await links.all()) {
        expect(await link.evaluate(a => a.getClientRects().length)).toBe(1)
      }
    })
  }

  test.describe('at 320 pixels wide', () => {
    test.use({ viewport: { width: 320, height: 800 } })

    test('fits long, organisation and one-letter handles inside their tags', async ({ page, goto }) => {
      for (const q of ['', 'a-maintainer-with-a-very-long-login-nam', 'the-open-source-collective-of-long-nam', 'z']) {
        await goto(`/gifts?q=${q}`, { waitUntil: 'hydration' })
        const tags = page.locator('.tree-tag__paper')
        await expect(tags.first()).toBeVisible()
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
        for (const tag of (await tags.all()).slice(0, 4)) {
          expect(await tag.evaluate(el => el.scrollWidth <= el.clientWidth), q).toBe(true)
          const box = (await tag.boundingBox())!
          expect(box.x + box.width).toBeLessThanOrEqual(320)
        }
      }
    })
  })

  test('searches by login on open gifts and keeps the search in the URL', async ({ page, goto }) => {
    await goto('/gifts', { waitUntil: 'hydration' })
    await page.getByLabel('GitHub login').fill('mitten')
    await page.getByLabel('Show', { exact: true }).selectOption('present')
    await page.getByRole('button', { name: 'Search' }).click()
    await expect(page).toHaveURL(/\/gifts\?q=mitten&kind=present$/)
    await expect(page.locator('#results')).toHaveText(/^\d+ presents? matching “mitten”\.$/)
    await expect(page.getByRole('status').filter({ hasText: 'matching “mitten”' })).toBeVisible()
    const headings = page.getByRole('heading', { level: 2 })
    await expect(headings.first()).toBeVisible()
    for (const heading of await headings.all()) await expect(heading).toHaveText(/^Present for /)
    for (const item of await page.getByRole('listitem').filter({ has: headings }).all()) {
      await expect(item).toContainText('mitten')
    }
  })

  test('says so when nothing matches', async ({ page, goto }) => {
    await goto('/gifts?q=nobody-has-this-login', { waitUntil: 'hydration' })
    await expect(page.locator('#results')).toHaveText('No gifts matching “nobody-has-this-login”.')
    await expect(page.getByRole('heading', { level: 2 })).toHaveCount(0)
  })

  test('pages forwards and back', async ({ page, goto }) => {
    await goto('/gifts', { waitUntil: 'hydration' })
    const firstTitle = await page.getByRole('heading', { level: 2 }).first().textContent()
    await page.getByRole('link', { name: 'Next page' }).click()
    await expect(page.locator('#results')).toHaveText('Page 2: 24 gifts.')
    await expect(page.getByRole('heading', { level: 2 }).first()).not.toHaveText(firstTitle!)
    await page.getByRole('link', { name: 'Previous page' }).click()
    await expect(page.locator('#results')).toHaveText('Page 1: 24 gifts.')
    await expect(page.locator('#results')).toBeFocused()
    await expect(page.getByRole('heading', { level: 2 }).first()).toHaveText(firstTitle!)
    await expect(page.getByRole('link', { name: 'Previous page' })).toHaveCount(0)
  })

  test('changes page from the bottom of the list to the top of the results, focused there and said once, and goes back to where it was', async ({ page, goto }) => {
    await page.setViewportSize({ width: 1280, height: 700 })
    await page.addInitScript(() => {
      const w = window as unknown as { __said: string[] }
      w.__said = []
      new MutationObserver(() => {
        for (const region of document.querySelectorAll('main [role="status"], main [aria-live]')) {
          const text = region.textContent!.trim()
          if (text && w.__said.at(-1) !== text) w.__said.push(text)
        }
      }).observe(document, { subtree: true, childList: true, characterData: true })
    })
    await goto('/gifts', { waitUntil: 'hydration' })
    const next = page.getByRole('link', { name: 'Next page' })
    await next.scrollIntoViewIfNeeded()
    const bottom = await page.evaluate(() => Math.round(window.scrollY))
    expect(bottom).toBeGreaterThan(300)
    await next.focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\?after=[0-9a-f]{20}#results$/)
    const results = page.locator('#results')
    await expect(results).toHaveText('Page 2: 24 gifts.')
    await expect(results).toBeFocused()
    // The page scrolls there smoothly, so wait for it to arrive rather than reading it mid-way.
    await expect.poll(async () => {
      const y = Math.round((await results.boundingBox())!.y)
      return y >= -1 && y <= 24
    }).toBe(true)
    expect(await page.evaluate(() => (window as unknown as { __said: string[] }).__said.filter(text => text.includes('Page 2')))).toEqual([])

    await page.goBack()
    await expect(results).toHaveText('Page 1: 24 gifts.')
    await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(bottom)
  })

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false })

    test('changes page to the top of the results', async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 700 })
      await page.goto('/gifts')
      await page.getByRole('link', { name: 'Next page' }).click()
      await expect(page).toHaveURL(/#results$/)
      await expect(page.locator('#results')).toHaveText('Page 2: 24 gifts.')
      await expect.poll(async () => Math.round((await page.locator('#results').boundingBox())!.y)).toBeLessThanOrEqual(24)
      expect((await page.locator('#results').boundingBox())!.y).toBeGreaterThanOrEqual(8)
    })

    test('still searches and pages', async ({ page }) => {
      await page.goto('/gifts')
      await page.getByLabel('GitHub login').fill('mitten')
      await page.getByRole('button', { name: 'Search' }).click()
      await expect(page).toHaveURL(/q=mitten/)
      await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible()
      await page.goto('/gifts')
      await page.getByRole('link', { name: 'Next page' }).click()
      await expect(page.getByText('Page 2:')).toBeVisible()
    })
  })
})
