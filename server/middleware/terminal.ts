import { defineHandler, getRequestURL } from 'nuxt/server'
import { renderTreeForTerminal } from '../../shared/utils/art/terminal'
import { useDatabase } from '../utils/database'
import { getTreeSnapshot } from '../utils/gifts'
import { isCommandLineClient, TERMINAL_VARY } from '../utils/terminal'

const RENDER_LIFETIME_MS = 15_000

const rendered = new Map<boolean, { text: string, expiresAt: number }>()

async function terminalTree(colour: boolean): Promise<string> {
  const cached = rendered.get(colour)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.text
  }
  const snapshot = await getTreeSnapshot(await useDatabase())
  const text = `${renderTreeForTerminal(snapshot, { colour })}\n`
  rendered.set(colour, { text, expiresAt: Date.now() + RENDER_LIFETIME_MS })
  return text
}

/** `curl merrychristmas.dev` gets the tree as text, and `?plain` drops the colour codes. */
export default defineHandler(async (event) => {
  const method = event.req.method
  if (method !== 'GET' && method !== 'HEAD') {
    return
  }
  const url = getRequestURL(event)
  if (url.pathname !== '/') {
    return
  }
  event.res.headers.append('vary', TERMINAL_VARY)
  event.res.headers.set('cache-control', 'private, no-store')
  if (!isCommandLineClient(event.req.headers)) {
    return
  }
  const text = await terminalTree(!url.searchParams.has('plain'))
  event.res.headers.set('content-type', 'text/plain; charset=utf-8')
  return text
})
