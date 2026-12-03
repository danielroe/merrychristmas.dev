import { describe, expect, it } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { defineComponent, h } from 'vue'
import { useNuxtData, useState } from '#imports'
import type { AccountGift, AccountSponsorship, ReceivedGifts } from '#shared/utils/account/types'
import { useAccountGifts } from '~/composables/useAccountGifts'
import { useAccountReceived } from '~/composables/useAccountReceived'

const NEW_PRESENT = 'a1a1a1a1a1a1a1a1a1a1'
const OLD_PRESENT = 'b2b2b2b2b2b2b2b2b2b2'
const ORNAMENT = 'c3c3c3c3c3c3c3c3c3c3'
const ANONYMOUS_PRESENT = 'd4d4d4d4d4d4d4d4d4d4'
const party = { login: 'snow-angel', type: 'User' as const, avatarUrl: '/s.png' }

function accountGift(id: string): AccountGift {
  return { id, kind: 'present', to: party, from: party, anonymous: false, lockedAnonymous: false, placedAt: '2026-12-04T00:00:00.000Z', since: 2026, message: null, customMessage: null, pending: false, publishAt: null }
}

function sponsorship(giftId: string, isNew: boolean): AccountSponsorship {
  return { id: `ref-${giftId}`, to: party, recipientId: 7, since: 2026, isNew, isOneTimePayment: false, isPrivate: false, placed: true, giftId, anonymous: false, pending: false, declined: false }
}

const received: ReceivedGifts = {
  summary: { presents: 3, ornaments: 1 },
  gifts: [
    { id: NEW_PRESENT, kind: 'present', anonymous: false, placedAt: '2026-12-04T00:00:00.000Z', to: party, from: party, since: 2026, isNew: true },
    { id: OLD_PRESENT, kind: 'present', anonymous: false, placedAt: '2026-12-04T00:00:00.000Z', to: party, from: party, since: 2020, isNew: false },
    { id: ORNAMENT, kind: 'ornament', anonymous: false, placedAt: '2026-12-04T00:00:00.000Z', to: party, from: party, message: 'unstuck' },
    { id: ANONYMOUS_PRESENT, kind: 'present', anonymous: true, placedAt: '2026-12-04T00:00:00.000Z', to: party },
  ],
  optedOut: false,
}

registerEndpoint('/api/account/gifts', () => [accountGift(NEW_PRESENT), accountGift(OLD_PRESENT)])
registerEndpoint(`/api/account/gifts/${NEW_PRESENT}`, { method: 'DELETE', handler: () => null })
registerEndpoint(`/api/account/gifts/${OLD_PRESENT}`, { method: 'PATCH', handler: () => ({ ...accountGift('e5e5e5e5e5e5e5e5e5e5'), anonymous: true, pending: true }) })
registerEndpoint('/api/account/received', () => received)
registerEndpoint(`/api/account/received/${NEW_PRESENT}`, { method: 'DELETE', handler: () => null })
registerEndpoint('/api/account/opt-out', { method: 'PUT', handler: () => ({ optedOut: true }) })

function signedIn(id: number) {
  useState('nuxt-session').value = { user: { id, login: 'snow-angel', avatarUrl: '/s.png' } }
}

function stored(account: number) {
  return JSON.parse(sessionStorage.getItem(`merrychristmas:gone:${account}`) ?? '[]') as unknown
}

async function mounted<T>(use: () => T): Promise<T> {
  let result!: T
  await mountSuspended(defineComponent({
    setup() {
      result = use()
      return () => h('div')
    },
  }))
  return result
}

describe('gifts taken off the tree', () => {
  it('keeps each of the sender\'s presents with whether its sponsorship is new this Christmas', async () => {
    signedIn(4101)
    const gifts = await mounted(() => {
      useNuxtData<AccountSponsorship[]>('account-sponsorships').data.value = [sponsorship(NEW_PRESENT, true), sponsorship(OLD_PRESENT, false)]
      return useAccountGifts()
    })
    await gifts.ready
    await gifts.remove(NEW_PRESENT)
    await gifts.setAnonymous(OLD_PRESENT, true)
    expect(stored(4101)).toEqual([[NEW_PRESENT, true], [OLD_PRESENT, false]])
  })

  it('keeps a present just made public as new this Christmas while its sponsorship still reads it as pending', async () => {
    signedIn(4103)
    const gifts = await mounted(() => {
      useNuxtData<AccountSponsorship[]>('account-sponsorships').data.value = [{ ...sponsorship(NEW_PRESENT, true), id: NEW_PRESENT, giftId: null, anonymous: true, pending: true }]
      return useAccountGifts()
    })
    await gifts.ready
    await gifts.remove(NEW_PRESENT)
    expect(stored(4103)).toEqual([[NEW_PRESENT, true]])
  })

  it('keeps each gift the recipient removed with whether it is an open present new this Christmas', async () => {
    signedIn(4102)
    const gifts = await mounted(() => useAccountReceived())
    await gifts.ready
    await gifts.remove(NEW_PRESENT)
    expect(stored(4102)).toEqual([[NEW_PRESENT, true]])
    await gifts.setOptedOut(true)
    expect(stored(4102)).toEqual([[NEW_PRESENT, true], [OLD_PRESENT, false], [ORNAMENT, false], [ANONYMOUS_PRESENT, false]])
  })
})
