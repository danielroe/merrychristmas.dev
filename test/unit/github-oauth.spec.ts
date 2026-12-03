import { describe, expect, it, vi } from 'vitest'
import { readGitHubTokens, refreshGitHubTokens } from '../../server/utils/github-oauth'

const app = { clientId: 'client-id', clientSecret: 'client-secret' }

function answer(body: unknown, status = 200) {
  return vi.fn<typeof globalThis.fetch>(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))
}

describe('readGitHubTokens', () => {
  it('keeps the moments GitHub says the tokens stop working', () => {
    expect(readGitHubTokens({
      access_token: 'gho_one',
      expires_in: 28_800,
      refresh_token: 'refresh_one',
      refresh_token_expires_in: 15_552_000,
    }, 1000)).toEqual({
      accessToken: 'gho_one',
      expiresAt: 1000 + 28_800_000,
      refreshToken: 'refresh_one',
      refreshExpiresAt: 1000 + 15_552_000_000,
    })
  })

  it('gives a token that does not expire no moment', () => {
    expect(readGitHubTokens({ access_token: 'gho_one' }, 1000)).toEqual({
      accessToken: 'gho_one',
      expiresAt: undefined,
      refreshToken: undefined,
      refreshExpiresAt: undefined,
    })
  })

  it('reads no tokens from an answer that failed', () => {
    expect(readGitHubTokens({ error: 'bad_refresh_token' })).toBeNull()
  })
})

describe('refreshGitHubTokens', () => {
  it('trades the refresh token with the app credentials', async () => {
    const fetch = answer({ access_token: 'gho_two', expires_in: 28_800, refresh_token: 'refresh_two' })
    const now = () => 1000
    const result = await refreshGitHubTokens(app, 'refresh_one', { fetch, now })
    expect(result).toEqual({
      type: 'tokens',
      tokens: { accessToken: 'gho_two', expiresAt: 1000 + 28_800_000, refreshToken: 'refresh_two', refreshExpiresAt: undefined },
    })
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe('https://github.com/login/oauth/access_token')
    expect(init!.method).toBe('POST')
    expect(new Headers(init!.headers).get('accept')).toBe('application/json')
    expect(Object.fromEntries(new URLSearchParams(String(init!.body)))).toEqual({
      grant_type: 'refresh_token',
      refresh_token: 'refresh_one',
      client_id: 'client-id',
      client_secret: 'client-secret',
    })
  })

  it('reports a refresh token GitHub no longer accepts as a refusal', async () => {
    const fetch = answer({ error: 'bad_refresh_token', error_description: 'The refresh token passed is incorrect or expired.' })
    expect(await refreshGitHubTokens(app, 'refresh_one', { fetch })).toEqual({ type: 'refused' })
  })

  it.each([400, 401])('reports a refusal GitHub answers %i with, as it names it in the body', async (status) => {
    const fetch = answer({ error: 'bad_refresh_token' }, status)
    expect(await refreshGitHubTokens(app, 'refresh_one', { fetch })).toEqual({ type: 'refused' })
  })

  it.each([403, 429, 500, 502])('keeps the sign-in when GitHub answers %i', async (status) => {
    const fetch = answer({ message: 'API rate limit exceeded' }, status)
    expect(await refreshGitHubTokens(app, 'refresh_one', { fetch })).toEqual({ type: 'unavailable' })
  })

  it('keeps the sign-in, and says so, when the app credentials are wrong', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const fetch = answer({ error: 'incorrect_client_credentials', error_description: 'The client_id and/or client_secret passed are incorrect.' }, 401)
    expect(await refreshGitHubTokens(app, 'refresh_one', { fetch })).toEqual({ type: 'unavailable' })
    expect(warn).toHaveBeenCalledWith('[github] A token refresh was answered with incorrect_client_credentials.')
    warn.mockRestore()
  })

  it('keeps the grant, and says so, when GitHub grants more than the site asks for', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const fetch = answer({ access_token: 'gho_two', expires_in: 28_800, refresh_token: 'refresh_two', scope: 'read:user,public_repo' })
    expect(await refreshGitHubTokens(app, 'refresh_one', { fetch })).toMatchObject({ type: 'tokens' })
    expect(warn).toHaveBeenCalledWith('[github] A token refresh was granted a scope the site does not ask for.')
    warn.mockRestore()
  })

  it('says nothing when the grant keeps to the scope the site asks for', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const fetch = answer({ access_token: 'gho_two', expires_in: 28_800, refresh_token: 'refresh_two', scope: 'read:user' })
    expect(await refreshGitHubTokens(app, 'refresh_one', { fetch })).toMatchObject({ type: 'tokens' })
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('reports a token endpoint that never answers as unavailable', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>((_input, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
    }))
    expect(await refreshGitHubTokens(app, 'refresh_one', { fetch, timeoutMs: 5 })).toEqual({ type: 'unavailable' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('reports a request that never arrives as unavailable', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      throw new TypeError('fetch failed')
    })
    expect(await refreshGitHubTokens(app, 'refresh_one', { fetch })).toEqual({ type: 'unavailable' })
  })

  it('asks GitHub nothing when the app has no credentials', async () => {
    const fetch = answer({ access_token: 'gho_two' })
    expect(await refreshGitHubTokens({ clientId: '', clientSecret: '' }, 'refresh_one', { fetch })).toEqual({ type: 'unavailable' })
    expect(fetch).not.toHaveBeenCalled()
  })
})
