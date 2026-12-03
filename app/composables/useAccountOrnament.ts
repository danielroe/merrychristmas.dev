import type { OrnamentMessageKey } from '#shared/utils/ornament-messages'

interface PresetOrnamentRequest {
  to: string
  message: OrnamentMessageKey
  anonymous: boolean
}

/** An ornament with a message of the sender's own, which is always open. */
interface CustomOrnamentRequest {
  to: string
  customMessage: string
  anonymous: false
}

export type OrnamentRequest = PresetOrnamentRequest | CustomOrnamentRequest

/** Hangs a thank-you ornament for a GitHub user or organisation. */
export function useAccountOrnament() {
  const { refresh } = useAccountGifts({ eager: false })
  const $accountFetch = useAccountFetch()
  return async function hang(request: OrnamentRequest): Promise<{ id: string }> {
    const result = await trackTreeChange($accountFetch<{ id: string }>('/api/account/ornaments', { method: 'POST', body: request }), ornament => [ornament.id])
    await refresh()
    return result
  }
}
