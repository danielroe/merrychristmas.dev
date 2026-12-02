import { createError, defineHandler } from 'nuxt/server'
import { useDatabase } from '../../utils/database'
import { noStore } from '../../utils/request'
import { canReadTotals, readTotals } from '../../utils/totals'

/** The sponsorship totals, for the accounts on the server's allowlist. Anyone else gets a 404. */
export default defineHandler(async (event) => {
  noStore(event)
  const session = await getUserSession(event)
  if (typeof session.user?.id !== 'number' || !canReadTotals(session.user.id)) {
    throw createError({ status: 404, message: 'Page not found.' })
  }
  return await readTotals(await useDatabase())
})
