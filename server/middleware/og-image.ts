import { createError, defineHandler, getRequestURL, useRuntimeConfig } from 'nuxt/server'
import { useDatabase } from '../utils/database'
import { getGift } from '../utils/gifts'
import { giftIdOfOgImage } from '../utils/og-image'

/**
 * A gift's share image is served only while the gift is public under that ID, so removing a
 * gift or switching its mode stops its image at once, on every server instance and whatever
 * the image cache holds. The home image is served to everyone and a prerendered image that a bare
 * options hash names is left to `nuxt-og-image`, which refuses those outside a prerender. Every
 * other URL under `/_og/` is refused.
 * Purging through the URL is refused, because it takes a secret in the query string. Development against the fixture API draws its gifts from the fixtures instead.
 */
export default defineHandler(async (event) => {
  const url = getRequestURL(event)
  if (!url.pathname.startsWith('/_og/')) {
    return
  }
  if (url.searchParams.has('purge')) {
    throw createError({ status: 404, message: 'Not found.' })
  }
  const id = giftIdOfOgImage(url.pathname)
  if (id === undefined || (import.meta.dev && (useRuntimeConfig().public.giftsApiBase || '/api') !== '/api')) {
    return
  }
  if (id === null || !await getGift(await useDatabase(), id)) {
    throw createError({ status: 404, message: 'Gift not found.' })
  }
})
