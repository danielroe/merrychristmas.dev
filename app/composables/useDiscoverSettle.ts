/** How long after the last scroll the list is still treated as being read. */
const SCROLL_QUIET_MS = 1000
const RECHECK_MS = 250

/**
 * Calls `settle` once `ready` is true and nobody is using the list: no focus or open ornament
 * form inside it, no dialog open, no pointer over it, no touch in progress and no scroll in the last second.
 */
export function useDiscoverSettle(list: Readonly<Ref<HTMLElement | null | undefined>>, ready: Readonly<Ref<boolean>>, settle: () => void) {
  let pointerInside = false
  let touches = 0
  let lastScroll = -Infinity
  let timer: ReturnType<typeof setTimeout> | undefined

  function inUse(): boolean {
    const element = list.value
    if (!element?.isConnected) {
      return false
    }
    return pointerInside
      || touches > 0
      || performance.now() - lastScroll < SCROLL_QUIET_MS
      || element.contains(document.activeElement)
      || element.querySelector('[aria-expanded="true"]') !== null
      || document.querySelector('dialog[open]') !== null
  }

  function attempt() {
    clearTimeout(timer)
    if (!ready.value) {
      return
    }
    if (inUse()) {
      timer = setTimeout(attempt, RECHECK_MS)
      return
    }
    settle()
  }

  const onPointerOver = (event: PointerEvent) => {
    pointerInside = !!list.value?.contains(event.target as Node)
  }
  const onPointerOut = (event: PointerEvent) => {
    if (!event.relatedTarget) {
      pointerInside = false
    }
  }
  const onTouchStart = (event: TouchEvent) => {
    touches = event.touches.length
  }
  const onTouchEnd = (event: TouchEvent) => {
    touches = event.touches.length
  }
  const onScroll = () => {
    lastScroll = performance.now()
  }

  onMounted(() => {
    document.addEventListener('pointerover', onPointerOver, { passive: true })
    document.addEventListener('pointerout', onPointerOut, { passive: true })
    document.addEventListener('touchstart', onTouchStart, { passive: true })
    document.addEventListener('touchend', onTouchEnd, { passive: true })
    document.addEventListener('touchcancel', onTouchEnd, { passive: true })
    window.addEventListener('scroll', onScroll, { passive: true })
  })
  onBeforeUnmount(() => {
    clearTimeout(timer)
    document.removeEventListener('pointerover', onPointerOver)
    document.removeEventListener('pointerout', onPointerOut)
    document.removeEventListener('touchstart', onTouchStart)
    document.removeEventListener('touchend', onTouchEnd)
    document.removeEventListener('touchcancel', onTouchEnd)
    window.removeEventListener('scroll', onScroll)
  })

  watch(ready, attempt)

  return {
    /** Whether the list is in use now, so a settle would wait. */
    inUse,
  }
}
