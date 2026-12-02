import type { RankedPerson, RankedProject, SponsorProfile } from '#shared/utils/discovery/types'

export interface ListedPerson {
  person: RankedPerson
  /** Whether the person's Sponsors listing is still being looked up. */
  listingPending: boolean
}

interface ScanSource {
  ranking: Ref<{ people: RankedPerson[], projects: RankedProject[] }>
  profiles: Ref<ReadonlyMap<number, SponsorProfile>>
  state: Ref<'idle' | 'scanning' | 'done' | 'failed'>
}

/**
 * The people a scan has found, in a list that only grows at the end while the scan runs: each
 * person is added the first time they qualify, and keeps the details they had then, except for
 * their account ID, whether they have a Sponsors listing and whether they take gifts. `settle()` replaces it with the final ranking.
 */
export function useDiscoverList(scan: ScanSource) {
  const order = shallowRef<string[]>([])
  const snapshots = new Map<string, RankedPerson>()
  const settled = ref(false)

  watch(() => scan.state.value, (state, previous) => {
    if (state === 'scanning' && previous !== 'scanning') {
      snapshots.clear()
      order.value = []
      settled.value = false
    }
  })

  watch(() => scan.ranking.value, (ranking) => {
    if (settled.value || scan.state.value === 'idle') {
      return
    }
    const added: string[] = []
    for (const person of ranking.people) {
      const key = person.login.toLowerCase()
      if (person.listed && !snapshots.has(key)) {
        snapshots.set(key, person)
        added.push(key)
      }
    }
    if (added.length > 0) {
      order.value = [...order.value, ...added]
    }
  })

  const people = computed<ListedPerson[]>(() => {
    if (settled.value) {
      return scan.ranking.value.people.filter(p => p.listed).map(person => ({ person, listingPending: false }))
    }
    const live = new Map(scan.ranking.value.people.map(p => [p.login.toLowerCase(), p]))
    return order.value.map((key) => {
      const snapshot = snapshots.get(key)!
      const current = live.get(key)
      const id = current?.id ?? snapshot.id
      return {
        person: {
          ...snapshot,
          id,
          hasSponsorsListing: current?.hasSponsorsListing ?? snapshot.hasSponsorsListing,
          ...(snapshot.acceptsGifts === false || current?.acceptsGifts === false ? { acceptsGifts: false as const } : {}),
        },
        listingPending: id === null || !scan.profiles.value.has(id),
      }
    })
  })

  const projects = computed(() => settled.value ? scan.ranking.value.projects : [])

  return {
    people,
    projects,
    settled: readonly(settled),
    settle() {
      settled.value = true
    },
  }
}
