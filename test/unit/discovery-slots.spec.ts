import { describe, expect, it } from 'vitest'
import './database-timeout'
import type { DiscoverEvent } from '../../shared/utils/discovery/types'
import { discoverGate } from '../../server/database/schema'
import { discover } from '../../server/utils/discovery/pipeline'
import { claimScanSlot, holdsScanSlot, maxScans, releaseScanSlot, SCAN_SLOT_MS, scansAreFull } from '../../server/utils/discovery/slots'
import { createGitHubClient } from '../../server/utils/github'
import { createTestDatabase } from '../fixtures/database'
import { createFakeFetch } from '../fixtures/github/fake-github'
import { createWorld, NOW } from '../fixtures/github/world'

const T = NOW.getTime()

async function running(db: Awaited<ReturnType<typeof createTestDatabase>>) {
  const [row] = await db.select().from(discoverGate)
  return row!.scans
}

describe('scan slots', () => {
  it('reads the cap from DISCOVER_MAX_SCANS, with a default', () => {
    expect(maxScans('5')).toBe(5)
    expect(maxScans(undefined)).toBe(20)
    for (const value of ['', '0', '-3', '2.5', 'many']) {
      expect(maxScans(value), value).toBe(20)
    }
  })

  it('lets a newer scan from the same account take over its slot', async () => {
    const db = await createTestDatabase()
    expect(await claimScanSlot(db, 1001, 'first', { now: T, cap: 1 })).toBe(true)
    expect(await claimScanSlot(db, 1001, 'second', { now: T + 1000, cap: 1 })).toBe(true)
    expect(await holdsScanSlot(db, 1001, 'first', T + 1000)).toBe(false)
    expect(await holdsScanSlot(db, 1001, 'second', T + 1000)).toBe(true)
    await releaseScanSlot(db, 1001, 'first')
    expect(await holdsScanSlot(db, 1001, 'second', T + 1000)).toBe(true)
    await releaseScanSlot(db, 1001, 'second')
    expect(await running(db)).toEqual({})
  })

  it('leaves exactly one scan running after a burst of starts from one account', async () => {
    const db = await createTestDatabase()
    const ids = Array.from({ length: 25 }, (_, i) => `scan-${i}`)
    const claimed = await Promise.all(ids.map(id => claimScanSlot(db, 1001, id, { now: T, cap: 3 })))
    expect(claimed.every(Boolean)).toBe(true)
    const holders = (await Promise.all(ids.map(id => holdsScanSlot(db, 1001, id, T)))).filter(Boolean)
    expect(holders).toHaveLength(1)
    expect(Object.keys(await running(db))).toEqual(['1001'])
  })

  it('holds the site-wide cap under a burst from many accounts, and a takeover does not count twice', async () => {
    const db = await createTestDatabase()
    const accounts = Array.from({ length: 40 }, (_, i) => 5000 + i)
    const claimed = await Promise.all(accounts.map(id => claimScanSlot(db, id, `scan-${id}`, { now: T, cap: 5 })))
    expect(claimed.filter(Boolean)).toHaveLength(5)
    expect(Object.keys(await running(db))).toHaveLength(5)

    const holder = accounts[claimed.indexOf(true)]!
    const outsider = accounts[claimed.indexOf(false)]!
    expect(await scansAreFull(db, holder, { now: T, cap: 5 })).toBe(false)
    expect(await scansAreFull(db, outsider, { now: T, cap: 5 })).toBe(true)
    expect(await claimScanSlot(db, holder, 'again', { now: T + 10, cap: 5 })).toBe(true)
    expect(await claimScanSlot(db, outsider, 'again', { now: T + 10, cap: 5 })).toBe(false)
    expect(Object.keys(await running(db))).toHaveLength(5)
  })

  it('frees a slot nobody released once its deadline passes', async () => {
    const db = await createTestDatabase()
    expect(await claimScanSlot(db, 1001, 'crashed', { now: T, cap: 1 })).toBe(true)
    expect(await claimScanSlot(db, 1002, 'waiting', { now: T + SCAN_SLOT_MS - 1, cap: 1 })).toBe(false)
    expect(await holdsScanSlot(db, 1001, 'crashed', T + SCAN_SLOT_MS)).toBe(false)
    expect(await scansAreFull(db, 1002, { now: T + SCAN_SLOT_MS, cap: 1 })).toBe(false)
    expect(await claimScanSlot(db, 1002, 'waiting', { now: T + SCAN_SLOT_MS, cap: 1 })).toBe(true)
    expect(Object.keys(await running(db))).toEqual(['1002'])
  })

  it('stops a scan that was taken over within the check interval', async () => {
    const db = await createTestDatabase()
    const world = createWorld()
    world.repos = world.repos.map(repo => ({ ...repo, pendingResponses: 0 }))
    const fake = createFakeFetch(world)
    let time = T
    const inFlight: (() => void)[] = []
    const firstRequests: number[] = []
    const slow: typeof globalThis.fetch = async (input, init) => {
      firstRequests.push(time)
      await new Promise<void>(resolve => inFlight.push(resolve))
      return await fake(input, init)
    }
    const tick = async () => {
      time += 40
      for (const answer of inFlight.splice(0)) answer()
      await new Promise(resolve => setImmediate(resolve))
    }
    const packages = Array.from({ length: 60 }, (_, i) => ({ ecosystem: 'npm' as const, name: `pkg-${i}`, direct: false }))
    world.packages = Object.fromEntries(packages.map((p, i) => [p.name, `owner-${i}/repo-${i}`]))
    world.repos.push(...packages.map((_, i) => ({ owner: `owner-${i}`, name: `repo-${i}`, contributors: [{ login: 'helper', weeklyCommits: [1, 1] }] })))

    expect(await claimScanSlot(db, 1001, 'first')).toBe(true)
    const leaseCheckMs = 200
    const events: DiscoverEvent[] = []
    let finished = false
    const done = (async () => {
      for await (const event of discover(packages, {
        db,
        github: createGitHubClient('gho_alice', { fetch: slow }),
        fetch: slow,
        now: () => NOW,
        sleep: async () => {},
        clock: () => time,
        isCurrent: () => holdsScanSlot(db, 1001, 'first'),
        leaseCheckMs,
      })) {
        events.push(event)
      }
    })().finally(() => {
      finished = true
    })
    while (time < T + 500) await tick()
    expect(firstRequests.length).toBeGreaterThan(0)
    expect(await claimScanSlot(db, 1001, 'second')).toBe(true)
    const takenOver = time
    while (!finished) await tick()
    await done

    expect(events).toContainEqual({ type: 'stopped', reason: 'replaced', resetAt: null })
    expect(events.some(e => e.type === 'stopped' && e.reason === 'time-limit')).toBe(false)
    expect(events.at(-1)).toEqual({ type: 'done' })
    expect(firstRequests.filter(at => at > takenOver + leaseCheckMs)).toEqual([])
    expect(await holdsScanSlot(db, 1001, 'second')).toBe(true)
  })
})
