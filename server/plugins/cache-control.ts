import { definePlugin } from 'nitro'
import { GIFT_IMAGE_CACHE_CONTROL, ogImageSubject } from '../utils/og-image'

/**
 * Every HTML response, error pages included, can carry the signed-in account in the header and
 * the payload, so no shared cache may keep one. Gift, person, presents and card share images must
 * be revalidated.
 */
export default definePlugin((nitroApp) => {
  nitroApp.hooks.hook('response', (response, event) => {
    if (response.headers.get('content-type')?.startsWith('text/html')) {
      response.headers.set('cache-control', 'private, no-store')
    }
    else if (ogImageSubject(new URL(event.req.url).pathname) !== undefined) {
      response.headers.set('cache-control', GIFT_IMAGE_CACHE_CONTROL)
    }
  })
})
