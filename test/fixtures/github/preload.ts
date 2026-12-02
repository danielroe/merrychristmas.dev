/**
 * Loaded with `--import` into the browser-test server, so its outbound requests reach the fake
 * GitHub and npm registry instead of the network. The world is read from `FAKE_GITHUB_WORLD` on
 * every request, so a test can change it, and each request is appended to `FAKE_GITHUB_LOG`.
 */
import { appendFileSync, readFileSync } from 'node:fs'
import { createFakeFetch } from './fake-github.ts'

const worldPath = process.env.FAKE_GITHUB_WORLD!
const logPath = process.env.FAKE_GITHUB_LOG!
const realFetch = globalThis.fetch
/** With `DATABASE_URL` set, the domain of its Postgres HTTP endpoint, which stays on the real network. */
const database = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL).hostname.split('.').slice(1).join('.') : null

let current: { source: string, fetch: typeof globalThis.fetch } | undefined

function fakeFetch(): typeof globalThis.fetch {
  const source = readFileSync(worldPath, 'utf8')
  if (current?.source !== source) {
    current = {
      source,
      fetch: createFakeFetch(JSON.parse(source), {
        onRequest: request => appendFileSync(logPath, `${JSON.stringify(request)}\n`),
      }),
    }
  }
  return current.fetch
}

globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  if (url.hostname === '127.0.0.1' || url.hostname === 'localhost' || (database && url.hostname.endsWith(`.${database}`))) {
    return realFetch(input, init)
  }
  return fakeFetch()(input, init)
}
