import { defineHandler } from 'nuxt/server'
import { requireAccount } from '../../utils/account'
import { useDatabase } from '../../utils/database'
import { useGiftIdSecret } from '../../utils/gift-id'
import { enforceRateLimit } from '../../utils/rate-limit'
import { listDeclinedOrnaments } from '../../utils/recipients'
import { noStore } from '../../utils/request'

/** The signed-in user's ornaments that their recipients removed. */
export default defineHandler(async (event) => {
  noStore(event)
  const { account } = await requireAccount(event)
  const db = await useDatabase()
  await enforceRateLimit(db, 'read', account.id)
  return await listDeclinedOrnaments(db, useGiftIdSecret(), account.id)
})
