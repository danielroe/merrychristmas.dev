import { randomUUID } from 'node:crypto'
import { createError, defineHandler } from 'nuxt/server'
import { requireAccount } from '../utils/account'
import { useDatabase } from '../utils/database'
import { readOptedOutAccounts } from '../utils/recipients'
import { discover } from '../utils/discovery/pipeline'
import { BUSY_RETRY_AFTER, claimScanSlot, holdsScanSlot, releaseScanSlot, scansAreFull } from '../utils/discovery/slots'
import { enforceRateLimit } from '../utils/rate-limit'
import { readJsonBody } from '../utils/request'
import { parseDiscoverBody } from '../utils/validation'

/** Leaves time to finish streaming within the function's maximum duration. */
const SCAN_BUDGET_MS = 240_000

function busy() {
  return createError({
    status: 503,
    message: 'Too many scans are running right now. Try again in a minute.',
    headers: { 'retry-after': String(BUSY_RETRY_AFTER) },
  })
}

export default defineHandler(async (event) => {
  const { account, github } = await requireAccount(event)
  const packages = parseDiscoverBody(await readJsonBody(event, 256 * 1024))
  const db = await useDatabase()
  if (await scansAreFull(db, account.id)) {
    throw busy()
  }
  await enforceRateLimit(db, 'discover', account.id)
  const scanId = randomUUID()
  if (!await claimScanSlot(db, account.id, scanId)) {
    throw busy()
  }

  const controller = new AbortController()
  const abort = () => controller.abort()
  event.req.signal.addEventListener('abort', abort, { once: true })
  const events = discover(packages, {
    db,
    github,
    deadline: Date.now() + SCAN_BUDGET_MS,
    signal: controller.signal,
    hideSponsored: true,
    optedOut: () => readOptedOutAccounts(db),
    viewer: { id: account.id, login: account.login },
    isCurrent: () => holdsScanSlot(db, account.id, scanId),
  })
  const encoder = new TextEncoder()
  let cancelled = false
  const stream = new ReadableStream<Uint8Array>({
    async start(stream) {
      try {
        for await (const item of events) {
          if (!controller.signal.aborted) {
            stream.enqueue(encoder.encode(`${JSON.stringify(item)}\n`))
          }
        }
      }
      finally {
        event.req.signal.removeEventListener('abort', abort)
        await releaseScanSlot(db, account.id, scanId).catch(() => {})
        if (!cancelled) {
          stream.close()
        }
      }
    },
    cancel() {
      cancelled = true
      controller.abort()
    },
  })
  return new Response(stream, {
    headers: {
      'content-type': 'application/x-ndjson; charset=utf-8',
      'cache-control': 'private, no-store',
      'x-accel-buffering': 'no',
    },
  })
})
