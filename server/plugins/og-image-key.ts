import { definePlugin } from 'nitro'

/**
 * A share image is cached under a key that includes what it draws beyond the gift or sender it
 * names: the message of the sender's own a gift image shows, and the presents a sender's image
 * draws. Hiding or showing that message, or any change to those presents, renders the image again,
 * under every URL for it.
 */
export default definePlugin((nitroApp) => {
  nitroApp.hooks.hook('nuxt-og-image:context', (context) => {
    const message = context.e.context.giftImageMessage
    if (message !== undefined) {
      context.key = `${context.key}:${JSON.stringify(message)}`
    }
    const presents = context.e.context.presentsImageKey
    if (presents !== undefined) {
      context.key = `${context.key}:${presents}`
    }
  })
})
