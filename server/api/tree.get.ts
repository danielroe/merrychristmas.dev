import { createHash } from 'node:crypto'
import { defineHandler } from 'nuxt/server'
import { useDatabase } from '../utils/database'
import { getTreeSnapshot } from '../utils/gifts'

/** Shared caches may keep the tree for 15 seconds, browsers revalidate every time, and nothing is served stale. */
const TREE_CACHE_CONTROL = 'public, max-age=0, must-revalidate, s-maxage=15'

function matches(header: string | null, etag: string): boolean {
  if (!header) {
    return false
  }
  return header.split(',').some((tag) => {
    const value = tag.trim()
    return value === '*' || value.replace(/^W\//, '') === etag
  })
}

/** The tree, with an `ETag`, so a refresh that finds nothing new is a `304` with no body. */
export default defineHandler(async (event) => {
  const body = JSON.stringify(await getTreeSnapshot(await useDatabase()))
  const etag = `"${createHash('sha256').update(body).digest('base64url').slice(0, 32)}"`
  const headers = { 'cache-control': TREE_CACHE_CONTROL, 'etag': etag }
  if (matches(event.req.headers.get('if-none-match'), etag)) {
    return new Response(null, { status: 304, headers })
  }
  return new Response(body, { headers: { ...headers, 'content-type': 'application/json; charset=utf-8' } })
})
