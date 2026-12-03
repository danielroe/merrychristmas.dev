import { definePlugin } from 'nitro'

/**
 * A gift's share image is cached under a key that includes the message of the sender's own it
 * shows, so hiding or showing that message renders the image again, under every URL for the gift.
 */
export default definePlugin((nitroApp) => {
  nitroApp.hooks.hook('nuxt-og-image:context', (context) => {
    const message = context.e.context.giftImageMessage
    if (message !== undefined) {
      context.key = `${context.key}:${JSON.stringify(message)}`
    }
  })
})
