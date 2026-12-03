import { createError, defineHandler, getQuery, getRouterParam } from 'nuxt/server'
import { useDatabase } from '../../utils/database'
import { getSenderPresents } from '../../utils/gifts'
import { parseSenderLoginParam, parseSenderPresentsQuery } from '../../utils/validation'

export default defineHandler(async (event) => {
  const login = parseSenderLoginParam(getRouterParam(event, 'login'))
  const { cursor } = parseSenderPresentsQuery(getQuery(event))
  const presents = await getSenderPresents(await useDatabase(), login, new Date(), cursor)
  if (!presents) {
    throw createError({ status: 404, message: 'Sender not found.' })
  }
  return presents
})
