import { describe, expect, it, vi } from 'vitest'
import { createGitHubClient, GitHubError } from '../../server/utils/github'
import { createFakeFetch } from '../fixtures/github/fake-github'
import type { FakeRequest } from '../fixtures/github/fake-github'
import { createWorld } from '../fixtures/github/world'

function refusedWorld(): ReturnType<typeof createWorld> {
  const world = createWorld()
  world.refreshTokens = true
  world.expiredTokens = ['gho_alice']
  return world
}

describe('createGitHubClient renewing a refused token', () => {
  it('asks for a new token and retries the call with it', async () => {
    const requests: FakeRequest[] = []
    const renew = vi.fn(async () => 'gho_alice_refresh')
    const github = createGitHubClient('gho_alice', {
      fetch: createFakeFetch(refusedWorld(), { onRequest: request => requests.push(request) }),
      renew,
    })
    const response = await github.rest(['user'])
    expect(response.status).toBe(200)
    expect(requests.map(request => request.authorization)).toEqual(['Bearer gho_alice', 'Bearer gho_alice_refresh'])
    expect(renew).toHaveBeenCalledWith('gho_alice')
    expect(renew).toHaveBeenCalledTimes(1)
  })

  it('reports the refusal when no new token can be had', async () => {
    const renew = vi.fn(async () => null)
    const github = createGitHubClient('gho_alice', { fetch: createFakeFetch(refusedWorld()), renew })
    await expect(github.rest(['user'])).rejects.toThrow(GitHubError)
    expect(renew).toHaveBeenCalledTimes(1)
  })

  it('does not retry with the token GitHub just refused', async () => {
    const requests: FakeRequest[] = []
    const renew = vi.fn(async () => 'gho_alice')
    const github = createGitHubClient('gho_alice', {
      fetch: createFakeFetch(refusedWorld(), { onRequest: request => requests.push(request) }),
      renew,
    })
    await expect(github.rest(['user'])).rejects.toThrow(GitHubError)
    expect(requests).toHaveLength(1)
  })

  it('asks for one new token however many calls GitHub refuses at once', async () => {
    const renew = vi.fn(async () => 'gho_alice_refresh')
    const github = createGitHubClient('gho_alice', { fetch: createFakeFetch(refusedWorld()), renew })
    await Promise.all([github.rest(['user']), github.graphql('query { viewer { login } }')])
    expect(renew).toHaveBeenCalledTimes(1)
  })

  it('asks for no new token when GitHub accepts the one given', async () => {
    const renew = vi.fn(async () => 'gho_alice_refresh')
    const github = createGitHubClient('gho_alice', { fetch: createFakeFetch(createWorld()), renew })
    expect((await github.rest(['user'])).status).toBe(200)
    expect(renew).not.toHaveBeenCalled()
  })
})
