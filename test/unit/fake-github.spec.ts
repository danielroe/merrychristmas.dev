import { describe, expect, it } from 'vitest'
import { createFakeFetch } from '../fixtures/github/fake-github'
import { createWorld } from '../fixtures/github/world'

const TOKEN_URL = 'https://github.com/login/oauth/access_token'
const REFRESH = 'refresh_alice_00000000-0000-0000-0000-000000000000'

function trade(world: ReturnType<typeof createWorld>) {
  return createFakeFetch(world)(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: REFRESH, client_id: 'id', client_secret: 'secret' }).toString(),
  })
}

describe('the fake GitHub\'s OAuth state', () => {
  it('keeps each world\'s traded refresh tokens to itself', async () => {
    const first = createWorld()
    first.refreshTokens = true
    const second = createWorld()
    second.refreshTokens = true

    expect(await (await trade(first)).json()).toMatchObject({ token_type: 'bearer' })
    expect(await (await trade(second)).json()).toMatchObject({ token_type: 'bearer' })
  })

  it('refuses a refresh token a world has already traded', async () => {
    const world = createWorld()
    world.refreshTokens = true

    expect(await (await trade(world)).json()).toMatchObject({ token_type: 'bearer' })
    expect(await (await trade(world)).json()).toMatchObject({ error: 'bad_refresh_token' })
  })
})
