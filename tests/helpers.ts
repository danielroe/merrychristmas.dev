import type { APIRequestContext } from '@playwright/test'
import type { Gift, GiftPage, TreeSnapshot } from '../shared/types/gift'
import { rootDir, serverOptions } from './support/server'

export { expect, test } from '@nuxt/test-utils/playwright'
export { rootDir }

/** A server whose gift API is the fixture dataset of the given size. */
export function fixtureServer(size = 'small') {
  return serverOptions({
    NUXT_FIXTURES: '1',
    NUXT_PUBLIC_GIFTS_API_BASE: `/_fixtures/api/${size}`,
  })
}

export async function fixtureGifts(request: APIRequestContext, size = 'small'): Promise<Gift[]> {
  const page = await request.get(`/_fixtures/api/${size}/gifts?limit=100`)
  return (await page.json() as GiftPage).items
}

export async function fixtureTree(request: APIRequestContext, size = 'small'): Promise<TreeSnapshot> {
  return await (await request.get(`/_fixtures/api/${size}/tree`)).json() as TreeSnapshot
}

/** Every login the fixtures can produce, to prove that a page shows none of them. */
export async function fixtureLogins(request: APIRequestContext, size = 'small'): Promise<string[]> {
  const logins = new Set<string>()
  let cursor: string | null = null
  do {
    const response = await request.get(`/_fixtures/api/${size}/gifts?limit=100${cursor ? `&cursor=${cursor}` : ''}`)
    const page = await response.json() as GiftPage
    for (const gift of page.items) {
      if (gift.anonymous) continue
      logins.add(gift.to.login)
      logins.add(gift.from.login)
    }
    cursor = page.nextCursor
  } while (cursor)
  return [...logins]
}
