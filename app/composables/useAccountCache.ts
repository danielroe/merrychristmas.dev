import type { User } from '#auth-utils'

const ACCOUNT_KEY = 'mc:account'
const LOGIN = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i
const AVATAR = /^https:\/\/avatars\.githubusercontent\.com\/[^\s"'<>]+$/

/** The signed-in account as the last visit saw it. Nothing else about the session is kept. */
export interface CachedAccount {
  id: number
  login: string
  avatarUrl: string
}

function isAccount(value: unknown): value is CachedAccount {
  if (!value || typeof value !== 'object') return false
  const account = value as Record<string, unknown>
  return typeof account.id === 'number' && Number.isSafeInteger(account.id) && account.id > 0
    && typeof account.login === 'string' && LOGIN.test(account.login)
    && typeof account.avatarUrl === 'string' && AVATAR.test(account.avatarUrl)
}

/** The account a prerendered page shows until the session arrives, shared by the shell and the cache plugin. */
export function useRememberedAccount() {
  return useState<CachedAccount | null>('remembered-account', () => null)
}

/** The account the last visit left in this browser, for a prerendered page to show before the session loads. */
export function cachedAccount(): CachedAccount | null {
  if (import.meta.server) return null
  try {
    const stored = JSON.parse(localStorage.getItem(ACCOUNT_KEY) ?? 'null') as unknown
    return isAccount(stored) ? stored : null
  }
  catch {
    return null
  }
}

/** Remembers the signed-in account, and only the three fields the page shows. */
export function rememberAccount(user: User) {
  if (import.meta.server) return
  const account = { id: user.id, login: user.login, avatarUrl: user.avatarUrl }
  if (!isAccount(account)) return
  try {
    localStorage.setItem(ACCOUNT_KEY, JSON.stringify(account))
  }
  catch {
    // Storage that is full or blocked leaves the page as it is.
  }
}

/** Removes the remembered account, when the session is signed out or the visitor signs out. */
export function forgetAccount() {
  if (import.meta.server) return
  try {
    localStorage.removeItem(ACCOUNT_KEY)
  }
  catch {
    // Nothing to remove if storage is blocked.
  }
}
