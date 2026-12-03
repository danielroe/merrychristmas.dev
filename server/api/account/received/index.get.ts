import { defineHandler } from 'nuxt/server'
import { requireAccount } from '../../../utils/account'
import { useGiftView } from '../../../utils/custom-messages'
import { useDatabase } from '../../../utils/database'
import { listReceivedGifts } from '../../../utils/gifts'
import { enforceRateLimit } from '../../../utils/rate-limit'
import { noStore } from '../../../utils/request'

export default defineHandler(async (event) => {
  noStore(event)
  const { account } = await requireAccount(event)
  const db = await useDatabase()
  await enforceRateLimit(db, 'read', account.id)
  return await listReceivedGifts(db, account.id, new Date(), useGiftView())
})
