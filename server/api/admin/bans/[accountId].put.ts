import { defineHandler, getRouterParam } from 'nuxt/server'
import { requireAdmin, setBanned } from '../../../utils/custom-messages'
import { useDatabase } from '../../../utils/database'
import { enforceRateLimit } from '../../../utils/rate-limit'
import { noStore, readJsonBody } from '../../../utils/request'
import { parseAccountIdParam, parseBannedBody } from '../../../utils/validation'

export default defineHandler(async (event) => {
  noStore(event)
  const admin = await requireAdmin(event)
  const accountId = parseAccountIdParam(getRouterParam(event, 'accountId'))
  const banned = parseBannedBody(await readJsonBody(event, 1024))
  const db = await useDatabase()
  await enforceRateLimit(db, 'mutation', admin)
  await setBanned(db, accountId, banned)
  return { banned }
})
