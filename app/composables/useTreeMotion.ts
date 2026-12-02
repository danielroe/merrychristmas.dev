const STORAGE_KEY = 'merrychristmas:motion'
const REDUCED = '(prefers-reduced-motion: reduce)'

/** The choice made with the pause control on this device, or null when there is none or storage is blocked. */
function storedChoice(): boolean | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    return stored === 'on' ? true : stored === 'off' ? false : null
  }
  catch {
    return null
  }
}

function storeChoice(playing: boolean) {
  try {
    localStorage.setItem(STORAGE_KEY, playing ? 'on' : 'off')
  }
  catch {
    // The choice still holds until the page is reloaded.
  }
}

/**
 * Whether ambient motion (snow, twinkling) plays. Until the visitor makes a choice with the pause
 * control, it follows their reduced-motion setting, including changes while the page is open. A
 * choice is remembered on this device. The server always renders the paused state.
 */
export function useTreeMotion() {
  const playing = useState('tree-motion-playing', () => false)
  const initialised = useState('tree-motion-initialised', () => false)
  const chosen = useState('tree-motion-chosen', () => false)
  let query: MediaQueryList | undefined

  function follow() {
    if (!chosen.value && query) playing.value = !query.matches
  }

  onMounted(() => {
    query = matchMedia(REDUCED)
    query.addEventListener('change', follow)
    if (initialised.value) return
    initialised.value = true
    const stored = storedChoice()
    chosen.value = stored !== null
    playing.value = stored ?? !query.matches
  })

  onBeforeUnmount(() => query?.removeEventListener('change', follow))

  function setPlaying(value: boolean) {
    playing.value = value
    chosen.value = true
    storeChoice(value)
  }

  return { playing: readonly(playing), setPlaying, toggle: () => setPlaying(!playing.value) }
}
