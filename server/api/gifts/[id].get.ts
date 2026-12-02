import { createError, defineHandler, getRouterParam } from 'nuxt/server'
import { useDatabase } from '../../utils/database'
import { getGift } from '../../utils/gifts'
import { parseGiftIdParam } from '../../utils/validation'

export default defineHandler(async (event) => {
  const id = parseGiftIdParam(getRouterParam(event, 'id'))
  const gift = await getGift(await useDatabase(), id)
  if (!gift) {
    throw createError({ status: 404, message: 'Gift not found.' })
  }
  return gift
})
