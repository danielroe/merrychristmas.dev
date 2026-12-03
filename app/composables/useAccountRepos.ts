import type { AccountRepo, AccountRepoPage } from '#shared/utils/account/types'
import { MAX_REPO_PAGES } from '#shared/utils/account/validation'

/**
 * The public repositories the signed-in user can scan. They arrive a page at a time in the browser, so
 * the picker can be typed into before the whole list is there.
 */
export function useAccountRepos() {
  const { loggedIn } = useUserSession()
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
    repos.value = []
    error.value = null
    loading.value = loggedIn.value
    loadingMore.value = false
    // The pages are fetched in the browser, so the server and the first client render agree.
    if (!loggedIn.value || import.meta.server) {
      return
    }
    // A push between two pages moves a repository onto both, so each one is kept once.
    const seen = new Set<string>()
    for (let page = 1; page <= MAX_REPO_PAGES; page++) {
      let found: AccountRepoPage
      try {
        found = await $accountFetch<AccountRepoPage>('/api/account/repos', { query: { page }, ...accountSession })
      }
      catch (caught) {
        if (current === sequence && page === 1) {
          error.value = caught
        }
        break
      }
      if (current !== sequence) {
        return
      }
      const fresh = found.repos.filter((repo) => {
        const name = `${repo.owner}/${repo.name}`.toLowerCase()
        if (seen.has(name)) {
          return false
        }
        seen.add(name)
        return true
      })
      repos.value = [...repos.value, ...fresh]
      loading.value = false
      if (!found.hasMore) {
        break
      }
      loadingMore.value = true
    }
    if (current === sequence) {
      loading.value = false
      loadingMore.value = false
    }
  }

  watch(loggedIn, () => void load(), { immediate: true })

  return { repos, error, loading, loadingMore }
}
