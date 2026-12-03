import { describe, expect, it } from 'vitest'
import './database-timeout'
import type { DiscoverEvent, DiscoveryRanking } from '../../shared/utils/discovery/types'
import { createPgliteDatabase } from '../../server/utils/database'
import type { Database } from '../../server/utils/database'
import { discover } from '../../server/utils/discovery/pipeline'
import { createGitHubClient } from '../../server/utils/github'
import { readOptedOutAccounts, setGiftOptOut } from '../../server/utils/recipients'
import { createFakeFetch } from '../fixtures/github/fake-github'
import { createWorld, NOW } from '../fixtures/github/world'
import type { ParsedPackage } from '../../shared/utils/discovery/lockfile/types'

const PACKAGES: ParsedPackage[] = [{ ecosystem: 'npm', name: 'one-core', direct: true }, { ecosystem: 'npm', name: 'two-utils', direct: true }, { ecosystem: 'npm', name: 'four-lib', direct: false }]
const MAINTAINER_ONE = 2001

async function scan(db: Database, optedOut: () => Promise<ReadonlySet<number>>) {
  const fetch = createFakeFetch(createWorld())
  const events: DiscoverEvent[] = []
  for await (const event of discover(PACKAGES, { db, github: createGitHubClient('gho_dave', { fetch }), fetch, now: () => NOW, sleep: async () => {}, hideSponsored: true, optedOut })) {
    events.push(event)
  }
  return events
}

/** Every time the events mention account `id`, whether it was marked as taking no gifts. */
function marks(events: DiscoverEvent[], id: number) {
  return events.flatMap((event) => {
    if (event.type === 'repo') return event.repo.contributors.filter(c => c.id === id).map(c => c.acceptsGifts)
    if (event.type === 'accounts') return event.accounts.filter(a => a.id === id).map(a => a.acceptsGifts)
    if (event.type === 'ranked') return event.ranking.people.filter(p => p.id === id).map(p => p.acceptsGifts)
    return []
  })
}

function ranking(events: DiscoverEvent[]): DiscoveryRanking {
  return (events.find(e => e.type === 'ranked') as { ranking: DiscoveryRanking }).ranking
}

describe('accounts that take no gifts in a scan', () => {
  it('marks an opted-out account from the first event that names it to the final ranking, and no one else', async () => {
    const db = await createPgliteDatabase()
    await setGiftOptOut(db, MAINTAINER_ONE, true)
    let reads = 0
    const events = await scan(db, () => {
      reads++
      return readOptedOutAccounts(db)
    })
    expect(reads).toBe(1)
    const seen = marks(events, MAINTAINER_ONE)
    expect(seen.length).toBeGreaterThan(2)
    expect(new Set(seen)).toEqual(new Set([false]))
    const others = ranking(events).people.filter(p => p.id !== MAINTAINER_ONE)
    expect(others.length).toBeGreaterThan(0)
    expect(others.filter(p => p.acceptsGifts === false)).toEqual([])
  })

  it('marks no one when nobody has opted out, and leaves the field off the events', async () => {
    const db = await createPgliteDatabase()
    const events = await scan(db, () => readOptedOutAccounts(db))
    expect(JSON.stringify(events)).not.toContain('acceptsGifts')
  })

  it('marks everyone, so no ornament is offered, when the opt-outs cannot be read', async () => {
    const db = await createPgliteDatabase()
    const events = await scan(db, () => Promise.reject(new Error('database down')))
    const people = ranking(events).people
    expect(people.length).toBeGreaterThan(0)
    expect(people.filter(p => p.acceptsGifts !== false)).toEqual([])
    for (const event of events) {
      if (event.type === 'repo') expect(event.repo.contributors.filter(c => c.acceptsGifts !== false)).toEqual([])
    }
  })

  it('reads the opt-outs afresh for every scan', async () => {
    const db = await createPgliteDatabase()
    expect(marks(await scan(db, () => readOptedOutAccounts(db)), MAINTAINER_ONE)).not.toContain(false)
    await setGiftOptOut(db, MAINTAINER_ONE, true)
    expect(new Set(marks(await scan(db, () => readOptedOutAccounts(db)), MAINTAINER_ONE))).toEqual(new Set([false]))
    await setGiftOptOut(db, MAINTAINER_ONE, false)
    expect(marks(await scan(db, () => readOptedOutAccounts(db)), MAINTAINER_ONE)).not.toContain(false)
  })
})
