import { createError, defineHandler, getRouterParam } from 'nuxt/server'
import { useDatabase } from '../../utils/database'
import { currentResultCard, readResultCard, resultCardSecret } from '../../utils/result-card'

/**
 * The card a signed link names, for its page and its share image, with everyone it lists checked
 * against the account's public gifts again. Every other token is a `404`.
 */
export default defineHandler(async (event) => {
  const token = getRouterParam(event, 'card', { decode: true }) ?? ''
  const signed = await readResultCard(token, await resultCardSecret())
  if (!signed) {
    throw createError({ status: 404, message: 'Card not found.' })
  }
  return await currentResultCard(await useDatabase(), signed)
})
