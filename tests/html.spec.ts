import { createRequire } from 'node:module'
import { expect, test } from '@nuxt/test-utils/playwright'
import type { Page } from '@playwright/test'
import { api, fakeGitHubServer, signIn } from './support/fake-github'

const server = fakeGitHubServer('html', { NUXT_TOTALS_ACCOUNT_IDS: '1001' })
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

// The module's runtime check never runs on Nitro v3, so its validator and rule set are used here.
const { HtmlValidate, formatterFactory } = createRequire(createRequire(import.meta.url).resolve('@nuxtjs/html-validator'))('html-validate') as typeof import('html-validate')
const validator = new HtmlValidate({
  extends: ['html-validate:document', 'html-validate:recommended', 'html-validate:standard'],
  rules: {
    'svg-focusable': 'off',
    'no-unknown-elements': 'error',
    'void-style': 'off',
    'no-trailing-whitespace': 'off',
    'require-sri': 'off',
    'attribute-boolean-style': 'off',
    'doctype-style': 'off',
    'no-inline-style': 'off',
    'prefer-native-element': 'off',
  },
})

async function expectValidHtml(page: Page, path: string, status = 200) {
  const response = await page.request.get(path)
  expect(response.status(), path).toBe(status)
  const html = (await response.text()).replace(/ ?data-v-[-A-Za-z0-9]+(=["'][^"']*["'])?/g, '')
  const report = await validator.validateString(html)
  expect(report.valid ? '' : formatterFactory('stylish')(report.results), path).toBe('')
}

test('every page renders valid HTML, signed out and signed in', async ({ page }) => {
  await signIn(page, 'alice')
  const sponsorships = (await api(page, 'GET', '/api/account/sponsorships')).json as { id: string, to: { login: string }, isPrivate: boolean }[]
  await api(page, 'POST', '/api/account/presents', { presents: sponsorships.map(s => ({ id: s.id, anonymous: s.isPrivate })) })
  const gifts = (await api(page, 'GET', '/api/account/gifts')).json as { id: string, pending: boolean }[]
  const open = gifts.find(g => !g.pending)!
  const pending = gifts.find(g => g.pending)!

  const pages: [string, number?][] = [
    ['/'],
    ['/gifts'],
    ['/gifts?q=nobody-has-this-login'],
    ['/gifts?kind=present'],
    [`/gift/${open.id}`],
    [`/gift/${pending.id}`, 404],
    ['/gift/00000000000000000000', 404],
    ['/to/maintainer-one'],
    ['/to/-not-a-login', 404],
    ['/no-such-page', 404],
    ['/privacy'],
    ['/me'],
    ['/discover'],
  ]
  for (const [path, status] of pages) {
    await expectValidHtml(page, path, status)
  }
  expect(await (await page.request.get('/me')).text()).toContain('id="totals-heading"')
  await page.context().clearCookies()
  for (const [path, status] of pages) {
    await expectValidHtml(page, path, status)
  }
})
