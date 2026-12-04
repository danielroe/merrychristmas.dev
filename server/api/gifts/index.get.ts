import { defineHandler, getQuery } from 'nuxt/server'
import { useGiftView } from '../../utils/custom-messages'
import { useDatabase } from '../../utils/database'
import { listGifts } from '../../utils/gifts'
import { parseGiftQuery } from '../../utils/validation'

export default defineHandler(async (event) => {
  const query = parseGiftQuery(getQuery(event))
  return await listGifts(await useDatabase(), { ...query, recent: true }, new Date(), useGiftView())
})
