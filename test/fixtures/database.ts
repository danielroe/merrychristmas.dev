import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { onTestFinished } from 'vitest'
import { migrations } from '../../server/database/migrations'
import * as schema from '../../server/database/schema'
import type { Database } from '../../server/utils/database'
import { applyMigrations, pgliteExecutor } from '../../server/utils/migrate'

let template: Promise<Blob> | undefined

async function migratedDataDir(): Promise<Blob> {
  const client = new PGlite()
  await applyMigrations(pgliteExecutor(client), migrations)
  const dump = await client.dumpDataDir('none')
  await client.close()
  return dump
}

/**
 * An empty, migrated in-process database of its own, loaded from a data directory migrated once
 * per test file, and closed when the test that made it finishes.
 */
export async function createTestDatabase(): Promise<Database> {
  template ??= migratedDataDir()
  const client = new PGlite({ loadDataDir: await template })
  onTestFinished(async () => {
    await client.close()
  })
  return drizzle({ client, schema, casing: 'snake_case' }) as unknown as Database
}
