import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { describe, expect, it } from 'vitest'
import './database-timeout'
import { migrations } from '../../server/database/migrations'
import * as schema from '../../server/database/schema'
import type { Database } from '../../server/utils/database'
import { createGitHubClient } from '../../server/utils/github'
import { applyMigrations, pgliteExecutor } from '../../server/utils/migrate'
import { getGift, listAccountGifts } from '../../server/utils/gifts'
import { listAccountSponsorships, placePresents } from '../../server/utils/presents'
import { readTotals } from '../../server/utils/totals'
import { createFakeFetch } from '../fixtures/github/fake-github'
import { createWorld, NOW } from '../fixtures/github/world'

const SECRET = 'round-trips-test-secret-that-is-long-enough'
const DAVE = { id: 1004 }

/** A database that counts the statements sent to it, each a round trip on Postgres over HTTP. */
async function countingDatabase() {
  const client = new PGlite()
  await applyMigrations(pgliteExecutor(client), migrations)
  const counter = { statements: 0, logged: [] as { query: string, params: unknown[] }[] }
  const logQuery = (query: string, params: unknown[]) => {
    counter.statements++
    counter.logged.push({ query, params })
  }
  const db = drizzle({ client, schema, casing: 'snake_case', logger: { logQuery } }) as unknown as Database
  return { db, counter }
}

describe('placing many presents at once', () => {
  it('sends about as many statements for a hundred presents as for ten', async () => {
    const counts: number[] = []
    for (const n of [10, 100]) {
      const { db, counter } = await countingDatabase()
      const github = createGitHubClient('gho_dave', { fetch: createFakeFetch(createWorld()) })
      const listed = await listAccountSponsorships(db, github, SECRET, DAVE)
      counter.statements = 0
      const result = await placePresents(db, github, SECRET, DAVE, listed.slice(0, n).map(s => ({ id: s.id, anonymous: false })))
      expect(result.placed).toHaveLength(n)
      expect((await readTotals(db)).all.monthly.count).toBe(n)
      counts.push(counter.statements)
    }
    expect(counts[1]! - counts[0]!).toBeLessThanOrEqual(1)
    expect(counts[1]).toBeLessThan(12)
  })

  it('writes the gifts in the order of their source hashes, whatever order they were asked for in', async () => {
    const { db, counter } = await countingDatabase()
    const github = createGitHubClient('gho_dave', { fetch: createFakeFetch(createWorld()) })
    const listed = await listAccountSponsorships(db, github, SECRET, DAVE)
    await placePresents(db, github, SECRET, DAVE, listed.slice(0, 30).reverse().map(s => ({ id: s.id, anonymous: false })))
    const insert = counter.logged.find(entry => /^insert into "gifts"/.test(entry.query))!
    const columns = /\(([^)]*)\) values/.exec(insert.query)![1]!.split(', ')
    const firstRow = /values \(([^)]*)\)/.exec(insert.query)![1]!.split(', ')
    const perRow = firstRow.filter(value => value.startsWith('$')).length
    const column = firstRow.slice(0, columns.indexOf('"source_hash"')).filter(value => value.startsWith('$')).length
    const hashes = Array.from({ length: insert.params.length / perRow }, (_, row) => String(insert.params[row * perRow + column]))
    expect(hashes).toHaveLength(30)
    expect(hashes).toEqual([...hashes].sort())
  })
})

describe('reading one gift', () => {
  it('reads the gift and its recipient\'s fresh handles in one statement', async () => {
    const { db, counter } = await countingDatabase()
    const alice = { id: 1001, login: 'alice', type: 'User' as const, avatarUrl: 'https://avatars.githubusercontent.com/u/1001?v=4' }
    const github = createGitHubClient('gho_alice', { fetch: createFakeFetch(createWorld()) })
    const listed = await listAccountSponsorships(db, github, SECRET, alice)
    const toOne = listed.find(s => s.to.login === 'maintainer-one')!
    await placePresents(db, github, SECRET, alice, [{ id: toOne.id, anonymous: false }], { now: () => NOW, random: () => 0.5 })
    const [placed] = await listAccountGifts(db, alice.id, NOW)

    counter.statements = 0
    expect(await getGift(db, placed!.id, NOW)).toMatchObject({ id: placed!.id, to: { login: 'maintainer-one', bluesky: 'maintainer-one.bsky.social', x: 'maintainer_one', hasSponsorsListing: true } })
    expect(counter.statements).toBe(1)

    counter.statements = 0
    const later = await getGift(db, placed!.id, new Date(NOW.getTime() + 31 * 24 * 60 * 60 * 1000))
    expect(later!.to).toEqual({ login: 'maintainer-one', avatarUrl: expect.any(String), type: 'User' })
    expect(counter.statements).toBe(1)

    counter.statements = 0
    expect(await getGift(db, '00000000000000000000', NOW)).toBeNull()
    expect(counter.statements).toBe(1)
  })
})
