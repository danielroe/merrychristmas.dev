import { defineHandler, getRequestURL } from 'nuxt/server'

/** Pages carry the signed-in account in the header and the payload, so no shared cache may keep them. */
export default defineHandler((event) => {
  if (event.req.method !== 'GET' && event.req.method !== 'HEAD') {
    return
  }
  const { pathname } = getRequestURL(event)
  if (pathname.startsWith('/_') || pathname.startsWith('/api/') || /\.[a-z0-9]+$/i.test(pathname)) {
    return
  }
  event.res.headers.set('cache-control', 'private, no-store')
})
