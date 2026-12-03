import { defineHandler } from 'nuxt/server'
import type { ModeratedMessages } from '../../../../shared/utils/account/types'
import { customMessagesEnabled, listMessageRefusals, listModeratedMessages, requireAdmin } from '../../../utils/custom-messages'
import { useDatabase } from '../../../utils/database'
import { enforceRateLimit } from '../../../utils/rate-limit'
import { noStore } from '../../../utils/request'

/** Every ornament message a sender wrote, for the accounts on the admin allowlist. Anyone else gets a 404. */
export default defineHandler(async (event): Promise<ModeratedMessages> => {
  noStore(event)
  const admin = await requireAdmin(event)
  const db = await useDatabase()
  await enforceRateLimit(db, 'read', admin)
  return { enabled: customMessagesEnabled(), messages: await listModeratedMessages(db), refusals: await listMessageRefusals(db) }
})
