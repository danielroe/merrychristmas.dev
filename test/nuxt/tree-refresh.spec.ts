import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { defineComponent, h, shallowRef } from 'vue'
import type { TreeSnapshot } from '#shared/types/gift'
import { useTreeRefresh } from '~/composables/useTreeRefresh'

const tree = (presents: string[]): TreeSnapshot => ({ stats: { presents: presents.length, ornaments: 0, newThisChristmas: 0 }, presents, ornaments: [] })

describe('tree refresh', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    delete window.__TREE_REFRESH_MS__
  })

  it('stops for good when the tree unmounts while a check is in flight', async () => {
    window.__TREE_REFRESH_MS__ = 20
    const pending: { resolve: (response: Response) => void, signal?: AbortSignal | null }[] = []
    const fetch = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((resolve) => {
      pending.push({ resolve, signal: init?.signal })
    }))
    vi.stubGlobal('fetch', fetch)
    const snapshot = shallowRef<TreeSnapshot | null>(tree(['aaaaaaaaaaaaaaaaaaaa']))
    let arrivals!: { value: string }
    const wrapper = await mountSuspended(defineComponent({
      setup() {
        arrivals = useTreeRefresh('/api/tree', snapshot).arrivals
        return () => h('div')
      },
    }))
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    wrapper.unmount()
    expect(pending[0]!.signal?.aborted).toBe(true)
    pending[0]!.resolve(new Response(JSON.stringify(tree(['aaaaaaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbbbbbb'])), { headers: { etag: '"next"' } }))
    await new Promise(resolve => window.setTimeout(resolve, 200))
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(snapshot.value!.presents).toHaveLength(1)
    expect(arrivals.value).toBe('')
  })

  it('rejects the first load once the tree has unmounted', async () => {
    let resolve!: (response: Response) => void
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((r) => {
      resolve = r
    })))
    const snapshot = shallowRef<TreeSnapshot | null>(null)
    let load!: () => Promise<TreeSnapshot>
    const wrapper = await mountSuspended(defineComponent({
      setup() {
        load = useTreeRefresh('/api/tree', snapshot).load
        return () => h('div')
      },
    }))
    const loading = load()
    wrapper.unmount()
    resolve(new Response(JSON.stringify(tree(['aaaaaaaaaaaaaaaaaaaa']))))
    await expect(loading).rejects.toThrow(/no longer shown/)
  })

  it('fetches a response again when it could not be applied', async () => {
    window.__TREE_REFRESH_MS__ = 20
    const sent: Record<string, string>[] = []
    const respond = vi.fn((_url: string, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>
      sent.push(headers)
      if (headers['if-none-match'] === '"broken"') return Promise.resolve(new Response(null, { status: 304 }))
      if (sent.length === 1) return Promise.resolve(new Response('not a tree', { headers: { etag: '"broken"' } }))
      return Promise.resolve(new Response(JSON.stringify(tree(['aaaaaaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbbbbbb'])), { headers: { etag: '"good"' } }))
    })
    vi.stubGlobal('fetch', respond)
    const snapshot = shallowRef<TreeSnapshot | null>(tree(['aaaaaaaaaaaaaaaaaaaa']))
    await mountSuspended(defineComponent({
      setup() {
        useTreeRefresh('/api/tree', snapshot)
        return () => h('div')
      },
    }))
    await vi.waitFor(() => expect(snapshot.value!.presents).toHaveLength(2))
    expect(sent[1]).not.toHaveProperty('if-none-match')
  })
})
