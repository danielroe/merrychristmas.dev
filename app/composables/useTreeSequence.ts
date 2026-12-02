/**
 * An ordered list of gift IDs that the tree lets a visitor step through from
 * a gift's tag and jump to with "Find mine". Shared by every caller.
 */
export function useTreeSequence() {
  const ids = useState<string[]>('tree-sequence', () => [])
  return {
    /** The gift IDs, in the order they are stepped through. */
    ids: computed(() => ids.value),
    set(list: string[]) {
      ids.value = [...list]
    },
    clear() {
      ids.value = []
    },
  }
}
