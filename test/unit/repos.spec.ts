import { describe, expect, it } from 'vitest'
import { createFakeFetch } from '../fixtures/github/fake-github'
import type { FakeRequest } from '../fixtures/github/fake-github'
import { createWorld } from '../fixtures/github/world'
import { createGitHubClient } from '../../server/utils/github'
import { listAccountRepos, readRepoManifests, searchPublicRepos } from '../../server/utils/repos'
import { MAX_REPO_PAGES } from '../../shared/utils/account/validation'

function client(requests: FakeRequest[] = []) {
  return createGitHubClient('gho_alice', {
    fetch: createFakeFetch(createWorld(), { onRequest: request => requests.push(request) }),
  })
}

describe('readRepoManifests', () => {
  it('reads one lockfile and manifest of each ecosystem at the root', async () => {
    const world = createWorld()
    const names = ['package-lock.json', 'yarn.lock', 'package.json', 'Cargo.lock', 'requirements.txt', 'uv.lock', 'pyproject.toml', 'go.mod', 'README.md', 'docs/requirements.txt']
    world.repos.push({ owner: 'alice', name: 'mixed', files: Object.fromEntries(names.map(name => [name, `contents of ${name}`])) })
    const github = createGitHubClient('gho_alice', { fetch: createFakeFetch(world) })
    const manifests = await readRepoManifests(github, 'alice', 'mixed')
    expect(manifests).toEqual(['yarn.lock', 'package.json', 'Cargo.lock', 'uv.lock', 'pyproject.toml', 'go.mod'].map(name => ({ name, content: `contents of ${name}` })))
  })
})

describe('listAccountRepos', () => {
  const repo = (name: string) => ({ name, owner: { login: 'alice' }, private: false, pushed_at: null })
  const NEXT_PAGE = '<https://api.github.com/user/repos?page=2>; rel="next"'

  it('reads one page at a time, and says whether another follows', async () => {
    const requests: FakeRequest[] = []
    const world = createWorld()
    world.repos = [
      ...Array.from({ length: 100 }, (_, i) => ({ owner: 'alice', name: `repo-${i}` })),
      { owner: 'alice', name: 'last' },
    ]
    const github = createGitHubClient('gho_alice', {
      fetch: createFakeFetch(world, { onRequest: request => requests.push(request) }),
    })

    const first = await listAccountRepos(github, 1)
    expect(first.repos).toHaveLength(100)
    expect(first.repos[0]).toEqual({ owner: 'alice', name: 'repo-0', pushedAt: null })
    expect(first.hasMore).toBe(true)
    const query = new URL(requests[0]!.url).searchParams
    expect(query.get('per_page')).toBe('100')
    expect(query.get('page')).toBe('1')
    expect(query.get('affiliation')).toBe('owner,collaborator,organization_member')

    expect(await listAccountRepos(github, 2)).toEqual({ repos: [{ owner: 'alice', name: 'last', pushedAt: null }], hasMore: false })
  })

  it('reports no more pages once it has read as many as it loads', async () => {
    const github = createGitHubClient('gho_alice', {
      fetch: async () => new Response(JSON.stringify([repo('one')]), { status: 200, headers: { link: NEXT_PAGE } }),
    })
    expect((await listAccountRepos(github, MAX_REPO_PAGES)).hasMore).toBe(false)
  })

  it('reports a listing GitHub refuses as a bad gateway', async () => {
    const github = createGitHubClient('gho_alice', {
      fetch: async () => new Response(JSON.stringify({ message: 'Server Error' }), { status: 500 }),
    })
    await expect(listAccountRepos(github, 1)).rejects.toMatchObject({ status: 502, message: 'GitHub could not list your repositories.' })
  })
})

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
