const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

export function isSafeMethod(method: string): boolean {
  return SAFE_METHODS.has(method.toUpperCase())
}

/**
 * Whether a request comes from this site's own pages. Browsers send `Sec-Fetch-Site`; older ones
 * send `Origin` on every non-GET request, which must match the site's scheme, host and port. A
 * request with neither is rejected.
 */
export function isSameOriginRequest(headers: Headers, siteOrigin: string): boolean {
  const site = headers.get('sec-fetch-site')
  if (site !== null) {
    return site === 'same-origin'
  }
  const origin = headers.get('origin')
  if (!origin || origin === 'null') {
    return false
  }
  try {
    return new URL(origin).origin === siteOrigin
  }
  catch {
    return false
  }
}
