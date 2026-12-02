/**
 * `pnpm db:migrate`: applies pending migrations to the Postgres database at `DATABASE_URL`.
 * `pnpm build` runs it first, so a failing migration fails the deploy. Without `DATABASE_URL` it
 * does nothing, because development and tests use PGlite, which migrates itself, but on Vercel a
 * missing `DATABASE_URL` fails the build.
 */
import { neon } from '@neondatabase/serverless'
import { applyMigrations, neonExecutor } from '../utils/migrate.ts'
import { migrations } from './migrations.ts'

const url = process.env.DATABASE_URL

if (!url) {
  if (process.env.VERCEL) {
    console.error('[db:migrate] `DATABASE_URL` is not set.')
    process.exit(1)
  }
  console.log('[db:migrate] `DATABASE_URL` is not set, so there is nothing to migrate.')
  process.exit(0)
}

try {
  const applied = await applyMigrations(neonExecutor(neon(url)), migrations)
  console.log(applied.length > 0 ? `[db:migrate] Applied ${applied.join(', ')}.` : '[db:migrate] The schema is current.')
}
catch (error) {
  console.error(`[db:migrate] Migration failed: ${error instanceof Error ? error.message : 'unknown error'}`)
  process.exit(1)
}
