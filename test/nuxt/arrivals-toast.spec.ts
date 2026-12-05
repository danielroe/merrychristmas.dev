import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { useState } from '#imports'
import type { ReceivedGifts } from '#shared/utils/account/types'
import ArrivalsToast from '~/components/account/ArrivalsToast.client.vue'
import { anonymousGiftsAfterDelay } from '../fixtures/received'

const ACCOUNT = 2001
const SEEN_KEY = `merrychristmas:received-seen:${ACCOUNT}`
const HOUR = 60 * 60_000
const present = anonymousGiftsAfterDelay.gifts.find(gift => gift.kind === 'present')!
const ornament = anonymousGiftsAfterDelay.gifts.find(gift => gift.kind === 'ornament')!

let response: ReceivedGifts = anonymousGiftsAfterDelay
let reads = 0
registerEndpoint('/api/account/received', () => {
  reads++
  return response
})

/** Stores a last visit `ago` milliseconds back that saw these gifts. */
function storeLastVisit(seen: string[], ago = HOUR) {
  localStorage.setItem(SEEN_KEY, JSON.stringify({ checkedAt: Date.now() - ago, seen }))
}

function storedSeen(): unknown {
  return JSON.parse(localStorage.getItem(SEEN_KEY) ?? 'null')?.seen
}

/** Mounts the toast and waits until it has read the gifts and stored them. */
async function mountToast() {
  const wrapper = await mountSuspended(ArrivalsToast)
  await expect.poll(() => reads).toBe(1)
  await expect.poll(() => JSON.parse(localStorage.getItem(SEEN_KEY) ?? 'null')?.checkedAt).toBeGreaterThan(Date.now() - HOUR / 2)
  return { wrapper, status: wrapper.find('[role="status"]') }
}

describe('the toast for gifts that arrived since the last visit', () => {
  beforeEach(() => {
    response = anonymousGiftsAfterDelay
    reads = 0
    useState('nuxt-session').value = { user: { id: ACCOUNT, login: 'maintainer-one', avatarUrl: '/m.png' } }
  })

  afterEach(() => {
    localStorage.clear()
  })

  it('says nothing on a first visit and remembers the gifts already there', async () => {
    const { status } = await mountToast()
    expect(status.text()).toBe('')
    expect(storedSeen()).toEqual([present.id, ornament.id])
  })

  it('counts the presents and ornaments the last visit did not see', async () => {
    storeLastVisit([])
    const { status } = await mountToast()
    await expect.poll(() => status.text()).toContain('1 present and 1 ornament have arrived for you since your last visit.')
    expect(status.find('a').attributes('href')).toBe('/me#received-heading')
  })

  it('counts a gift placed on the same day as the last visit, since placement times are rounded to the day', async () => {
    storeLastVisit([present.id])
    const { status } = await mountToast()
    await expect.poll(() => status.text()).toContain('1 ornament has arrived for you since your last visit.')
    expect(present.placedAt).toBe(ornament.placedAt)
  })

  it('says nothing when every gift was seen before, and leaves out gifts that were removed since', async () => {
    storeLastVisit([present.id, ornament.id, 'ffffffffffffffffffff'])
    const { status } = await mountToast()
    expect(status.text()).toBe('')
    expect(storedSeen()).toEqual([present.id, ornament.id])
  })

  it('does not read the gifts again within a quarter of an hour of the last check', async () => {
    storeLastVisit([], 5 * 60_000)
    const wrapper = await mountSuspended(ArrivalsToast)
    await new Promise(resolve => requestAnimationFrame(resolve))
    expect(reads).toBe(0)
    expect(wrapper.find('[role="status"]').text()).toBe('')
    expect(storedSeen()).toEqual([])
  })

  it('says nothing to an account that has turned gifts off', async () => {
    response = { ...anonymousGiftsAfterDelay, optedOut: true }
    storeLastVisit([])
    const { status } = await mountToast()
    expect(status.text()).toBe('')
  })

  it('treats an unreadable stored visit as a first visit', async () => {
    localStorage.setItem(SEEN_KEY, '["an older shape"]')
    const { status } = await mountToast()
    expect(storedSeen()).toEqual([present.id, ornament.id])
    expect(status.text()).toBe('')
  })

  it('closes when dismissed', async () => {
    storeLastVisit([])
    const { status } = await mountToast()
    await expect.poll(() => status.text()).toContain('have arrived')
    await status.find('button[aria-label="Dismiss"]').trigger('click')
    await expect.poll(() => status.text()).toBe('')
  })
})
