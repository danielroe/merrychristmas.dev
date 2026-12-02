import { vercelAnalytics } from '#vercel-analytics'
import { toAnonymousPageview } from '#shared/utils/analytics'

declare global {
  interface Window {
    va?: (...args: unknown[]) => void
    vaq?: unknown[][]
  }
}

/** Loads Vercel Web Analytics, which reports each page view through `toAnonymousPageview`. */
export function loadVercelAnalytics() {
  window.va ||= function (...params) {
    (window.vaq ||= []).push(params)
  }
  window.va('beforeSend', toAnonymousPageview)
  useScript({
    'src': vercelAnalytics.scriptSrc ?? '/_vercel/insights/script.js',
    'data-view-endpoint': vercelAnalytics.viewEndpoint,
    'data-event-endpoint': vercelAnalytics.eventEndpoint,
    'data-session-endpoint': vercelAnalytics.sessionEndpoint,
  })
}
