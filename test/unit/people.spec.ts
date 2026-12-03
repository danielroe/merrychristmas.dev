import { describe, expect, it } from 'vitest'
import { createFakeFetch } from '../fixtures/github/fake-github'
import type { FakeRequest } from '../fixtures/github/fake-github'
import { createWorld } from '../fixtures/github/world'
import { createGitHubClient } from '../../server/utils/github'
import { searchPeople } from '../../server/utils/people'

function client(requests: FakeRequest[] = []) {
  return createGitHubClient('gho_alice', {
    fetch: createFakeFetch(createWorld(), { onRequest: request => requests.push(request) }),
  })
}

/** A GitHub that answers the user search with `items` and the profiles query with `profiles`. */
function respondWith(items: unknown[], profiles: unknown) {
  return createGitHubClient('gho_alice', {
    fetch: async (input) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      const body = url.pathname === '/graphql' ? profiles : { items }
      return new Response(JSON.stringify(body), { status: 200 })
    },
  })
}

describe('searchPeople', () => {
  it('finds users by part of their username, with their Sponsors listing', async () => {
    const requests: FakeRequest[] = []
    const found = await searchPeople(client(requests), 'maintainer')
    expect(found).toEqual([
      { id: 2001, login: 'maintainer-one', type: 'User', avatarUrl: expect.any(String), hasSponsorsListing: true, sponsorsCount: 3 },
      { id: 2002, login: 'maintainer-two', type: 'User', avatarUrl: expect.any(String), hasSponsorsListing: true, sponsorsCount: 250 },
    ])
    expect(new URL(requests[0]!.url).searchParams.get('q')).toBe('maintainer in:login')
    expect(requests.map(request => new URL(request.url).pathname)).toEqual(['/search/users', '/graphql'])
  })

  it('finds organisations with a token that cannot read organisations', async () => {
    expect(await searchPeople(client(), 'tiny')).toEqual([
      { id: 3001, login: 'tiny-org', type: 'Organization', avatarUrl: expect.any(String), hasSponsorsListing: true, sponsorsCount: 12 },
    ])
  })

  it('puts the exact match first, once', async () => {
    const found = await searchPeople(client(), 'maintainer-two')
    expect(found.map(person => person.login)).toEqual(['maintainer-two'])
  })

  it('finds an exact match the search index does not list yet', async () => {
    const exact = { __typename: 'User', databaseId: 7, login: 'new-person', avatarUrl: 'https://a/7', hasSponsorsListing: false, sponsors: { totalCount: 0 } }
    expect(await searchPeople(respondWith([], { data: { exact, nodes: [] } }), 'new-person')).toEqual([
      { id: 7, login: 'new-person', type: 'User', avatarUrl: 'https://a/7', hasSponsorsListing: false, sponsorsCount: 0 },
    ])
  })

  it('leaves out bots and malformed accounts, and keeps an account whose listing could not be read', async () => {
    const items = [
      { login: 'some-app', id: 1, node_id: 'B_1', avatar_url: 'https://a/1', type: 'Bot' },
      { login: '-bad-', id: 2, node_id: 'U_2', avatar_url: 'https://a/2', type: 'User' },
      { login: 'good', id: 3, node_id: 'U_3', avatar_url: 'https://a/3', type: 'User' },
    ]
    const profiles = { data: { exact: null, nodes: [null] }, errors: [{ type: 'NOT_FOUND', path: ['exact'], message: 'Could not resolve to a RepositoryOwner.' }] }
    expect(await searchPeople(respondWith(items, profiles), 'goo')).toEqual([
      { id: 3, login: 'good', type: 'User', avatarUrl: 'https://a/3', hasSponsorsListing: false, sponsorsCount: null },
    ])
  })

  it('fails when GitHub cannot search', async () => {
    const github = createGitHubClient('gho_alice', { fetch: async () => new Response('{}', { status: 503 }) })
    await expect(searchPeople(github, 'alice')).rejects.toMatchObject({ status: 502 })
  })
})
