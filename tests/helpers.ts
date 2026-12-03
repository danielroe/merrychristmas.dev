import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { APIRequestContext } from '@playwright/test'
import type { Gift, GiftPage, TreeSnapshot } from '../shared/types/gift'
import { rootDir, serverOptions } from './support/server'

export { expect, test } from '@nuxt/test-utils/playwright'
export { rootDir }

/**
 * Builds the app in a child process, with the build files under `node_modules/.cache` so the
 * prerender's server bundle can resolve the project's dependencies, and the output in `<dir>/output`.
 * The script is a file because a prerender starts a worker that inherits the parent's exec arguments.
 */
export async function buildApp(dir: string, env: Record<string, string | undefined>, overrides: Record<string, unknown> = {}) {
  mkdirSync(dir, { recursive: true })
  const buildDir = mkdtempSync(join(rootDir, 'node_modules/.cache/test-build-'))
  const script = join(dir, 'build.mjs')
  writeFileSync(script, `
    import { createRequire } from 'node:module'
    const require = createRequire(${JSON.stringify(join(rootDir, 'package.json'))})
    const { loadNuxt, buildNuxt } = await import(require.resolve('nuxt/kit'))
    const nuxt = await loadNuxt({ cwd: ${JSON.stringify(rootDir)}, dev: false, overrides: { buildDir: ${JSON.stringify(buildDir)}, nitro: { output: { dir: ${JSON.stringify(join(dir, 'output'))} } }, ...${JSON.stringify(overrides)} } })
    await buildNuxt(nuxt)
    await nuxt.close()
  `)
  try {
    await promisify(execFile)(process.execPath, [script], {
      cwd: rootDir,
      env: { ...process.env, ...env, NODE_ENV: 'production' },
      maxBuffer: 64 * 1024 * 1024,
    })
  }
  finally {
    rmSync(buildDir, { recursive: true, force: true })
  }
}

/** The route rules Nuxt configures for this checkout in a child process, so one test's environment cannot leak into another's. An `undefined` value removes that variable from the child's environment. */
export async function configuredRouteRules(dir: string, env: Record<string, string | undefined>) {
  mkdirSync(dir, { recursive: true })
  const buildDir = mkdtempSync(join(rootDir, 'node_modules/.cache/test-config-'))
  const script = join(dir, 'config.mjs')
  writeFileSync(script, `
    import { createRequire } from 'node:module'
    const require = createRequire(${JSON.stringify(join(rootDir, 'package.json'))})
    const { loadNuxt } = await import(require.resolve('nuxt/kit'))
    const nuxt = await loadNuxt({ cwd: ${JSON.stringify(rootDir)}, dev: false, overrides: { buildDir: ${JSON.stringify(buildDir)} } })
    console.log(JSON.stringify(nuxt.options.nitro?.routeRules ?? null))
    await nuxt.close()
  `)
  try {
    const childEnv = Object.fromEntries(
      Object.entries({ ...process.env, ...env }).filter(([, value]) => value !== undefined),
    )
    const { stdout } = await promisify(execFile)(process.execPath, [script], { cwd: rootDir, env: childEnv })
    return JSON.parse(stdout.trim().split('\n').at(-1)!) as Record<string, unknown> | null
  }
  finally {
    rmSync(buildDir, { recursive: true, force: true })
  }
}

/** A development server whose gift API is the fixture dataset of the given size. */
export function fixtureServer(size = 'small') {
  return serverOptions({
    NUXT_FIXTURES: '1',
    NUXT_PUBLIC_GIFTS_API_BASE: `/_fixtures/api/${size}`,
  })
}

export async function fixtureGifts(request: APIRequestContext, size = 'small'): Promise<Gift[]> {
  const page = await request.get(`/_fixtures/api/${size}/gifts?limit=100`)
  return (await page.json() as GiftPage).items
}

export async function fixtureTree(request: APIRequestContext, size = 'small'): Promise<TreeSnapshot> {
  return await (await request.get(`/_fixtures/api/${size}/tree`)).json() as TreeSnapshot
}

/** Every login the fixtures can produce, to prove that a page shows none of them. */
export async function fixtureLogins(request: APIRequestContext, size = 'small'): Promise<string[]> {
  const logins = new Set<string>()
  let cursor: string | null = null
  do {
    const response = await request.get(`/_fixtures/api/${size}/gifts?limit=100${cursor ? `&cursor=${cursor}` : ''}`)
    const page = await response.json() as GiftPage
    for (const gift of page.items) {
      if (gift.anonymous) continue
      logins.add(gift.to.login)
      logins.add(gift.from.login)
    }
    cursor = page.nextCursor
  } while (cursor)
  return [...logins]
}
