import type { Ref } from 'vue'
import { firstPageOf } from '#shared/utils/discovery/examples'
import type { DiscoverExample, DiscoverExampleSummary } from '#shared/utils/discovery/examples'

/**
 * Reads the sample scans: the list a visitor who has not signed in chooses from, and the scan the
 * address names. The list, and the first page of the scan, are read while the page renders, so both
 * are in the first paint; `loadFull` reads the rest of the scan once the page is up.
 */
export function useDiscoverExamples(options: { slug: Ref<string>, signedOut: () => boolean, firstPage: number }) {
  const requested = useFetch<DiscoverExampleSummary[]>('/api/discover/examples', {
    key: 'discover-examples',
    immediate: options.signedOut(),
    default: () => [],
  })

  /** The whole sample once it has been read on this instance, so asking for it again costs nothing. */
  const whole = shallowRef<DiscoverExample | null>(null)

  function read(slug: string): Promise<DiscoverExample> {
    return $fetch<DiscoverExample>(`/api/discover/examples/${encodeURIComponent(slug)}`)
  }

  const requestedExample = useAsyncData(
    'discover-example',
    async (): Promise<DiscoverExample | null> => {
      const slug = options.slug.value
      if (!slug) {
        return null
      }
      const example = await read(slug)
      whole.value = example
      return firstPageOf(example, options.firstPage)
    },
    { watch: [options.slug], default: () => null },
  )

  /** The whole sample, of which the payload carries only the first page. */
  async function loadFull(): Promise<DiscoverExample | null> {
    const slug = options.slug.value
    if (!slug) {
      return null
    }
    if (whole.value?.slug !== slug) {
      whole.value = await read(slug)
    }
    return whole.value
  }

  return {
    list: requested.data,
    listPending: computed(() => requested.status.value === 'pending'),
    listError: computed(() => requested.error.value ? 'The sample scans could not be loaded.' : ''),
    example: requestedExample.data,
    exampleError: computed(() => requestedExample.error.value ? 'That sample scan could not be loaded.' : ''),
    /** Settles once both reads have finished, so a page can render them rather than fill them in later. */
    ready: Promise.all([requested, requestedExample]),
    loadFull,
  }
}
