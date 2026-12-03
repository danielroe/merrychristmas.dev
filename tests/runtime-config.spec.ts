import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { vercelDir } from './support/server'

const APP_SECRET = 'visible-app-secret-value-0123456789abcdef'
const CLIENT_SECRET = 'visible-oauth-client-secret-value'

test.describe.configure({ mode: 'serial' })

/** Starts the built server, and resolves with its exit code and output once it exits or prints that it listens. */
function start(env: Record<string, string>) {
  const server = spawn(process.execPath, [join(vercelDir, 'output/server/index.mjs')], {
    env: {
      PATH: process.env.PATH,
      HOST: '127.0.0.1',
      PORT: '0',
      NUXT_APP_SECRET: APP_SECRET,
      NUXT_OAUTH_GITHUB_CLIENT_ID: 'visible-client-id',
      NUXT_OAUTH_GITHUB_CLIENT_SECRET: CLIENT_SECRET,
      ...env,
    },
  })
  let output = ''
  return new Promise<{ code: number | null, output: string }>((resolve) => {
    const timer = setTimeout(() => server.kill(), 20_000)
    const read = (chunk: Buffer) => {
      output += chunk
      if (output.includes('Listening on')) server.kill()
    }
    server.stdout.on('data', read)
    server.stderr.on('data', read)
    server.on('exit', (code) => {
      clearTimeout(timer)
      resolve({ code, output })
    })
  })
}

test('a server built for Vercel starts with the gift ID secret', async () => {
  const { output } = await start({ NUXT_GIFT_ID_SECRET: 'a-gift-id-secret-that-is-long-enough-0123' })
  expect(output).toContain('Listening on')
})

test('a server built for Vercel refuses to start without the gift ID secret, naming the variable and no value', async () => {
  const { code, output } = await start({})

  expect(code).not.toBe(0)
  expect(code).not.toBeNull()
  expect(output).toContain('`NUXT_GIFT_ID_SECRET`')
  expect(output).not.toContain('Listening on')
  for (const value of [APP_SECRET, CLIENT_SECRET, 'visible-client-id']) {
    expect(output).not.toContain(value)
  }
})
