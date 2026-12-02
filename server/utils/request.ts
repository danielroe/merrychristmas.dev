import { createError, getRouterParam } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
import { isGitHubLogin, isGitHubRepoName } from '../../shared/utils/account/validation'

/** Reads a JSON body of at most `maxBytes`, whatever `Content-Length` claims. */
export async function readJsonBody(event: Pick<RequestEvent, 'req'>, maxBytes: number): Promise<unknown> {
  const declared = Number(event.req.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw createError({ status: 413, message: 'The request body is too large.' })
  }
  const reader = event.req.body?.getReader()
  if (!reader) {
    return undefined
  }
  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel()
      throw createError({ status: 413, message: 'The request body is too large.' })
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  const text = new TextDecoder().decode(bytes)
  if (!text.trim()) {
    return undefined
  }
  try {
    return JSON.parse(text)
  }
  catch {
    throw createError({ status: 400, message: 'The request body is not valid JSON.' })
  }
}

/** The `owner` and `name` route parameters, validated as a GitHub repository. */
export function repoParams(event: Pick<RequestEvent, 'context'>): { owner: string, name: string } {
  const owner = getRouterParam(event, 'owner', { decode: true })
  const name = getRouterParam(event, 'name', { decode: true })
  if (!isGitHubLogin(owner) || !isGitHubRepoName(name)) {
    throw createError({ status: 400, message: 'That is not a GitHub repository name.' })
  }
  return { owner, name }
}

export function noStore(event: Pick<RequestEvent, 'res'>) {
  event.res.headers.set('cache-control', 'private, no-store')
}
