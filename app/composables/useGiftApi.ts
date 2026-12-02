import type { Gift } from '#shared/types/gift'
import { GIFT_ID_PATTERN } from '#shared/types/gift'

/** Base URL of the gift API, from `runtimeConfig.public.giftsApiBase`. */
export function useGiftApiBase(): string {
  const base = useRuntimeConfig().public.giftsApiBase as string | undefined
  return (base || '/api').replace(/\/$/, '')
}

const pending = new Map<string, Promise<Gift | null>>()
const known = new Map<string, Gift | null>()

/**
 * Loads single gifts on demand and keeps them for the session, so a tag
 * shown twice is fetched once. Unknown and removed gifts resolve to `null`.
 */
export function useGiftLookup() {
  const base = useGiftApiBase()

  function cached(id: string): Gift | null | undefined {
    return known.get(id)
  }

  function load(id: string): Promise<Gift | null> {
    if (import.meta.server) return Promise.reject(new Error('Gift lookups run in the browser only'))
    if (known.has(id)) return Promise.resolve(known.get(id)!)
    if (!GIFT_ID_PATTERN.test(id)) return Promise.resolve(null)
    let request = pending.get(id)
    if (!request) {
      request = $fetch<Gift>(`${base}/gifts/${id}`, { credentials: 'omit' })
        .then((gift) => {
          known.set(id, gift)
          return gift
        })
        .catch((error: { status?: number, statusCode?: number }) => {
          if ((error.status ?? error.statusCode) === 404) {
            known.set(id, null)
            return null
          }
          throw error
        })
        .finally(() => pending.delete(id))
      pending.set(id, request)
    }
    return request
  }

  return { cached, load }
}
