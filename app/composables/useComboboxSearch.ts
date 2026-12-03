import type { ComputedRef, Ref, ShallowRef } from 'vue'

export interface SettledSearch<T> {
  /** What was searched. */
  value: string
  results: T[]
  /** What a failed search says, or an empty string. */
  error: string
}

export interface ComboboxSearchOptions<T> {
  /** The element the field and its list sit in: a press outside it closes the list. */
  root: Readonly<ShallowRef<HTMLElement | null>>
  /** The text to search, as the field holds it. */
  query: () => string
  /** How many options are on offer, which decides whether the list is open. Defaults to the results. */
  count?: () => number
  search: (value: string, signal: AbortSignal) => Promise<T[]>
  /** The words a screen reader hears once a search settles. */
  announce: (settled: SettledSearch<T>) => string
  /** What to say when a search fails without a message of its own. */
  errorFallback: string
  /** Keeps each query's results, so typing back over one asks GitHub only once. */
  cache?: boolean
  /** What is wrong with the text itself, or an empty string. While it is set, nothing is searched. */
  problem?: (value: string) => string
  /** Called with the results of every settled search, read from the cache or not. */
  settled?: (results: T[]) => void
  minLength?: number
  delayMs?: number
}

export interface ComboboxSearch<T> {
  inputId: string
  listboxId: string
  statusId: string
  errorId: string
  optionId: (index: number) => string
  open: Ref<boolean>
  activeIndex: Ref<number>
  shown: ComputedRef<boolean>
  results: ShallowRef<T[]>
  loading: Ref<boolean>
  searchError: Ref<string>
  announcement: Ref<string>
  markChoosing: (value: string) => void
  move: (delta: number) => void
  navigate: (event: KeyboardEvent) => boolean
  onFocusOut: (event: FocusEvent) => void
}

/**
 * The search behind a combobox: one debounced request at a time with the last answer winning, the
 * keys that move through the list, closing on a press outside, and one announcement per search
 * that settles rather than one per keystroke.
 */
export function useComboboxSearch<T>(options: ComboboxSearchOptions<T>): ComboboxSearch<T> {
  const minLength = options.minLength ?? 2
  const delayMs = options.delayMs ?? 250
  const id = useId()
  const open = ref(false)
  const activeIndex = ref(-1)
  const results = shallowRef<T[]>([])
  const count = options.count ?? (() => results.value.length)
  const loading = ref(false)
  const searchError = ref('')
  const announcement = ref('')
  const seen = new Map<string, T[]>()
  let controller: AbortController | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let sequence = 0
  let choosing = false

  const shown = computed(() => open.value && count() > 0)

  function optionId(index: number) {
    return `${id}-option-${index}`
  }

  function cancel() {
    clearTimeout(timer)
    timer = undefined
    controller?.abort()
    controller = undefined
    sequence++
  }

  async function run(value: string) {
    const current = ++sequence
    controller = new AbortController()
    let found: T[] = []
    let error = ''
    try {
      found = await options.search(value, controller.signal)
    }
    catch (caught) {
      if (current !== sequence || (caught as Error).name === 'AbortError') {
        return
      }
      error = useAccountErrorMessage(caught, options.errorFallback)
    }
    if (current !== sequence) {
      return
    }
    loading.value = false
    results.value = found
    searchError.value = error
    if (options.cache && !error) {
      seen.set(value.toLowerCase(), found)
    }
    options.settled?.(found)
    announcement.value = options.announce({ value, results: found, error })
  }

  watch(options.query, (value) => {
    cancel()
    searchError.value = ''
    announcement.value = ''
    loading.value = false
    activeIndex.value = -1
    if (choosing) {
      choosing = false
      return
    }
    const problem = options.problem?.(value) ?? ''
    if (problem) {
      results.value = []
      searchError.value = problem
      announcement.value = options.announce({ value, results: [], error: problem })
      return
    }
    const cached = options.cache ? seen.get(value.toLowerCase()) : undefined
    if (cached) {
      results.value = cached
      options.settled?.(cached)
      timer = setTimeout(() => {
        announcement.value = options.announce({ value, results: cached, error: '' })
      }, delayMs)
      return
    }
    results.value = []
    if (value.length < minLength) {
      return
    }
    loading.value = true
    timer = setTimeout(() => void run(value), delayMs)
  })

  watch(activeIndex, async (index) => {
    if (index < 0) {
      return
    }
    await nextTick()
    document.getElementById(optionId(index))?.scrollIntoView({ block: 'nearest' })
  })

  /** Marks the next change of the text as the visitor picking an option, so it is not searched. */
  function markChoosing(value: string) {
    choosing = value !== options.query()
  }

  function move(delta: number) {
    const total = count()
    if (total === 0) {
      return
    }
    open.value = true
    activeIndex.value = activeIndex.value < 0
      ? (delta > 0 ? 0 : total - 1)
      : (activeIndex.value + delta + total) % total
  }

  /** The keys that only move through the list. Returns whether the key was one of them. */
  function navigate(event: KeyboardEvent): boolean {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      move(1)
      return true
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      move(-1)
      return true
    }
    if (event.key === 'Home' && activeIndex.value >= 0) {
      event.preventDefault()
      activeIndex.value = 0
      return true
    }
    if (event.key === 'End' && activeIndex.value >= 0) {
      event.preventDefault()
      activeIndex.value = count() - 1
      return true
    }
    if (event.key === 'Escape' && open.value) {
      event.preventDefault()
      open.value = false
      activeIndex.value = -1
      return true
    }
    return false
  }

  function onPointerDown(event: PointerEvent) {
    if (!options.root.value?.contains(event.target as Node)) {
      open.value = false
    }
  }

  function onFocusOut(event: FocusEvent) {
    const next = event.relatedTarget
    if (next instanceof Node && options.root.value?.contains(next)) {
      return
    }
    open.value = false
  }

  onMounted(() => document.addEventListener('pointerdown', onPointerDown, { capture: true }))
  onBeforeUnmount(() => document.removeEventListener('pointerdown', onPointerDown, { capture: true }))
  onScopeDispose(cancel)

  return {
    inputId: `${id}-input`,
    listboxId: `${id}-options`,
    statusId: `${id}-status`,
    errorId: `${id}-error`,
    optionId,
    open,
    activeIndex,
    shown,
    results,
    loading,
    searchError,
    announcement,
    markChoosing,
    move,
    navigate,
    onFocusOut,
  }
}
