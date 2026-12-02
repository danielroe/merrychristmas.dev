type FocusHandler = (id: string) => boolean | Promise<boolean>

let handler: FocusHandler | null = null

/**
 * Centres and highlights a gift on the tree. On the tree page this moves the
 * canvas; anywhere else it navigates to `/?gift=<id>`. Resolves to `false`
 * when the gift is not on the tree.
 */
export function useTreeFocus() {
  async function focusGift(id: string): Promise<boolean> {
    if (handler) return handler(id)
    await navigateTo({ path: '/', query: { gift: id } })
    return true
  }

  /** Used by the tree canvas to take over focus requests while it is mounted. */
  function registerTreeFocus(next: FocusHandler) {
    if (import.meta.server) return
    handler = next
    onBeforeUnmount(() => {
      if (handler === next) handler = null
    })
  }

  return { focusGift, registerTreeFocus }
}
