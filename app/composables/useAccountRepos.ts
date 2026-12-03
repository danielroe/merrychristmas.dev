import type { AccountRepo, AccountRepoPage } from '#shared/utils/account/types'
import { isGitHubLogin, isGitHubRepoName, MAX_REPO_PAGES } from '#shared/utils/account/validation'

/** Where the list of repositories the visitor can access is kept between visits. */
const REPOS_KEY = 'merrychristmas:repos'
/** How long a kept list is used before the repositories are read again. */
const REPOS_TTL_MS = 24 * 60 * 60 * 1000

interface StoredRepos {
  /** The GitHub account the list was read for, so another account's list is never shown. */
  account: number
  readAt: number
  repos: AccountRepo[]
}

function isStoredRepo(value: unknown): value is AccountRepo {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const { owner, name, pushedAt } = value as Partial<AccountRepo>
  return isGitHubLogin(owner) && isGitHubRepoName(name) && (pushedAt === null || typeof pushedAt === 'string')
}

function isStoredRepos(value: unknown): value is StoredRepos {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const { account, readAt, repos } = value as Partial<StoredRepos>
  return typeof account === 'number' && typeof readAt === 'number' && Array.isArray(repos) && repos.every(isStoredRepo)
}

function forgetStoredRepos() {
  try {
    localStorage.removeItem(REPOS_KEY)
  }
  catch {
    // Storage is blocked, so nothing was stored to forget.
  }
}

/**
 * The list stored for `account`, and whether it is recent enough to use. A list stored for another
 * account, or one that cannot be read, is forgotten rather than used.
 */
function readStoredRepos(account: number | null): { repos: AccountRepo[], fresh: boolean } | null {
  if (import.meta.server) {
    return null
  }
  let stored: unknown = null
  try {
    stored = JSON.parse(localStorage.getItem(REPOS_KEY) ?? 'null')
  }
  catch {
    forgetStoredRepos()
  }
  if (account !== null && isStoredRepos(stored) && stored.account === account) {
    return { repos: stored.repos, fresh: Date.now() - stored.readAt < REPOS_TTL_MS }
  }
  if (stored !== null) {
    forgetStoredRepos()
  }
  return null
}

function storeRepos(account: number, repos: AccountRepo[]) {
  try {
    localStorage.setItem(REPOS_KEY, JSON.stringify({ account, readAt: Date.now(), repos } satisfies StoredRepos))
  }
  catch {
    // A full or blocked store leaves the list on screen without keeping it.
  }
}

/**
 * The public repositories the signed-in user can scan. A list read in this browser in the last day
 * is used as it is, then read again with the old list on screen. Without one, the pages arrive one
 * at a time, so the picker can be typed into before the whole list is there.
 */
export function useAccountRepos() {
  const { loggedIn, user } = useUserSession()
  const $accountFetch = useAccountFetch()
  const accountSession = useAccountSession()
  const repos = shallowRef<AccountRepo[]>([])
  const error = shallowRef<unknown>(null)
  /** Whether the first page is still on its way. */
  const loading = ref(loggedIn.value)
  /** Whether pages after the first are still on their way. */
  const loadingMore = ref(false)
  let sequence = 0

  async function load() {
    const current = ++sequence
    const account = user.value?.id ?? null
    const stored = readStoredRepos(account)
    repos.value = stored?.repos ?? []
    error.value = null
    loading.value = loggedIn.value && !stored
    loadingMore.value = false
    if (!loggedIn.value || import.meta.server || (stored && stored.fresh)) {
      return
    }
    // A push between two pages moves a repository onto both, so each one is kept once.
    const seen = new Set<string>()
    const found: AccountRepo[] = []
    let failed = false
    let hasMore = true
    for (let page = 1; page <= MAX_REPO_PAGES && hasMore; page++) {
      let result: AccountRepoPage
      try {
        result = await $accountFetch<AccountRepoPage>('/api/account/repos', { query: { page }, ...accountSession })
      }
      catch (caught) {
        if (current === sequence && page === 1 && !stored) {
          error.value = caught
        }
        failed = true
        break
      }
      if (current !== sequence) {
        return
      }
      for (const repo of result.repos) {
        const name = `${repo.owner}/${repo.name}`.toLowerCase()
        if (seen.has(name)) {
          continue
        }
        seen.add(name)
        found.push(repo)
      }
      hasMore = result.hasMore
      // A kept list stays whole on screen until the read has every page to replace it with.
      if (hasMore && !stored) {
        repos.value = [...found]
        loading.value = false
        loadingMore.value = true
      }
    }
    if (current !== sequence) {
      return
    }
    loading.value = false
    loadingMore.value = false
    if (failed) {
      return
    }
    repos.value = found
    if (account !== null) {
      storeRepos(account, found)
    }
  }

  // Read after the first render, so the server and the browser's first render agree on the loading state.
  onMounted(() => void load())
  watch(loggedIn, () => void load())

  return { repos, error, loading, loadingMore }
}
