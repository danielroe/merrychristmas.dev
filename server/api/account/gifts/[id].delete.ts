import { createError, defineHandler, getRouterParam, setResponseStatus } from 'nuxt/server'
import { requireAccount } from '../../../utils/account'
import { useDatabase } from '../../../utils/database'
import { removeGift } from '../../../utils/gifts'
import { enforceRateLimit } from '../../../utils/rate-limit'
import { noStore } from '../../../utils/request'
import { parseGiftIdParam } from '../../../utils/validation'

export default defineHandler(async (event) => {
  noStore(event)
  const { account } = await requireAccount(event)
  const id = parseGiftIdParam(getRouterParam(event, 'id'))
  const db = await useDatabase()
  await enforceRateLimit(db, 'mutation', account.id)
  if (!await removeGift(db, account.id, id)) {
    throw createError({ status: 404, message: 'Gift not found.' })
  }
  setResponseStatus(event, 204)
  return null
})
