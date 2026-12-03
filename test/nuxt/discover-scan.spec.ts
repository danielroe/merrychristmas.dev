import { describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { useState } from '#imports'
import { useDiscoverScan } from '~/composables/useDiscoverScan'

describe('a scan started while the token is being refreshed', () => {
  it('sends the scan that was asked for last, and only that one', async () => {
    let releaseRefresh = () => {}
    const refreshPending = new Promise<void>((resolve) => {
      releaseRefresh = resolve
    })
    const scans: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input)
      if (url.includes('/api/_auth/github-refresh')) {
        await refreshPending
        return new Response(JSON.stringify({ expiresIn: 28_800 }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      scans.push(String(init?.body))
      return new Response('', { status: 200, headers: { 'content-type': 'application/x-ndjson' } })
    }))
    // A signed-in session whose token is within the margin, so the next account request refreshes it.
    useState('nuxt-session').value = { user: { id: 1, login: 'alice', avatarUrl: '' }, githubTokenExpiresIn: 30 }

    const scope = effectScope()
    const scan = scope.run(() => useDiscoverScan())!

    const first = scan.start([{ ecosystem: 'npm', name: 'one-core', direct: true }])
    const second = scan.start([{ ecosystem: 'npm', name: 'two-utils', direct: true }])
    releaseRefresh()
    await Promise.all([first, second])

    expect(scans).toEqual([JSON.stringify({ packages: [{ ecosystem: 'npm', name: 'two-utils', direct: true }] })])
    expect(scan.state.value).toBe('done')
    scope.stop()
    vi.unstubAllGlobals()
  })
})
