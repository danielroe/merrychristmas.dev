import { PGlite } from '@electric-sql/pglite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import './database-timeout'

const postgres = new PGlite()

vi.mock('@neondatabase/serverless', () => ({
  neon: () => ({
    query: async (text: string, params?: unknown[]) => (await postgres.query(text, params)).rows,
    transaction: async () => {
      throw new Error('The server must not migrate Postgres.')
    },
  }),
}))

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('useDatabase with DATABASE_URL', () => {
  it('fails loudly when the schema is behind and does not migrate it', async () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://user:password@db.example/neondb')
    vi.stubEnv('VERCEL', '1')
    const { useDatabase } = await import('../../server/utils/database')
    await expect(useDatabase()).rejects.toMatchObject({ status: 500, message: expect.stringContaining('pnpm db:migrate') })
    const tables = await postgres.query<{ n: number }>('SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = \'public\'')
    expect(tables.rows[0]!.n).toBe(0)
  })

  it('connects once the build has migrated the schema', async () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://user:password@db.example/neondb')
    vi.stubEnv('VERCEL', '1')
    const { applyMigrations, pgliteExecutor } = await import('../../server/utils/migrate')
    const { migrations } = await import('../../server/database/migrations')
    await applyMigrations(pgliteExecutor(postgres), migrations)
    const { useDatabase } = await import('../../server/utils/database')
    await expect(useDatabase()).resolves.toBeDefined()
  })
})
