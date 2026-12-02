const X_HANDLE = /^\w{1,15}$/
const DOMAIN_LABEL = /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/
/** Top-level domains a Bluesky handle may not use. */
const RESERVED_TLDS = new Set(['alt', 'arpa', 'example', 'internal', 'invalid', 'local', 'localhost', 'onion'])

/** An X handle: 1 to 15 letters, digits or underscores, without the leading `@`. */
export function isXHandle(value: unknown): value is string {
  return typeof value === 'string' && X_HANDLE.test(value)
}

/** A Bluesky handle: a lowercase domain name of at least two labels, without the leading `@`. */
export function isBlueskyHandle(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 253 || value !== value.toLowerCase()) {
    return false
  }
  const labels = value.split('.')
  const tld = labels.at(-1)!
  return labels.length >= 2
    && labels.every(label => DOMAIN_LABEL.test(label))
    && !/^\d/.test(tld)
    && !RESERVED_TLDS.has(tld)
}

function profilePath(url: string, hosts: string[]): string[] | null {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:' || !hosts.includes(parsed.hostname) || parsed.username || parsed.password || parsed.search || parsed.hash) {
      return null
    }
    return parsed.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  }
  catch {
    return null
  }
}

/** The Bluesky handle in a `https://bsky.app/profile/<handle>` link, if it is one. */
export function blueskyHandleFromUrl(url: string): string | null {
  const path = profilePath(url, ['bsky.app'])
  const handle = path?.length === 2 && path[0] === 'profile' ? path[1]!.toLowerCase() : null
  return isBlueskyHandle(handle) ? handle : null
}

/** The X handle in a `https://x.com/<handle>` or `https://twitter.com/<handle>` link, if it is one. */
export function xHandleFromUrl(url: string): string | null {
  const path = profilePath(url, ['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com'])
  const handle = path?.length === 1 ? path[0]! : null
  return isXHandle(handle) ? handle : null
}

export interface SocialProfile {
  twitterUsername?: unknown
  socialAccounts?: { nodes?: unknown } | null
}

/**
 * The Bluesky and X handles a public GitHub profile lists. Bluesky comes from a `BLUESKY` social
 * account. X comes from `twitterUsername`, or else a `TWITTER` social account. Anything that is
 * not a valid handle is dropped.
 */
export function handlesFromProfile(profile: SocialProfile): { bluesky: string | null, x: string | null } {
  const nodes = Array.isArray(profile.socialAccounts?.nodes) ? profile.socialAccounts.nodes as unknown[] : []
  const accounts = nodes.filter((node): node is { provider: string, url: string } =>
    typeof node === 'object' && node !== null && typeof (node as { provider?: unknown }).provider === 'string' && typeof (node as { url?: unknown }).url === 'string')
  const bluesky = accounts.filter(a => a.provider === 'BLUESKY').map(a => blueskyHandleFromUrl(a.url)).find(Boolean) ?? null
  const username = typeof profile.twitterUsername === 'string' ? profile.twitterUsername.replace(/^@/, '') : null
  const x = (isXHandle(username) ? username : null)
    ?? accounts.filter(a => a.provider === 'TWITTER').map(a => xHandleFromUrl(a.url)).find(Boolean)
    ?? null
  return { bluesky, x }
}
