const STORAGE_KEY = 'merrychristmas:motion'

/**
 * Whether ambient motion (snow, twinkling) plays. It starts paused when the
 * visitor prefers reduced motion, and a choice made with the pause control is
 * remembered on this device. The server always renders the paused state.
 */
export function useTreeMotion() {
  const playing = useState('tree-motion-playing', () => false)
  const initialised = useState('tree-motion-initialised', () => false)

  onMounted(() => {
    if (initialised.value) return
    initialised.value = true
    const stored = localStorage.getItem(STORAGE_KEY)
    playing.value = stored ? stored === 'on' : !matchMedia('(prefers-reduced-motion: reduce)').matches
  })

  function setPlaying(value: boolean) {
    playing.value = value
    localStorage.setItem(STORAGE_KEY, value ? 'on' : 'off')
  }

  return { playing: readonly(playing), setPlaying, toggle: () => setPlaying(!playing.value) }
}
