import { describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { defineComponent, h } from 'vue'
import type { Ref } from 'vue'
import { useState } from '#imports'
import type { AccountGift } from '#shared/utils/account/types'
import { useAccountGifts } from '~/composables/useAccountGifts'
import { useAccountOrnament } from '~/composables/useAccountOrnament'

const HELPER = 'aaaaaaaaaaaaaaaaaaaa'
const OLD_TIMER = 'bbbbbbbbbbbbbbbbbbbb'

function ornament(id: string, login: string): AccountGift {
  return {
    id,
    kind: 'ornament',
    to: { login, type: 'User', avatarUrl: '/a.png' },
    from: { login: 'snow-angel', type: 'User', avatarUrl: '/s.png' },
    anonymous: false,
    lockedAnonymous: false,
    placedAt: '2026-12-04T00:00:00.000Z',
    since: null,
    message: 'thanks',
    customMessage: null,
    pending: false,
    publishAt: null,
  }
}

describe('hanging an ornament', () => {
  it('reads the gifts after the ornament rather than the read that started before it', async () => {
    let hung = [ornament(HELPER, 'helper')]
    let reads = 0
    let release!: () => void
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    registerEndpoint('/api/account/gifts', async () => {
      const answer = hung
      if (++reads === 1) await held
      return answer
    })
    registerEndpoint('/api/account/ornaments', () => {
      hung = [...hung, ornament(OLD_TIMER, 'old-timer')]
      return { id: OLD_TIMER }
    })

    useState('nuxt-session').value = { user: { id: 4201, login: 'snow-angel', avatarUrl: '/a.png' } }
    let gifts!: Ref<AccountGift[]>
    let hang!: ReturnType<typeof useAccountOrnament>
    await mountSuspended(defineComponent({
      setup() {
        gifts = useAccountGifts().gifts
        hang = useAccountOrnament()
        return () => h('div')
      },
    }))
    await vi.waitFor(() => expect(reads).toBe(1))

    const hanging = hang({ to: 'old-timer', message: 'thanks', anonymous: false })
    await vi.waitFor(() => expect(reads).toBe(2))
    release()
    await hanging
    expect(gifts.value.map(gift => gift.to.login)).toEqual(['helper', 'old-timer'])
  })
})
