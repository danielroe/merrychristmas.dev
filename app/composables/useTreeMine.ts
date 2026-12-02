import type { TreeSnapshot } from '#shared/types/gift'
import type { AccountSponsorship } from '#shared/utils/account/types'
import { withVisitorGifts } from '#shared/utils/art/snapshot'

const GONE_KEY = 'merrychristmas:gone'
/** How long a gift this tab added is drawn while the shared tree does not have it yet. */
const ADDED_MS = 60_000

/**
 * This tab's view of the visitor's own gifts, held at module scope because a browser has one
 * session and one of each of these. A server has several visitors at once, so nothing here may be
 * read or written during SSR: every exported function returns before it is.
 */
const changes = new Set<Promise<unknown>>()
/** Gifts this tab placed or made public, with when the server confirmed each, until the shared tree has them. */
const added = new Map<string, number>()
const gone = shallowRef<ReadonlyMap<string, boolean>>(new Map())
/** The account `gone` was read for, once it has been read. */
let goneAccount: number | null | undefined

function isGoneEntry(entry: unknown): entry is [string, boolean] {
  return Array.isArray(entry) && entry.length === 2 && typeof entry[0] === 'string' && typeof entry[1] === 'boolean'
}

function goneKey(account: number) {
  return `${GONE_KEY}:${account}`
}

/** Removes every stored list of gifts taken off the tree, except the one under `keep`. */
function sweepGone(keep?: string) {
  for (let i = sessionStorage.length - 1; i >= 0; i--) {
    const key = sessionStorage.key(i)
    if (key !== null && key !== keep && (key === GONE_KEY || key.startsWith(`${GONE_KEY}:`))) sessionStorage.removeItem(key)
  }
}

/** The gifts `account` took off the tree in this tab. Nothing stored for any other account is kept. */
function readGone(account: number | null): ReadonlyMap<string, boolean> {
  if (import.meta.server) return gone.value
  if (goneAccount !== account) {
    goneAccount = account
    gone.value = new Map()
    try {
      sweepGone(account === null ? undefined : goneKey(account))
      const stored = account === null ? null : JSON.parse(sessionStorage.getItem(goneKey(account)) ?? '[]') as unknown
      if (Array.isArray(stored)) gone.value = new Map(stored.filter(isGoneEntry))
    }
    catch {
      // An unreadable entry is treated as empty.
    }
  }
  return gone.value
}

/**
 * Tracks a change to the visitor's gifts until the server has answered, so the tree can wait for
 * it before it draws. `addedBy` names the gifts the answer put on the tree, which the tree then
 * draws until the shared tree has them. Returns the same promise.
 */
export function trackTreeChange<T>(change: Promise<T>, addedBy?: (result: T) => readonly string[]): Promise<T> {
  if (import.meta.server) return change
  changes.add(change)
  const forget = () => changes.delete(change)
  change.then((result) => {
    forget()
    for (const id of addedBy?.(result) ?? []) added.set(id, Date.now())
  }, forget)
  return change
}

/**
 * Keeps gifts the visitor removed or switched off the tree they see, for this tab's session, each
 * with whether it is a present counted as new this Christmas.
 */
export function forgetOnTree(account: number | undefined, gifts: readonly (readonly [id: string, isNew: boolean])[]) {
  if (import.meta.server || account === undefined || gifts.length === 0) return
  const next = new Map([...readGone(account), ...gifts])
  gone.value = next
  try {
    sessionStorage.setItem(goneKey(account), JSON.stringify([...next]))
  }
  catch {
    // The tree still leaves them out until the page is reloaded.
  }
}

/** Whether a change to the visitor's gifts is still waiting for the server. */
export function treeChanging(): boolean {
  return import.meta.server ? false : changes.size > 0
}

/** Waits for every tracked change. Resolves to whether there were any. */
async function changesSettled(): Promise<boolean> {
  let waited = false
  while (changes.size > 0) {
    waited = true
    await Promise.allSettled([...changes])
  }
  return waited
}

/**
 * The visitor's own gifts on the tree they see. The shared tree can be a little older than their
 * last change, so `merge` adds the public gifts this tab just placed or made public and leaves out
 * the ones it took off, unless they are public again. The list comes from the account routes and stays in the browser.
 */
export function useTreeMine() {
  const { gifts, status, refresh } = useAccountGifts()
  const { data: sponsorships } = useNuxtData<AccountSponsorship[]>('account-sponsorships')
  const { user } = useUserSession()

  /** Resolves once the visitor's last changes have been answered and their gifts read again. */
  async function settle() {
    if (import.meta.server) return
    if (await changesSettled()) await refresh()
    else if (status.value === 'pending') {
      await new Promise<void>((resolve) => {
        const stop = watch(status, (value) => {
          if (value === 'pending') return
          stop()
          resolve()
        })
      })
    }
  }

  const shown = computed(() => {
    const isNew = new Map((sponsorships.value ?? []).flatMap(s => [[s.id, s.isNew] as const, ...s.giftId ? [[s.giftId, s.isNew] as const] : []]))
    return gifts.value.filter(gift => !gift.pending).map(gift => ({ id: gift.id, kind: gift.kind, isNew: isNew.get(gift.id) }))
  })

  function merge(snapshot: TreeSnapshot): TreeSnapshot {
    if (import.meta.server) return snapshot
    const onTree = new Set([...snapshot.presents, ...snapshot.ornaments])
    const now = Date.now()
    for (const [id, at] of added) {
      if (onTree.has(id) || now - at > ADDED_MS) added.delete(id)
    }
    const own = new Set(shown.value.map(gift => gift.id))
    const takenOff = new Map([...readGone(user.value?.id ?? null)].filter(([id]) => !own.has(id)))
    return withVisitorGifts(snapshot, { shown: shown.value.filter(gift => added.has(gift.id)), gone: takenOff })
  }

  return { settle, merge, ids: computed(() => shown.value.map(gift => gift.id)) }
}
