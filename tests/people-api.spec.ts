import { expect, test } from '@nuxt/test-utils/playwright'
import { fakeGitHubServer } from './support/fake-github'

const server = fakeGitHubServer('people-api')
test.use({ nuxt: server.nuxt })

test('validates the person route and its query', async ({ request }) => {
  const refused = [
    ['/api/people/not--valid', 404],
    ['/api/people/maintainer-one?direction=sideways', 400],
    ['/api/people/maintainer-one?direction=from', 400],
    ['/api/people/maintainer-one?after=abc', 400],
    ['/api/people/maintainer-one?after=0123456789ABCDEF0123', 400],
    ['/api/people/maintainer-one?before=abc', 400],
    ['/api/people/maintainer-one?limit=0', 400],
    ['/api/people/maintainer-one?limit=101', 400],
    ['/api/people/maintainer-one?limit=1&limit=2', 400],
  ] as const
  for (const [path, status] of refused) {
    expect((await request.get(path)).status(), path).toBe(status)
  }
  expect((await request.get('/api/people/maintainer-one')).status()).toBe(404)
})
