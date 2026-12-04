import type { ParsedPackage } from '#shared/utils/discovery/lockfile/types'
import type { DiscoverExample } from '#shared/utils/discovery/examples'
import { rankDiscovery } from '#shared/utils/discovery/rank'
import type { DiscoverEvent, DiscoveryRanking, NamedAccount, ScannedRepo, SponsorProfile } from '#shared/utils/discovery/types'

export type DiscoverScanState = 'idle' | 'scanning' | 'done' | 'failed'

/** Streams a dependency scan from `POST /api/discover` and ranks the results as they arrive. */
export function useDiscoverScan() {
  const state = ref<DiscoverScanState>('idle')
  /** The sample scan being shown, or null when the ranking in hand came from the visitor's own scan. */
  const sample = ref<string | null>(null)
  const repoTotal = ref(0)
  const unresolved = ref<string[]>([])
  const lookupFailed = ref<string[]>([])
  const repos = shallowRef<ScannedRepo[]>([])
  const scanned = ref(0)
  const profiles = shallowRef(new Map<number, SponsorProfile>())
  const accounts = shallowRef(new Map<string, NamedAccount>())
  const finalRanking = shallowRef<DiscoveryRanking | null>(null)
  const stopped = ref<Extract<DiscoverEvent, { type: 'stopped' }> | null>(null)
  const failure = ref<string | null>(null)
  const refreshIfExpiring = useGitHubTokenRefresh()
  let controller: AbortController | undefined

  const ranking = computed(() => finalRanking.value ?? rankDiscovery(repos.value, profiles.value, accounts.value))

  function apply(event: DiscoverEvent) {
    switch (event.type) {
      case 'resolved':
        repoTotal.value = event.repos
        unresolved.value = event.unresolved
        lookupFailed.value = event.lookupFailed
        break
      case 'repo':
        repos.value = [...repos.value, event.repo]
        scanned.value = repos.value.length
        break
      case 'funding':
        repos.value = repos.value.map(repo => repo.repo === event.repo ? { ...repo, funding: event.funding } : repo)
        break
      case 'sponsors': {
        const next = new Map(profiles.value)
        for (const profile of event.profiles) {
          next.set(profile.id, profile)
        }
        profiles.value = next
        break
      }
      case 'accounts': {
        const next = new Map(accounts.value)
        for (const account of event.accounts) {
          next.set(account.login.toLowerCase(), account)
        }
        accounts.value = next
        break
      }
      case 'ranked':
        finalRanking.value = event.ranking
        break
      case 'stopped':
        stopped.value = event
        break
      case 'done':
        state.value = 'done'
        break
    }
  }

  function reset() {
    controller?.abort()
    state.value = 'idle'
    sample.value = null
    repoTotal.value = 0
    unresolved.value = []
    lookupFailed.value = []
    repos.value = []
    scanned.value = 0
    profiles.value = new Map()
    accounts.value = new Map()
    finalRanking.value = null
    stopped.value = null
    failure.value = null
  }

  /** Shows an example scan from `pnpm examples`, ranked as the scan that produced it was. */
  function loadExample(example: DiscoverExample) {
    reset()
    sample.value = example.slug
    state.value = 'done'
    repoTotal.value = example.repoTotal
    scanned.value = example.repoTotal
    unresolved.value = [...example.unresolved]
    finalRanking.value = example.ranking
  }

  async function start(packages: ParsedPackage[]) {
    reset()
    const current = new AbortController()
    controller = current
    state.value = 'scanning'

    try {
      // The scan streams, so a refresh inside it could not reach the browser: refresh first.
      await refreshIfExpiring()
      // A scan started while the refresh was in flight has taken over, and owns the state now.
      if (current.signal.aborted) {
        return
      }
      const response = await fetch('/api/discover', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'accept': 'application/x-ndjson' },
        body: JSON.stringify({ packages }),
        signal: current.signal,
      })
      if (!response.ok || !response.body) {
        const body = await response.json().catch(() => null) as { message?: string } | null
        throw new Error(body?.message || 'The scan could not start.')
      }
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
      let buffer = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) {
          break
        }
        buffer += value
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''
        for (const line of lines) {
          if (line.trim()) {
            apply(JSON.parse(line) as DiscoverEvent)
          }
        }
      }
      if (state.value === 'scanning') {
        state.value = 'done'
      }
    }
    catch (error) {
      if ((error as Error).name === 'AbortError') {
        return
      }
      failure.value = (error as Error).message
      state.value = 'failed'
    }
  }

  onScopeDispose(() => controller?.abort())

  return { state, sample, repoTotal, scanned, unresolved, lookupFailed, repos, profiles, stopped, failure, ranking, start, loadExample, reset }
}
