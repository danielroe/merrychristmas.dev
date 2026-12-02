import type { OrnamentMessageKey } from '#shared/utils/ornament-messages'

export interface OrnamentRequest {
  to: string
  message: OrnamentMessageKey
  anonymous: boolean
}

/** Hangs a thank-you ornament for a GitHub user or organisation. */
export function useAccountOrnament() {
  const { refresh } = useAccountGifts({ eager: false })
  return async function hang(request: OrnamentRequest): Promise<{ id: string }> {
    const result = await trackTreeChange($fetch<{ id: string }>('/api/account/ornaments', { method: 'POST', body: request }), ornament => [ornament.id])
    await refresh()
    return result
  }
}
