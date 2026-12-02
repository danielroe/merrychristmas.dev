import { createError, defineHandler, getRouterParam, setResponseStatus } from 'nuxt/server'
import { requireAccount } from '../../../utils/account'
import { useDatabase } from '../../../utils/database'
import { useGiftIdSecret } from '../../../utils/gift-id'
import { enforceRateLimit } from '../../../utils/rate-limit'
import { removeReceivedGift } from '../../../utils/recipients'
import { noStore } from '../../../utils/request'
import { parseGiftIdParam } from '../../../utils/validation'

/** Removes a gift addressed to the signed-in account. The same sender cannot place it again. */
export default defineHandler(async (event) => {
  noStore(event)
  const { account } = await requireAccount(event)
  const id = parseGiftIdParam(getRouterParam(event, 'id'))
  const db = await useDatabase()
  await enforceRateLimit(db, 'mutation', account.id)
  if (!await removeReceivedGift(db, useGiftIdSecret(), account.id, id)) {
    throw createError({ status: 404, message: 'Gift not found.' })
  }
  setResponseStatus(event, 204)
  return null
})
