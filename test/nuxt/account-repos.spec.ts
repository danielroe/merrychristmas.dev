import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { defineComponent, h } from 'vue'
import { useState } from '#imports'
import type { AccountRepo, AccountRepoPage } from '#shared/utils/account/types'
import { useAccountRepos } from '~/composables/useAccountRepos'

const KEY = 'merrychristmas:repos'
const ACCOUNT = 4401
const YESTERDAY = 25 * 60 * 60 * 1000

const OLD: AccountRepo[] = [{ owner: 'dave', name: 'old', pushedAt: '2026-11-01T00:00:00Z' }]
const NOW: AccountRepo[] = [
  { owner: 'dave', name: 'app', pushedAt: '2026-12-01T00:00:00Z' },
  { owner: 'four', name: 'lib', pushedAt: null },
]

let reads = 0
let answer: () => AccountRepoPage | Promise<AccountRepoPage> = () => ({ repos: NOW, hasMore: false })

registerEndpoint('/api/account/repos', async () => {
  reads++
  return await answer()
})

function signedIn(id: number) {
  useState('nuxt-session').value = { user: { id, login: 'snow-angel', avatarUrl: '/s.png' } }
}

function kept(account: number, readAt: number, repos: AccountRepo[] = OLD) {
  localStorage.setItem(KEY, JSON.stringify({ account, readAt, repos }))
}

function stored() {
  return JSON.parse(localStorage.getItem(KEY) ?? 'null') as { account: number, readAt: number, repos: AccountRepo[] } | null
}

/** A read that waits until `release` is called, so a test can check what is on screen before it answers. */
function held(): { answered: Promise<void>, release: () => void } {
  let release!: () => void
  const answered = new Promise<void>((resolve) => {
    release = resolve
  })
  return { answered, release }
}

let mounted: { unmount: () => void } | null = null

async function accountRepos() {
  let result!: ReturnType<typeof useAccountRepos>
  mounted = await mountSuspended(defineComponent({
    setup() {
      result = useAccountRepos()
      return () => h('div')
    },
  }))
  return result
}

beforeEach(() => {
  reads = 0
  answer = () => ({ repos: NOW, hasMore: false })
  localStorage.clear()
})

afterEach(() => {
  mounted?.unmount()
  mounted = null
})

describe('the repositories the visitor can access', () => {
  it('uses the list read earlier in this browser, without reading the repositories again', async () => {
    signedIn(ACCOUNT)
    kept(ACCOUNT, Date.now() - 60_000)
    const { repos, loading, error } = await accountRepos()
    expect(repos.value).toEqual(OLD)
    expect(loading.value).toBe(false)
    expect(error.value).toBeNull()
    expect(reads).toBe(0)
  })

  it('shows the stored list, whole, while it reads every page of it again once that list is a day old', async () => {
    signedIn(ACCOUNT)
    kept(ACCOUNT, Date.now() - YESTERDAY)
    const second = held()
    answer = async () => {
      if (reads === 1) {
        return { repos: [NOW[0]!], hasMore: true }
      }
      await second.answered
      return { repos: [NOW[1]!], hasMore: false }
    }
    const { repos, loading, loadingMore } = await accountRepos()
    await vi.waitFor(() => expect(reads).toBe(2))

    expect(repos.value).toEqual(OLD)
    expect(loading.value).toBe(false)
    expect(loadingMore.value).toBe(false)

    second.release()
    await vi.waitFor(() => expect(repos.value).toEqual(NOW))
    expect(stored()?.repos).toEqual(NOW)
    expect(stored()?.account).toBe(ACCOUNT)
  })

  it('keeps the stored list, without an error, when reading the repositories again fails', async () => {
    signedIn(ACCOUNT)
    kept(ACCOUNT, Date.now() - YESTERDAY)
    answer = () => Promise.reject(new Error('GitHub could not list your repositories.'))
    const { repos, loading, error } = await accountRepos()
    await vi.waitFor(() => expect(reads).toBe(1))
    await new Promise((resolve) => {
      setTimeout(resolve, 100)
    })

    expect(repos.value).toEqual(OLD)
    expect(loading.value).toBe(false)
    expect(error.value).toBeNull()
    expect(stored()?.repos).toEqual(OLD)
    expect(stored()?.readAt).toBeLessThanOrEqual(Date.now() - YESTERDAY)
  })

  it('never shows a list stored for another account, and forgets it', async () => {
    signedIn(ACCOUNT + 1)
    kept(ACCOUNT, Date.now() - 60_000)
    const first = held()
    answer = async () => {
      await first.answered
      return { repos: NOW, hasMore: false }
    }
    const { repos, loading } = await accountRepos()
    await vi.waitFor(() => expect(reads).toBe(1))

    expect(repos.value).toEqual([])
    expect(loading.value).toBe(true)
    expect(stored()).toBeNull()

    first.release()
    await vi.waitFor(() => expect(repos.value).toEqual(NOW))
    expect(stored()).toMatchObject({ account: ACCOUNT + 1, repos: NOW })
  })

  it('forgets the list when the visitor is signed out', async () => {
    useState('nuxt-session').value = {}
    kept(ACCOUNT, Date.now() - 60_000)
    const { repos, loading } = await accountRepos()
    expect(repos.value).toEqual([])
    expect(loading.value).toBe(false)
    expect(stored()).toBeNull()
    expect(reads).toBe(0)
  })

  it('keeps every page it read, each repository once', async () => {
    signedIn(ACCOUNT)
    const pages: AccountRepoPage[] = [
      { repos: [NOW[0]!, { ...NOW[0]! }], hasMore: true },
      { repos: [NOW[1]!], hasMore: false },
    ]
    answer = () => pages[reads - 1] ?? { repos: [], hasMore: false }
    const { repos } = await accountRepos()
    await vi.waitFor(() => expect(repos.value).toEqual(NOW))
    expect(stored()?.repos).toEqual(NOW)
  })
})
