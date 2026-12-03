import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page, Request } from '@playwright/test'
import { api, fakeGitHubServer, returnFromGitHub, signIn } from './support/fake-github'

const server = fakeGitHubServer('site')
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

const FIRST_LOAD_TIMEOUT = 30_000
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\/(avatars\.githubusercontent\.com|github\.com)\//, route => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
})

function account(page: Page) {
  return page.locator('#account-controls')
}

function accountToggle(page: Page) {
  return account(page).locator('summary')
}

test('a signed-out visitor can start from the header', async ({ page }) => {
  await page.goto('/gifts')
  const signIn = page.getByRole('banner').getByRole('link', { name: 'Sign in with GitHub' })
  await expect(signIn).toHaveAttribute('href', '/auth/github?return=%2Fgifts')
  await expect(signIn).toHaveText('Sign in with GitHub')
  for (const [width, whole] of [[320, false], [360, true], [390, true], [430, false], [540, true], [600, true], [700, true], [768, true], [1280, true]] as const) {
    await page.setViewportSize({ width, height: 640 })
    await expect(signIn).toHaveAccessibleName('Sign in with GitHub')
    await expect(signIn).toBeVisible()
    const shown = await signIn.evaluate(link => [...link.querySelectorAll('span')].every(span => span.getBoundingClientRect().width > 1))
    expect(shown, `the whole label at ${width}`).toBe(whole)
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `no overflow at ${width}`).toBeLessThanOrEqual(width)
  }
})

test('the wordmark is the way to the tree from every other page', async ({ page }) => {
  await page.goto('/gifts')
  const banner = page.getByRole('banner')
  const wordmark = banner.getByRole('link', { name: 'merrychristmas.dev, home', exact: true })
  await expect(wordmark).toHaveAttribute('href', '/')
  await expect(wordmark).not.toHaveAttribute('aria-current', /./)
  await expect(banner.getByRole('link')).toHaveText(['merrychristmas.dev', 'All gifts', 'Discover', 'Sign in with GitHub'])
  await expect(banner.getByRole('link', { name: 'Discover', exact: true })).toHaveAttribute('href', '/discover')
  await expect(banner.getByRole('link', { name: 'All gifts', exact: true })).toHaveAttribute('aria-current', 'page')
  await page.goto('/')
  await expect(banner).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'merrychristmas.dev, home', exact: true })).toHaveCount(0)
})

for (const signedIn of [false, true]) {
  test(`fits the header, with Discover, from 320 pixels wide ${signedIn ? 'signed in' : 'signed out'}`, async ({ page }) => {
    if (signedIn) await signIn(page, 'alice')
    const banner = page.getByRole('banner')
    const account = signedIn ? banner.locator('summary') : banner.getByRole('link', { name: 'Sign in with GitHub' })
    await page.goto('/gifts')
    for (const width of [320, 360, 390, 430, 600, 768, 1280]) {
      await page.setViewportSize({ width, height: 640 })
      const parts = [banner.locator('.site__wordmark'), banner.getByRole('link', { name: 'All gifts', exact: true }), banner.getByRole('link', { name: 'Discover', exact: true }), account]
      const header = (await banner.boundingBox())!
      const boxes = []
      await expect(parts[0]!).toBeVisible()
      for (const part of parts) {
        if (await part.isVisible()) boxes.push((await part.boundingBox())!)
      }
      const label = `at ${width}`
      expect(boxes.length, `${label}: the parts shown`).toBe(4)
      for (const [i, box] of boxes.entries()) {
        expect(box.x, `${label}: part ${i} on screen`).toBeGreaterThanOrEqual(0)
        expect(box.x + box.width, `${label}: part ${i} on screen`).toBeLessThanOrEqual(width)
        expect(box.y, `${label}: part ${i} in the header`).toBeGreaterThanOrEqual(header.y)
        expect(box.y + box.height, `${label}: part ${i} in the header`).toBeLessThanOrEqual(header.y + header.height)
        for (const other of boxes.slice(0, i)) expect(overlaps(box, other), `${label}: part ${i} clear of the others`).toBe(false)
        if (width < 416) continue
        expect(Math.abs(box.y + box.height / 2 - (header.y + header.height / 2)), `${label}: part ${i} centred`).toBeLessThanOrEqual(2)
        if (i > 0) expect(box.x, `${label}: part ${i} after the one before`).toBeGreaterThanOrEqual(boxes[i - 1]!.x + boxes[i - 1]!.width)
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth), label).toBeLessThanOrEqual(width)
    }
  })
}

test('the header shows the signed-in account, its pages and sign-out', async ({ page }) => {
  await signIn(page, 'alice')
  const toggle = accountToggle(page)
  await expect(toggle).toHaveText(/alice/)
  await toggle.click()
  const banner = page.getByRole('banner')
  await expect(banner.getByText('Signed in as alice')).toBeVisible()
  const menu = banner.locator('.account-menu__panel')
  await expect(menu.getByRole('link')).toHaveText(['Your gifts'])
  await expect(menu.getByRole('link', { name: 'Your gifts' })).toHaveAttribute('href', '/me')
  await expect(banner.getByRole('button', { name: 'Find mine' })).toHaveCount(0)

  await page.keyboard.press('Escape')
  await expect(banner.getByRole('link', { name: 'Your gifts' })).toBeHidden()
  await expect(toggle).toBeFocused()

  await page.goto('/gifts')
  await toggle.click()
  await menu.getByRole('link', { name: 'Your gifts' }).click()
  await expect(page).toHaveURL(/\/me$/)
  await expect(banner.getByRole('link', { name: 'Your gifts' })).toBeHidden()

  await toggle.click()
  await banner.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(account(page)).toHaveCount(0)
  expect((await api(page, 'GET', '/api/account/gifts')).status).toBe(401)
})

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false })

  test('signs in from /discover and out from the tree', async ({ page }) => {
    await page.goto('/discover')
    const start = page.getByRole('main').getByRole('link', { name: 'Sign in with GitHub' })
    await expect(start).toHaveAttribute('href', '/auth/github?return=%2Fdiscover')
    await returnFromGitHub(page, 'alice', (await start.getAttribute('href'))!)
    await page.waitForURL(/\/discover$/)
    await accountToggle(page).click()
    await expect(page.getByRole('banner').getByRole('link', { name: 'Your gifts' })).toBeVisible()
    // Playwright disables scripts without telling the HTML parser, so `noscript` styles stay unparsed here and are read from the markup.
    for (const [path, note, selector] of [
      ['/me', 'This page reads your sponsorships and changes your gifts with JavaScript. Turn it on to place, change or remove them.', 'account__noscript'],
      ['/discover', 'Reading a lockfile and scanning happen in your browser, so this page needs JavaScript.', 'noscript-note'],
    ]) {
      const html = await (await page.request.get(path!)).text()
      expect(html, path).toContain(note)
      expect(html, path).toContain(`<noscript><style>.${selector}{display:block!important}</style></noscript>`)
    }
    await page.goto('/')
    await accountToggle(page).click()
    await account(page).getByRole('button', { name: 'Sign out' }).click()
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(account(page)).toHaveCount(0)
    expect((await api(page, 'GET', '/api/account/gifts')).status).toBe(401)
  })
})

test('pages that can carry the signed-in account are never shared-cached', async ({ page }) => {
  await signIn(page, 'alice')
  for (const path of ['/', '/gifts', '/me', '/discover', '/privacy', '/api/_auth/session']) {
    expect((await page.request.get(path)).headers()['cache-control'], path).toBe('private, no-store')
  }
  for (const path of ['/gift/00000000000000000000', '/gift/ZZ', '/nope.png', '/_x']) {
    const response = await page.request.get(path, { headers: { accept: 'text/html' } })
    expect(response.status(), path).toBe(404)
    expect(await response.text(), path).toContain('alice')
    expect(response.headers()['cache-control'], path).toBe('private, no-store')
  }
})

test('no stylesheet holds up the first paint', async ({ request }) => {
  // A stylesheet blocks the first paint unless Nuxt inlined it or critical-css deferred it.
  const disabled = (tag: string) => /\sdisabled(?=[\s/>])/.test(tag)
  const deferred = (tag: string) => /\smedia="print"/.test(tag) && /\sonload="this\.media='all'"/.test(tag)
  for (const path of ['/', '/gifts', '/me', '/discover', '/privacy']) {
    const html = await (await request.get(path, { headers: { accept: 'text/html' } })).text()
    expect(html, path).not.toContain('data-beasties-skip')
    const stylesheets = [...html.replace(/<noscript>[\s\S]*?<\/noscript>/g, '').matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*>/g)].map(([tag]) => tag)
    expect(stylesheets.filter(tag => !disabled(tag) && !deferred(tag)), path).toEqual([])
    expect(stylesheets.some(deferred), path).toBe(true)
  }
})

test('an unknown path gets a 404 from the server before the app routes it', async ({ request }) => {
  // The app's router would report the query as `?probe=~`.
  const response = await request.get('/no-such-page?probe=%7E', { headers: { accept: 'text/html' } })
  expect(response.status()).toBe(404)
  expect(response.statusText()).toBe('Page not found: /no-such-page?probe=%7E')
  const page = await request.get('/privacy?probe=%7E', { headers: { accept: 'text/html' } })
  expect(page.status()).toBe(200)
})

for (const signedIn of [false, true]) {
  test(`an unknown path shows the site's not found page ${signedIn ? 'signed in' : 'signed out'}`, async ({ page }) => {
    if (signedIn) await signIn(page, 'alice')
    const errors: string[] = []
    page.on('console', (message) => {
      if (message.location().url.endsWith('/no-such-page') && message.text().includes('status of 404')) return
      if (message.type() === 'error' || /hydration/i.test(message.text())) errors.push(message.text())
    })
    for (const path of ['/no-such-page', '/gift/a/b', '/no-such-page.php']) {
      const response = await page.request.get(path, { headers: { accept: 'text/html' } })
      expect(response.status(), path).toBe(404)
      expect(response.headers()['cache-control'], path).toBe('private, no-store')
      expect((await response.text()).includes('alice'), path).toBe(signedIn)
    }
    const response = await page.goto('/no-such-page', { waitUntil: 'networkidle' })
    expect(response!.status()).toBe(404)
    await expect(page).toHaveTitle('Not found · merrychristmas.dev')
    const main = page.getByRole('main')
    await expect(main.getByRole('heading', { level: 1 })).toHaveText('Not found')
    await expect(main).toContainText('Nothing is at this address. A gift\'s link stops working once it is removed or switched between public and anonymous.')
    await expect(main.getByRole('link')).toHaveText(['Back to the tree', 'Browse every gift'])
    await expect(main.getByRole('link', { name: 'Back to the tree' })).toHaveAttribute('href', '/')
    const banner = page.getByRole('banner')
    if (signedIn) await expect(accountToggle(page)).toHaveText(/alice/)
    else await expect(banner.getByRole('link', { name: 'Sign in with GitHub' })).toBeVisible()
    await main.getByRole('link', { name: 'Browse every gift' }).click()
    await expect(page).toHaveURL(/\/gifts$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Every gift on the tree' })).toBeVisible()
    expect(errors).toEqual([])
  })
}

test('a cross-site sign-out form is refused', async ({ page }) => {
  await signIn(page, 'alice')
  const response = await page.request.post('/auth/sign-out', { headers: { 'origin': 'https://evil.example', 'sec-fetch-site': 'cross-site' }, maxRedirects: 0 })
  expect(response.status()).toBe(403)
  expect((await api(page, 'GET', '/api/account/gifts')).status).toBe(200)
})

test('Find mine is only on the tree, and goes to the first of the user\'s public gifts by ID, skipping pending ones', async ({ page }) => {
  await signIn(page, 'alice')
  const presents = page.getByRole('region', { name: 'Your presents' })
  await presents.locator('.items > li').filter({ hasText: 'maintainer-two' }).getByRole('button', { name: /^Place under the tree/ }).waitFor({ timeout: FIRST_LOAD_TIMEOUT })
  await presents.getByRole('button', { name: 'Place all 3 under the tree' }).click()
  await expect(page.getByRole('main').getByRole('status').first()).toHaveText(/^Placed 3 presents/)
  const gifts = (await api(page, 'GET', '/api/account/gifts')).json as { id: string, to: { login: string }, pending: boolean }[]
  const onTree = gifts.filter(g => !g.pending)
  expect(onTree.map(g => g.to.login).sort()).toEqual(['maintainer-one', 'tiny-org'])
  const first = onTree.map(g => g.id).sort()[0]!
  const firstLogin = onTree.find(g => g.id === first)!.to.login

  await page.goto('/gifts')
  await accountToggle(page).click()
  await expect(page.getByRole('banner').getByRole('link', { name: 'Your gifts' })).toBeVisible()
  await expect(page.getByRole('banner').getByRole('button', { name: 'Find mine' })).toHaveCount(0)

  await page.goto('/')
  const tree = page.getByRole('application', { name: /^Christmas tree with/ })
  await expect(tree).toHaveAccessibleName(/presents and/)
  const find = page.getByRole('main').getByRole('button', { name: 'Find mine' })
  await find.click()
  const tag = page.locator('.tree-view__tag')
  await expect(tag).toContainText(`Present for ${firstLogin}`)
  await expect(tag.getByRole('link', { name: 'Open this gift\'s page' })).toHaveAttribute('href', `/gift/${first}`)
  await expect(tag.getByRole('group', { name: 'Your gifts' })).toContainText('1 of 2')
})

test('steps through the user\'s gifts on the tree, keeps the list in the browser and forgets it on sign-out', async ({ page }) => {
  await signIn(page, 'alice')
  expect((await api(page, 'POST', '/api/account/ornaments', { to: 'carol', message: 'thanks', anonymous: false })).status).toBe(201)
  const mine = ((await api(page, 'GET', '/api/account/gifts')).json as { id: string, pending: boolean }[]).filter(g => !g.pending).map(g => g.id).sort()
  expect(mine).toHaveLength(3)

  const requests: Request[] = []
  const remember = (request: Request) => {
    requests.push(request)
  }
  page.on('request', remember)
  await page.goto('/')
  const tree = page.getByRole('application', { name: /^Christmas tree with/ })
  await expect(tree).toHaveAccessibleName(/presents and/)
  const find = page.getByRole('main').getByRole('button', { name: 'Find mine' })
  await find.click()
  const tag = page.locator('.tree-view__tag')
  const open = tag.getByRole('link', { name: 'Open this gift\'s page' })
  const stepper = tag.getByRole('group', { name: 'Your gifts' })
  await expect(stepper).toContainText('1 of 3')
  await expect(open).toHaveAttribute('href', `/gift/${mine[0]}`)
  await stepper.getByRole('button', { name: 'Next of your gifts' }).click()
  await expect(stepper).toContainText('2 of 3')
  await expect(open).toHaveAttribute('href', `/gift/${mine[1]}`)
  await stepper.getByRole('button', { name: 'Next of your gifts' }).click()
  await expect(stepper).toContainText('3 of 3')
  await expect(open).toHaveAttribute('href', `/gift/${mine[2]}`)
  await stepper.getByRole('button', { name: 'Previous of your gifts' }).click()
  await expect(stepper).toContainText('2 of 3')

  // Read each request's headers only once the page has stopped asking, so no read outlives the page.
  page.off('request', remember)
  const seen = await Promise.all(requests.map(async request => ({ url: request.url(), cookie: 'cookie' in await request.allHeaders(), body: request.postData() })))
  const carrying = seen.filter(r => mine.some(id => r.url.includes(id) || r.body?.includes(id)))
  for (const request of carrying) {
    expect(new URL(request.url).pathname).toMatch(/^\/api\/gifts\/[0-9a-f]{20}$/)
    expect(request.cookie).toBe(false)
  }
  expect(seen.some(r => mine.filter(id => r.url.includes(id) || r.body?.includes(id)).length > 1)).toBe(false)

  await accountToggle(page).click()
  await account(page).getByRole('button', { name: 'Sign out' }).click()
  await expect(account(page)).toHaveCount(0)
  await page.goto('/')
  await expect(tree).toHaveAccessibleName(/presents and/)
  await expect(page.getByRole('button', { name: 'Find mine' })).toHaveCount(0)
  expect(await page.evaluate(() => JSON.stringify((window as unknown as { __NUXT__?: unknown }).__NUXT__ ?? null))).not.toContain(mine[0])
})

type Box = { x: number, y: number, width: number, height: number }

function overlaps(a: Box, b: Box) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }, { width: 1728, height: 1000 }]) {
  test(`lays the footer on the snow at ${viewport.width} by ${viewport.height}, clear of the tree and its panels, so the first arrow key goes to the tree`, async ({ page }) => {
    await signIn(page, 'alice')
    await page.setViewportSize(viewport)
    await page.addInitScript(() => {
      window.__TREE_PERF__ = { frames: [] }
    })
    await page.goto('/')
    const tree = page.getByRole('application', { name: /^Christmas tree with/ })
    await expect(tree).toHaveAccessibleName(/presents and/)
    await page.waitForFunction(() => !!window.__TREE_PERF__?.fit)
    await expect(page.getByRole('main').getByRole('button', { name: 'Find mine' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(viewport.height)
    const canvas = (await page.locator('.tree-view__canvas').boundingBox())!
    expect(canvas.y + canvas.height).toBe(viewport.height)
    const footer = (await page.getByRole('contentinfo').boundingBox())!
    expect(footer.y + footer.height).toBe(viewport.height)
    expect(footer.x).toBeGreaterThanOrEqual(canvas.x)
    expect(footer.x + footer.width).toBeLessThanOrEqual(canvas.x + canvas.width)
    expect(footer.y).toBeGreaterThanOrEqual(canvas.y)
    expect(Math.abs(footer.x + footer.width / 2 - viewport.width / 2)).toBeLessThanOrEqual(1)
    const list = (await page.getByRole('contentinfo').getByRole('list').boundingBox())!
    expect(Math.abs(list.x + list.width / 2 - (footer.x + footer.width / 2))).toBeLessThanOrEqual(1)
    await expect(page.getByRole('contentinfo').locator('svg')).toHaveCount(4)
    const credit = viewport.width >= 1344 ? 'Made with by @danielroe and @trueberryless' : 'Made with by @danielroe'
    await expect(page.getByRole('contentinfo').getByRole('listitem')).toHaveText(['Privacy', 'Source', credit, 'Hosted on Vercel'], { useInnerText: true })
    const items = await Promise.all((await page.getByRole('contentinfo').getByRole('listitem').all()).map(async item => (await item.boundingBox())!))
    expect(new Set(items.map(box => Math.round(box.y))).size).toBe(1)
    for (const panel of [page.locator('.home__intro'), page.locator('.home__stats'), ...await page.locator('.tree-view__controls button').all()]) {
      const box = (await panel.boundingBox())!
      expect(overlaps(box, footer), await panel.textContent() ?? '').toBe(false)
    }
    const fit = await page.evaluate(() => window.__TREE_PERF__!.fit!)
    expect(overlaps({ ...fit, x: canvas.x + fit.x, y: canvas.y + fit.y }, footer), 'the whole tree over the footer').toBe(false)

    const hits = await page.evaluate(({ x, y }) => {
      const footer = document.querySelector('footer')!.getBoundingClientRect()
      const link = document.querySelector('footer a')!.getBoundingClientRect()
      return [document.elementFromPoint(footer.left + 4, y)?.tagName, document.elementFromPoint(x, footer.top + 2)?.tagName, document.elementFromPoint(link.left + link.width / 2, link.top + link.height / 2)?.textContent?.trim()]
    }, { x: footer.x + footer.width / 2, y: footer.y + footer.height / 2 })
    expect(hits).toEqual(['CANVAS', 'CANVAS', 'Privacy'])

    await expect(page.locator('body')).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    await expect(tree).toBeFocused()
    expect(await page.evaluate(() => scrollY)).toBe(0)

    const privacy = page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' })
    await privacy.focus()
    expect(await privacy.evaluate((el) => {
      const style = getComputedStyle(el)
      return [el.matches(':focus-visible'), style.outlineStyle, Number.parseFloat(style.outlineWidth) >= 2, style.outlineColor]
    })).toEqual([true, 'solid', true, 'rgb(16, 20, 43)'])
  })
}

test('puts the footer below the tree where the panels need the bottom of the view', async ({ page }) => {
  for (const viewport of [{ width: 1024, height: 768 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport)
    await page.goto('/')
    await expect(page.getByRole('application', { name: /^Christmas tree with/ })).toHaveAccessibleName(/presents and/)
    const canvas = (await page.locator('.tree-view__canvas').boundingBox())!
    const footer = (await page.getByRole('contentinfo').boundingBox())!
    expect(footer.y, `${viewport.width}`).toBeGreaterThanOrEqual(canvas.y + canvas.height)
    expect(footer.x).toBe(0)
    expect(footer.width).toBe(viewport.width)
  }
})

test('moves focus to the new page and announces it on client-side navigation', async ({ page }) => {
  await page.goto('/gifts')
  await page.getByRole('banner').getByRole('link', { name: 'merrychristmas.dev, home', exact: true }).click()
  const home = page.getByRole('heading', { level: 1, name: 'Merry Christmas to everyone who makes open source' })
  await expect(home).toBeFocused()
  expect((await home.boundingBox())!.height).toBeGreaterThan(20)
  await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' }).click()
  await expect(page).toHaveURL(/\/privacy$/)
  const heading = page.getByRole('heading', { level: 1, name: 'Privacy and removal' })
  await expect(heading).toBeFocused()
  await expect(page.locator('#nuxt-route-announcer, [aria-live]').filter({ hasText: 'Privacy and removal · merrychristmas.dev' })).toHaveCount(1)
})

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true })

  test('draws the new heading\'s ring only when the keyboard navigated', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const discover = page.getByRole('banner').getByRole('link', { name: 'Discover', exact: true })
    const heading = page.getByRole('heading', { level: 1 })
    const marked = () => heading.evaluate(el => el.matches(':focus-visible'))

    await page.goto('/gifts')
    await discover.tap()
    await expect(page).toHaveURL(/\/discover$/)
    await expect(heading).toBeFocused()
    expect(await marked()).toBe(false)

    await page.goto('/gifts')
    await discover.focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/discover$/)
    await expect(heading).toBeFocused()
    expect(await marked()).toBe(true)
  })
})

test('the footer links to the privacy page, the source, the authors and the host', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/gifts')
  const footer = page.getByRole('contentinfo')
  const links = footer.getByRole('link')
  await expect(links).toHaveCount(5)
  await expect(links).toHaveText(['Privacy', 'Source', '@danielroe', '@trueberryless', 'Vercel'])
  await expect(footer.getByRole('img')).toHaveCount(1)
  await expect(footer.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy')
  await expect(footer.getByRole('link', { name: 'Source' })).toHaveAttribute('href', 'https://github.com/danielroe/merrychristmas.dev')
  await expect(footer.getByRole('link', { name: '@danielroe' })).toHaveAttribute('href', 'https://github.com/danielroe')
  await expect(footer.getByRole('link', { name: '@trueberryless' })).toHaveAttribute('href', 'https://github.com/trueberryless')
  await expect(footer.getByRole('link', { name: 'Vercel' })).toHaveAttribute('href', 'https://vercel.com')
  for (const link of await footer.getByRole('link').all()) {
    await expect(link).not.toHaveAttribute('target', /./)
  }
  await expect(footer.getByRole('listitem')).toHaveText(['Privacy', 'Source', 'Made with by @danielroe and @trueberryless', 'Hosted on Vercel'])
  const flakes = footer.locator('.site-footer__flake')
  await expect(flakes).toHaveCount(3)
  for (const flake of await flakes.all()) {
    await expect(flake).toHaveAttribute('aria-hidden', 'true')
    await expect(flake).toBeHidden()
  }
  await expect(footer.getByRole('listitem').first().locator('svg')).toHaveCount(0)
  const heart = footer.getByRole('img', { name: 'love' })
  await expect(heart).toHaveAttribute('shape-rendering', 'crispEdges')
  expect(await heart.evaluate(el => el.tagName)).toBe('svg')

  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
})

test('separates the footer items with small pixel snowflakes on one line', async ({ page }) => {
  for (const [path, width, height, spacing] of [['/gifts', 1440, 900, 22], ['/gifts', 1280, 900, 22], ['/gifts', 768, 900, 22], ['/', 1440, 900, 11], ['/', 1280, 720, 11]] as const) {
    const label = `${path} at ${width}`
    await page.setViewportSize({ width, height })
    await page.goto(path)
    const footer = page.getByRole('contentinfo')
    const items = await footer.getByRole('listitem').all()
    const boxes = await Promise.all(items.map(async item => (await item.boundingBox())!))
    expect(new Set(boxes.map(box => Math.round(box.y))).size, label).toBe(1)
    const flakes = await footer.locator('.site-footer__flake').all()
    expect(flakes).toHaveLength(3)
    for (const [i, flake] of flakes.entries()) {
      await expect(flake).toBeVisible()
      const drawn = await flake.evaluate((el) => {
        const box = el.getBoundingClientRect()
        const before = el.closest('li')!.previousElementSibling!.getBoundingClientRect()
        const range = document.createRange()
        range.setStartAfter(el)
        range.setEndAfter(el.closest('li')!.lastChild!)
        return { rendering: el.getAttribute('shape-rendering'), cells: el.getAttribute('viewBox'), scale: box.width / 5, before: box.left - before.right, after: range.getBoundingClientRect().left - box.right }
      })
      expect(drawn.rendering).toBe('crispEdges')
      expect(drawn.cells).toBe('0 0 5 5')
      expect(Number.isInteger(drawn.scale), label).toBe(true)
      expect(drawn.before, `${label}: space before flake ${i}`).toBeGreaterThanOrEqual(spacing)
      expect(drawn.after, `${label}: space after flake ${i}`).toBeGreaterThanOrEqual(spacing)
    }
  }
})

test('the privacy page says how to ask for a removal', async ({ page }) => {
  await page.goto('/privacy')
  await expect(page).toHaveTitle('Privacy and removal · merrychristmas.dev')
  await expect(page.getByRole('link', { name: 'daniel@roe.dev' })).toHaveAttribute('href', 'mailto:daniel@roe.dev')
  const headings = await page.getByRole('main').getByRole('heading', { level: 2 }).allTextContents()
  expect(headings.at(-1)!.trim()).toBe('Trademarks')
  await expect(page.getByRole('region', { name: 'Trademarks' })).toContainText('Vercel, the Vercel design, Next.js and related marks, designs and logos are trademarks or registered trademarks of Vercel, Inc. or its affiliates in the US and other countries.')
})
