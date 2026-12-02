import { expect, test } from '@nuxt/test-utils/playwright'
import { api, fakeGitHubServer, signIn } from './support/fake-github'

const server = fakeGitHubServer('no-secret', { NUXT_GIFT_ID_SECRET: '' })
test.use({ nuxt: server.nuxt })

test('a production build without a gift ID secret fails loudly instead of falling back', async ({ page }) => {
  await signIn(page, 'alice')
  for (const [method, path, body] of [
    ['GET', '/api/account/sponsorships', undefined],
    ['POST', '/api/account/presents', { presents: [{ id: '0123456789abcdef0123', anonymous: false }] }],
    ['POST', '/api/account/ornaments', { to: 'helper', message: 'thanks', anonymous: false }],
  ] as const) {
    const response = await api(page, method, path, body)
    expect(response.status, path).toBe(500)
    expect(response.text, path).toContain('NUXT_GIFT_ID_SECRET')
  }
  expect((await api(page, 'GET', '/api/tree')).status).toBe(200)
})
