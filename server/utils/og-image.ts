import { GIFT_ID_PATTERN } from '../../shared/types/gift'
import { isGitHubLogin } from '../../shared/utils/account/validation'
import type { ResultCard } from '../../shared/utils/result-card'
import { RESULT_CARD_TOKEN } from '../../shared/utils/result-card'

const OG_IMAGE_PATH = /^\/_og\/[ds]\/([^/]+)\.png$/
/**
 * A prerendered image whose options `nuxt-og-image` names by their hash instead of encoding into
 * the path. Those options come from the prerender cache, and the module refuses hash URLs outside
 * a prerender, so no gift image can render from one at runtime.
 */
const OG_IMAGE_HASH_PATH = /^\/_og\/s\/o_[a-z0-9]+\.[a-z0-9]+$/i
/** The separators `nuxt-og-image` reads a segment with: a comma before each key, and its first single underscore. */
const ENCODED_COMMA = /%2c/gi
const PARAM_SEPARATOR = /,(?=\w+_)/
const KEY_SEPARATOR = /(^|[^_])_(?!_)/
/** A value's own underscores, which `nuxt-og-image` escapes by doubling. */
const ESCAPED_UNDERSCORE = /__/g
const KEY_ALIASES: Record<string, string> = { c: 'component' }
/** Image components that show no gift or person. */
const UNGATED_COMPONENTS = new Set(['Home'])
const RESULT_COMPONENT = 'Result'

/** What a share image shows: one gift by its ID, one recipient's page by login, the open presents of one sender by login, or a scan card by its signed token. */
export type OgImageSubject = { gift: string } | { sender: string } | { person: string } | { card: string }

/**
 * The parameters a share image URL names. `undefined` when the URL is outside `/_og/` or is a
 * prerendered image, and `null` for any other URL under `/_og/` that this function cannot read.
 */
function imageParams(pathname: string): Map<string, string> | null | undefined {
  if (!pathname.startsWith('/_og/')) {
    return undefined
  }
  if (OG_IMAGE_HASH_PATH.test(pathname)) {
    return undefined
  }
  const match = OG_IMAGE_PATH.exec(pathname)
  if (!match) {
    return null
  }
  const params = new Map<string, string>()
  for (const part of match[1]!.replace(ENCODED_COMMA, ',').split(PARAM_SEPARATOR)) {
    const separator = KEY_SEPARATOR.exec(part)
    if (!separator) {
      return null
    }
    const index = separator.index + separator[1]!.length
    const key = part.slice(0, index)
    const name = KEY_ALIASES[key] ?? key
    if (params.has(name)) {
      return null
    }
    try {
      params.set(name, decodeURIComponent(part.slice(index + 1)).replace(ESCAPED_UNDERSCORE, '_'))
    }
    catch {
      return null
    }
  }
  return params.has('props') ? null : params
}

/**
 * What a share image URL is for. `undefined` when the URL is not under `/_og/` or is an image
 * that shows no gift, and `null` for any other URL under `/_og/`, including one this function
 * cannot read.
 */
export function ogImageSubject(pathname: string): OgImageSubject | null | undefined {
  const params = imageParams(pathname)
  if (params === undefined || params === null) {
    return params
  }
  const component = params.get('component')
  if (component !== undefined && UNGATED_COMPONENTS.has(component)) {
    return undefined
  }
  if (component === 'Presents') {
    const login = params.get('login')
    return login !== undefined && isGitHubLogin(login) ? { sender: login } : null
  }
  if (component === 'Person') {
    const login = params.get('login')
    if (params.has('direction') || !isGitHubLogin(login)) {
      return null
    }
    return { person: login }
  }
  if (component === RESULT_COMPONENT) {
    const card = params.get('card')
    return card !== undefined && RESULT_CARD_TOKEN.test(card) ? { card } : null
  }
  if (component !== 'Gift') {
    return null
  }
  const id = params.get('id')
  return id !== undefined && GIFT_ID_PATTERN.test(id) ? { gift: id } : null
}

/**
 * What a card adds to its image's cache key, so an image is rendered again when the people the card
 * lists change, whatever the cache holds under its URL.
 */
export function cardImageKey(card: ResultCard): string {
  return JSON.stringify({ thanked: card.thanked, logins: card.thankedLogins })
}

/**
 * Share images for gifts, people, senders and scan cards are checked against their current state on
 * every request, so a shared cache must revalidate before reusing one.
 */
export const GIFT_IMAGE_CACHE_CONTROL = 'public, no-cache'
