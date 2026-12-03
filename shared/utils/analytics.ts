const GIFT_PAGE_RE = /^\/gift\//i
const FROM_PAGE_RE = /^\/+from\//i
/** A run as long as a gift ID, wherever it sits in a path. */
const GIFT_ID_RUN_RE = /[0-9a-f]{20}/i
/** How many layers of percent-encoding a path is decoded through before it is given up on. */
const MAX_DECODES = 4

/** The path with every layer of percent-encoding removed, or null when that does not settle. */
function decodedPath(pathname: string): string | null {
  let path = pathname
  for (let i = 0; i < MAX_DECODES; i++) {
    const next = decodeURIComponent(path)
    if (next === path) return path
    path = next
  }
  return null
}

/**
 * A Vercel Web Analytics event as it is reported: a page view of the page's path, without its
 * query or fragment, and with every gift page, and any path that could carry a gift ID, reported
 * as `/gift/[id]`, and every sender's presents page reported as `/from/[login]`. Every other
 * event, and any URL that cannot be read, is dropped.
 */
export function toAnonymousPageview<T extends { type: string, url: string }>(event: T): T | null {
  if (event.type !== 'pageview') {
    return null
  }
  try {
    const url = new URL(event.url)
    const decoded = decodedPath(url.pathname)
    if (decoded === null) return null
    const path = FROM_PAGE_RE.test(decoded) ? '/from/[login]' : GIFT_PAGE_RE.test(decoded) || GIFT_ID_RUN_RE.test(decoded) ? '/gift/[id]' : url.pathname
    return { ...event, url: `${url.origin}${path}` }
  }
  catch {
    return null
  }
}
