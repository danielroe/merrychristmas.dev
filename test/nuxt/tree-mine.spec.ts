import { describe, expect, it } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { defineComponent, h } from 'vue'
import { useNuxtData, useState } from '#imports'
import type { TreeSnapshot } from '#shared/types/gift'
import type { AccountGift, AccountSponsorship } from '#shared/utils/account/types'
import { trackTreeChange, useTreeMine } from '~/composables/useTreeMine'

const OPEN_ID = 'f6f6f6f6f6f6f6f6f6f6'
const party = { login: 'snow-angel', type: 'User' as const, avatarUrl: '/s.png' }
const gift: AccountGift = { id: OPEN_ID, kind: 'present', to: party, from: party, anonymous: false, lockedAnonymous: false, placedAt: '2026-12-04T00:00:00.000Z', since: 2026, message: null, customMessage: null, pending: false, publishAt: null }

registerEndpoint('/api/account/gifts', () => [gift])

describe('the visitor\'s own gifts on the tree', () => {
  it('counts a present just made public as new this Christmas while its sponsorship still reads it as pending', async () => {
    useState('nuxt-session').value = { user: { id: 4201, login: 'snow-angel', avatarUrl: '/s.png' } }
    let mine!: ReturnType<typeof useTreeMine>
    await mountSuspended(defineComponent({
      setup() {
        const stale: AccountSponsorship = { id: OPEN_ID, to: party, recipientId: 7, since: 2026, isNew: true, isOneTimePayment: false, isPrivate: false, placed: true, giftId: null, anonymous: true, pending: true, declined: false }
        useNuxtData<AccountSponsorship[]>('account-sponsorships').data.value = [stale]
        mine = useTreeMine()
        return () => h('div')
      },
    }))
    await trackTreeChange(Promise.resolve(gift), made => [made.id])
    await mine.settle()

    const snapshot: TreeSnapshot = { stats: { presents: 0, ornaments: 0, newThisChristmas: 0 }, presents: [], ornaments: [] }
    expect(mine.merge(snapshot)).toEqual({ stats: { presents: 1, ornaments: 0, newThisChristmas: 1 }, presents: [OPEN_ID], ornaments: [] })
  })
})
