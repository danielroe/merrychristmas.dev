import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const rootDir = fileURLToPath(new URL('../..', import.meta.url))

/** The app, built once by `tests/support/build.ts`. Every browser test server starts from it. */
export const serverDir = join(rootDir, '.nuxt/test/server')

/** The app built as a Vercel deployment, where the gift ID secret is required. */
export const vercelDir = join(rootDir, '.nuxt/test/vercel')

/** The migrated PGlite directory that the build leaves, and that each server copies. */
export const dataDir = join(rootDir, '.nuxt/test/pglite')

/** The Web Analytics paths baked into the build, which no test reaches the network for. */
export const ANALYTICS = {
  scriptSrc: '/unique-path/script.js',
  viewEndpoint: '/unique-path/view',
  eventEndpoint: '/unique-path/event',
  sessionEndpoint: '/unique-path/session',
}

export const vercelAnalyticsConfig = JSON.stringify({
  analytics: {
    scriptSrc: ANALYTICS.scriptSrc.slice(1),
    viewEndpoint: ANALYTICS.viewEndpoint.slice(1),
    eventEndpoint: ANALYTICS.eventEndpoint.slice(1),
    sessionEndpoint: ANALYTICS.sessionEndpoint,
  },
})

const copies = new Set<string>()

process.on('exit', () => {
  for (const dir of copies) rmSync(dir, { recursive: true, force: true })
})

/** A copy of the migrated database, so that each server starts with one of its own. */
function freshDatabase(): string {
  const dir = mkdtempSync(join(tmpdir(), 'merrychristmas-pg-'))
  try {
    cpSync(dataDir, dir, { recursive: true })
  }
  catch {
    // The setup leaves the migrated directory, which a listing run never reaches; a server
    // started without it migrates a database of its own.
  }
  copies.add(dir)
  return dir
}

/**
 * Options for the `nuxt` fixture: a server process of its own, with its own environment, over the
 * build that the setup made and a copy of its migrated database.
 */
export function serverOptions(env: Record<string, string> = {}) {
  return {
    rootDir,
    dev: false,
    build: false,
    buildDir: serverDir,
    serverStartTimeout: 60_000,
    setupTimeout: 60_000,
    env: {
      PGLITE_DATA_DIR: freshDatabase(),
      NUXT_APP_SECRET: 'playwright-test-secret-that-is-long-enough',
      ...env,
    },
  }
}
