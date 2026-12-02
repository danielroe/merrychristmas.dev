import { defineHandler } from 'nuxt/server'
import { requireAccount } from '../../utils/account'
import { useDatabase } from '../../utils/database'
import { enforceRateLimit } from '../../utils/rate-limit'
import { setGiftOptOut } from '../../utils/recipients'
import { noStore, readJsonBody } from '../../utils/request'
import { parseOptOutBody } from '../../utils/validation'

/** Turns "No gifts for me" on, removing every gift for the account, or off. */
export default defineHandler(async (event) => {
  noStore(event)
  const { account } = await requireAccount(event)
  const optedOut = parseOptOutBody(await readJsonBody(event, 1024))
  const db = await useDatabase()
  await enforceRateLimit(db, 'mutation', account.id)
  await setGiftOptOut(db, account.id, optedOut)
  return { optedOut }
})
