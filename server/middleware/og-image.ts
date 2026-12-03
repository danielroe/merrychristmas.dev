import { createError, defineHandler, getRequestURL, useRuntimeConfig } from 'nuxt/server'
import { useGiftView } from '../utils/custom-messages'
import { useDatabase } from '../utils/database'
import { getGift, listPersonGifts, personGiftsDigest, senderPresentsDigest } from '../utils/gifts'
import { ogImageSubject } from '../utils/og-image'
import { currentResultCard, readResultCard, resultCardSecret } from '../utils/result-card'
import { resolveSenderAccount } from '../utils/sender-logins'

/**
 * A gift's share image is served only while the gift is public under that ID, so removing a
 * gift or switching its mode stops its image at once, on every server instance and whatever
 * the image cache holds. A person's page image is served only while that page exists, and a
 * sender's presents image only while the account that login belongs to has an open present. A
 * scan card's image is served only for a card signed with the app secret, so no card shows numbers
 * it did not sign. The home image is served to everyone and a prerendered image
 * that a bare options hash names is left to `nuxt-og-image`, which refuses those outside a
 * prerender. Every other URL under `/_og/` is refused. What each image draws is left on the event,
 * for `server/plugins/og-image-key.ts` to cache the image under.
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
  if (subject === undefined) {
    return
  }
  if (subject === null) {
    throw createError({ status: 404, message: 'Gift not found.' })
  }
  if ('card' in subject) {
    const signed = await readResultCard(subject.card, await resultCardSecret())
    if (!signed) {
      throw createError({ status: 404, message: 'Card not found.' })
    }
    event.context.resultCard = await currentResultCard(await useDatabase(), signed)
    return
  }
  // The fixtures are not gifts in the database, so there is nothing to gate an image on.
  const fixtures = (import.meta.dev || process.env.NUXT_FIXTURES === '1') && (useRuntimeConfig().public.giftsApiBase || '/api') !== '/api'
  if (fixtures) {
    return
  }
  const db = await useDatabase()
  if ('sender' in subject) {
    const sender = await resolveSenderAccount(db, subject.sender)
    const presents = sender && await senderPresentsDigest(db, sender.id)
    if (!sender || !presents) {
      throw createError({ status: 404, message: 'Sender not found.' })
    }
    event.context.presentsImageKey = presents
    return
  }
  if ('person' in subject) {
    const page = await listPersonGifts(db, subject.person, { limit: 1 }, new Date(), useGiftView())
    if (!page) {
      throw createError({ status: 404, message: 'Person not found.' })
    }
    const drawn = await personGiftsDigest(db, subject.person)
    if (!drawn) {
      throw createError({ status: 404, message: 'Person not found.' })
    }
    event.context.personImageKey = drawn
    return
  }
  const gift = await getGift(db, subject.gift, new Date(), useGiftView())
  if (!gift) {
    throw createError({ status: 404, message: 'Gift not found.' })
  }
  event.context.giftImageMessage = gift.kind === 'ornament' && !gift.anonymous ? gift.customMessage ?? null : null
})
