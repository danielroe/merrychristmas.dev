import { createError, defineHandler, getQuery, getRouterParam } from 'nuxt/server'
import { useGiftView } from '../../utils/custom-messages'
import { useDatabase } from '../../utils/database'
import { listPersonGifts } from '../../utils/gifts'
import { parseLoginParam, parsePersonGiftQuery } from '../../utils/validation'

export default defineHandler(async (event) => {
  const login = parseLoginParam(getRouterParam(event, 'login'))
  const query = parsePersonGiftQuery(getQuery(event))
  const page = await listPersonGifts(await useDatabase(), login, query, new Date(), useGiftView())
  if (!page) {
    throw createError({ status: 404, message: 'Person not found.' })
  }
  return page
})
