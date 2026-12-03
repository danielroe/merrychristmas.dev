import { describe, expect, it } from 'vitest'
import './database-timeout'
import { automatedAccountIds } from '../../server/utils/automated'
import { createPgliteDatabase } from '../../server/utils/database'
import { createGitHubClient } from '../../server/utils/github'
import { createFakeFetch } from '../fixtures/github/fake-github'
import type { FakeRequest } from '../fixtures/github/fake-github'
import { createWorld, NOW } from '../fixtures/github/world'

function client(login = 'alice', fetch = createFakeFetch(createWorld())) {
  return createGitHubClient(`gho_${login}`, { fetch })
}

const ACCOUNT = { id: 4003, login: 'busy-script' }

describe('automatedAccountIds', () => {
  it('leaves out an ai agent, a bot login and an account read as automation, and keeps people and organisations', async () => {
    const db = await createPgliteDatabase()
    const accounts = [
      { id: 81847, login: 'claude' },
      { id: 4002, login: 'renovate-bot' },
      ACCOUNT,
      { id: 2001, login: 'maintainer-one' },
      { id: 3001, login: 'tiny-org' },
    ]
    expect([...(await automatedAccountIds(db, client(), accounts, { now: NOW }))].sort()).toEqual([4002, 4003, 81847])
  })

  it('reads each account once, and shares what it finds with every caller', async () => {
    const db = await createPgliteDatabase()
    await automatedAccountIds(db, client('alice'), [ACCOUNT], { now: NOW })
    const requests: FakeRequest[] = []
    const again = await automatedAccountIds(db, client('bob', createFakeFetch(createWorld(), { onRequest: request => requests.push(request) })), [ACCOUNT], { now: NOW })
    expect(requests).toEqual([])
    expect([...again]).toEqual([ACCOUNT.id])
  })

  it('keeps an account whose activity cannot be read', async () => {
    const db = await createPgliteDatabase()
    const world = createWorld()
    world.accounts.find(account => account.login === 'busy-script')!.activity = 'error'
    expect([...(await automatedAccountIds(db, client('alice', createFakeFetch(world)), [ACCOUNT], { now: NOW }))]).toEqual([])
  })

  it('reads the activity of at most four accounts that are not cached yet', async () => {
    const db = await createPgliteDatabase()
    const requests: FakeRequest[] = []
    const accounts = createWorld().accounts
      .filter(account => account.login.startsWith('maint-'))
      .slice(0, 8)
      .map(account => ({ id: account.id, login: account.login }))
    const found = await automatedAccountIds(db, client('alice', createFakeFetch(createWorld(), { onRequest: request => requests.push(request) })), accounts, { now: NOW })
    const read = new Set(requests.map(request => new URL(request.url).pathname.split('/')[2]))
    expect(read.size).toBe(4)
    expect([...read]).toEqual(accounts.slice(0, 4).map(account => account.login))
    expect(requests).toHaveLength(8)
    expect([...found]).toEqual([])
  })

  it('reads no activity once GitHub has little of the budget left', async () => {
    const db = await createPgliteDatabase()
    const requests: FakeRequest[] = []
    const world = createWorld()
    world.rateLimitRemaining = { alice: 20 }
    const github = client('alice', createFakeFetch(world, { onRequest: request => requests.push(request) }))
    await github.rest(['users', 'alice'])
    requests.length = 0
    expect([...(await automatedAccountIds(db, github, [ACCOUNT, { id: 2001, login: 'maintainer-one' }], { now: NOW }))]).toEqual([])
    expect(requests).toEqual([])
  })
})
