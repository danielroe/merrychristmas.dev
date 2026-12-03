import { createError, defineHandler, getRouterParam } from 'nuxt/server'
import { requireAdmin, setMessageHidden } from '../../../utils/custom-messages'
import { useDatabase } from '../../../utils/database'
import { enforceRateLimit } from '../../../utils/rate-limit'
import { noStore, readJsonBody } from '../../../utils/request'
import { parseGiftIdParam, parseHiddenBody } from '../../../utils/validation'

export default defineHandler(async (event) => {
  noStore(event)
  const admin = await requireAdmin(event)
  const id = parseGiftIdParam(getRouterParam(event, 'id'))
  const hidden = parseHiddenBody(await readJsonBody(event, 1024))
  const db = await useDatabase()
  await enforceRateLimit(db, 'mutation', admin)
  if (!await setMessageHidden(db, id, hidden)) {
    throw createError({ status: 404, message: 'Message not found.' })
  }
  return { hidden }
})
