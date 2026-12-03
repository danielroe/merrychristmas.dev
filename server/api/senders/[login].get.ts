import { createError, defineHandler, getRouterParam } from 'nuxt/server'
import { useDatabase } from '../../utils/database'
import { getSenderPresents } from '../../utils/gifts'
import { parseSenderLoginParam } from '../../utils/validation'

export default defineHandler(async (event) => {
  const login = parseSenderLoginParam(getRouterParam(event, 'login'))
  const presents = await getSenderPresents(await useDatabase(), login)
  if (!presents) {
    throw createError({ status: 404, message: 'Sender not found.' })
  }
  return presents
})
