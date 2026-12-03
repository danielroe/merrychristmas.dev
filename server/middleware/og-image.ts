import { createError, defineHandler, getRequestURL, useRuntimeConfig } from 'nuxt/server'
import { useGiftView } from '../utils/custom-messages'
import { useDatabase } from '../utils/database'
import { getGift, hasSenderPresents } from '../utils/gifts'
import { ogImageSubject } from '../utils/og-image'

/**
 * A gift's share image is served only while the gift is public under that ID, so removing a
 * gift or switching its mode stops its image at once, on every server instance and whatever
 * the image cache holds. A sender's presents image is served only while the sender has an open
 * present. The home image is served to everyone and a prerendered image that a bare
 * options hash names is left to `nuxt-og-image`, which refuses those outside a prerender. Every
 * other URL under `/_og/` is refused. The message of the sender's own a gift image shows is left on
 * the event, for `server/plugins/og-image-key.ts` to cache the image under.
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
  const subject = ogImageSubject(url.pathname)
  // The fixtures are not gifts in the database, so there is nothing to gate an image on.
  const fixtures = (import.meta.dev || process.env.NUXT_FIXTURES === '1') && (useRuntimeConfig().public.giftsApiBase || '/api') !== '/api'
  if (subject === undefined || fixtures) {
    return
  }
  if (subject === null) {
    throw createError({ status: 404, message: 'Gift not found.' })
  }
  const db = await useDatabase()
  if ('sender' in subject) {
    if (!await hasSenderPresents(db, subject.sender)) {
      throw createError({ status: 404, message: 'Sender not found.' })
    }
    return
  }
  const gift = await getGift(db, subject.gift, new Date(), useGiftView())
  if (!gift) {
    throw createError({ status: 404, message: 'Gift not found.' })
  }
  event.context.giftImageMessage = gift.kind === 'ornament' && !gift.anonymous ? gift.customMessage ?? null : null
})
