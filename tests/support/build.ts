import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { dataDir, rootDir, serverDir, vercelAnalyticsConfig, vercelDir } from './server'

/**
 * Builds the app, and migrates the database directory that servers copy, once for the whole run.
 * Each shard builds on its own; a run in the same worktree reuses what is already there.
 */
export default async function globalSetup() {
  mkdirSync(serverDir, { recursive: true })
  await Promise.all([
    build(serverDir, { VITE_VERCEL_OBSERVABILITY_CLIENT_CONFIG: vercelAnalyticsConfig }),
    // This build tests the server's runtime secrets, and the build has no Postgres to prerender with.
    build(vercelDir, { VERCEL: '1', NITRO_PRESET: 'node-server', NODE_ENV: 'production' }, { routeRules: { '/': { prerender: false } } }),
    migrate(),
  ])
}

/** What the build and the migrations were made from: the newest change to the app's own sources. */
function fingerprint() {
  let newest = 0
  let count = 0
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path)
      else {
        newest = Math.max(newest, statSync(path).mtimeMs)
        count++
      }
    }
  }
  for (const dir of ['app', 'modules', 'server', 'shared', 'public']) walk(join(rootDir, dir))
  for (const file of ['nuxt.config.ts', 'package.json']) newest = Math.max(newest, statSync(join(rootDir, file)).mtimeMs)
  return `${newest}-${count}`
}

/** Whether `dir` holds what `current` names, so that a run can reuse it. */
function current(dir: string, current: string) {
  const marker = join(dir, 'fingerprint')
  return existsSync(marker) && readFileSync(marker, 'utf8') === current
}

async function build(dir: string, env: Record<string, string>, overrides: Record<string, unknown> = {}) {
  const output = join(dir, 'output/server/index.mjs')
  const from = `${fingerprint()} ${JSON.stringify(env)} ${JSON.stringify(overrides)}`
  if (existsSync(output) && current(dir, from)) return

  rmSync(join(dir, 'build'), { recursive: true, force: true })
  rmSync(join(dir, 'output'), { recursive: true, force: true })
  const script = `
    const { loadNuxt, buildNuxt } = await import('nuxt/kit')
    const nuxt = await loadNuxt({ cwd: ${JSON.stringify(rootDir)}, dev: false, overrides: ${JSON.stringify({ buildDir: join(dir, 'build'), nitro: { output: { dir: join(dir, 'output') } }, ...overrides })} })
    await buildNuxt(nuxt)
    await nuxt.close()
  `
  await promisify(execFile)(process.execPath, ['--input-type=module', '-e', script], {
    cwd: rootDir,
    env: { ...process.env, ...env },
    maxBuffer: 64 * 1024 * 1024,
  }).catch((error: Error & { stderr?: string }) => {
    throw new Error(`Building ${dir} failed: ${error.stderr || error.message}`)
  })
  writeFileSync(join(dir, 'fingerprint'), from)
}

async function migrate() {
  const from = fingerprint()
  if (existsSync(join(dataDir, 'PG_VERSION')) && current(dataDir, from)) return

  rmSync(dataDir, { recursive: true, force: true })
  const script = `
    const { PGlite } = await import('@electric-sql/pglite')
    const { migrations } = await import(${JSON.stringify(join(rootDir, 'server/database/migrations.ts'))})
    const { applyMigrations, pgliteExecutor } = await import(${JSON.stringify(join(rootDir, 'server/utils/migrate.ts'))})
    const client = new PGlite(${JSON.stringify(dataDir)})
    await client.waitReady
    await applyMigrations(pgliteExecutor(client), migrations)
    await client.close()
  `
  await promisify(execFile)(process.execPath, ['--input-type=module', '-e', script], { cwd: rootDir })
  writeFileSync(join(dataDir, 'fingerprint'), from)
}
