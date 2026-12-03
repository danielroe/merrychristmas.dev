import { definePlugin } from 'nitro'
import { cardImageKey } from '../utils/og-image'

/**
 * A share image is cached under a key that includes what it draws beyond the gift, sender, person
 * or card it names: the message of the sender's own a gift image shows, the presents a sender's
 * image draws, the gifts a person's page image draws, and the people a card still lists. Hiding or
 * showing that message, or any change to those gifts or people, renders the image again, under
 * every URL for it.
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
    const person = context.e.context.personImageKey
    if (person !== undefined) {
      context.key = `${context.key}:${person}`
    }
    const card = context.e.context.resultCard
    if (card !== undefined) {
      context.key = `${context.key}:${cardImageKey(card)}`
    }
  })
})
