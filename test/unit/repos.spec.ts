import { describe, expect, it } from 'vitest'
import { createFakeFetch } from '../fixtures/github/fake-github'
import type { FakeRequest } from '../fixtures/github/fake-github'
import { createWorld } from '../fixtures/github/world'
import { createGitHubClient } from '../../server/utils/github'
import { searchPublicRepos } from '../../server/utils/repos'

function client(requests: FakeRequest[] = []) {
  return createGitHubClient('gho_alice', {
    fetch: createFakeFetch(createWorld(), { onRequest: request => requests.push(request) }),
  })
}

describe('searchPublicRepos', () => {
  it('finds public repositories by part of their name', async () => {
    const requests: FakeRequest[] = []
    const found = await searchPublicRepos(client(requests), 'core')
    expect(found).toEqual([{ owner: 'one', name: 'core', pushedAt: null }])
    expect(new URL(requests[0]!.url).searchParams.get('q')).toBe('core in:name is:public')
  })

  it('finds a repository by its full name', async () => {
    const requests: FakeRequest[] = []
    const found = await searchPublicRepos(client(requests), 'two-org/utils')
    expect(found).toEqual([{ owner: 'two', name: 'utils', pushedAt: null }])
    expect(new URL(requests[0]!.url).searchParams.get('q')).toBe('repo:two-org/utils is:public')
  })

  it('leaves private and malformed repositories out, once each', async () => {
    const github = createGitHubClient('gho_alice', {
      fetch: async () => new Response(JSON.stringify({
        items: [
          { name: 'repo', owner: { login: 'secret' }, private: true, pushed_at: null },
          { name: 'bad name', owner: { login: 'one' }, private: false, pushed_at: null },
          { name: 'core', owner: { login: 'one' }, private: false, pushed_at: null },
          { name: 'Core', owner: { login: 'One' }, private: false, pushed_at: null },
        ],
      }), { status: 200 }),
    })
    expect(await searchPublicRepos(github, 'core')).toEqual([{ owner: 'one', name: 'core', pushedAt: null }])
  })

  it('treats a query GitHub rejects as no results', async () => {
    const github = createGitHubClient('gho_alice', {
      fetch: async () => new Response(JSON.stringify({ message: 'Validation Failed' }), { status: 422 }),
    })
    expect(await searchPublicRepos(github, 'missing/repo')).toEqual([])
  })
})
