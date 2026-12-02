import type { OrnamentMessageKey } from '#shared/utils/ornament-messages'

export interface OrnamentRequest {
  to: string
  message: OrnamentMessageKey
  anonymous: boolean
}

/** Hangs a thank-you ornament for a GitHub user or organisation. */
export function useAccountOrnament() {
  return async function hang(request: OrnamentRequest): Promise<{ id: string }> {
    const result = await $fetch<{ id: string }>('/api/account/ornaments', { method: 'POST', body: request })
    await refreshNuxtData('account-gifts')
    return result
  }
}
