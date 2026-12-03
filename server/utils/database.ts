import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core'
import { createError } from 'nuxt/server'
import { migrations } from '../database/migrations'
import * as schema from '../database/schema'
import { applyMigrations, assertSchemaCurrent, neonExecutor, pgliteExecutor, SchemaBehindError } from './migrate'

export type Database = PgDatabase<PgQueryResultHKT, typeof schema>

/**
 * An in-process database, migrated as it starts. `PGLITE_DATA_DIR` keeps it in a directory, so a
 * restart reuses the data, and the browser tests copy an already migrated directory.
 */
export async function createPgliteDatabase(): Promise<Database> {
  const [{ PGlite }, { drizzle }] = await Promise.all([
    import('@electric-sql/pglite'),
    import('drizzle-orm/pglite'),
  ])
  const client = new PGlite(process.env.PGLITE_DATA_DIR)
  await applyMigrations(pgliteExecutor(client), migrations)
  return drizzle({ client, schema, casing: 'snake_case' }) as unknown as Database
}

/** Postgres at `url`, which `pnpm db:migrate` migrates during the build. The server only checks it is current. */
async function createNeonDatabase(url: string): Promise<Database> {
  const [{ neon }, { drizzle }] = await Promise.all([
    import('@neondatabase/serverless'),
    import('drizzle-orm/neon-http'),
  ])
  const sql = neon(url)
  try {
    await assertSchemaCurrent(neonExecutor(sql), migrations)
  }
  catch (error) {
    if (error instanceof SchemaBehindError) {
      throw createError({ status: 500, message: error.message })
    }
    throw error
  }
  return drizzle({ client: sql, schema, casing: 'snake_case' }) as unknown as Database
}

let database: Promise<Database> | undefined

/**
 * The database for this server instance: Postgres at `DATABASE_URL`, or an in-process PGlite
 * database when it is unset. On Vercel, `DATABASE_URL` is required.
 */
export function useDatabase(): Promise<Database> {
  database ??= (async () => {
    const url = process.env.DATABASE_URL
    if (url) {
      return await createNeonDatabase(url)
    }
    if (process.env.VERCEL) {
      throw createError({ status: 500, message: '`DATABASE_URL` is not set.' })
    }
    return await createPgliteDatabase()
  })().catch((error: unknown) => {
    database = undefined
    throw error
  })
  return database
}
