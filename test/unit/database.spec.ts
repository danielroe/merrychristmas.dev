import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import './database-timeout'
import { migrations } from '../../server/database/migrations'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { applyMigrations, assertSchemaCurrent, pendingMigrations, pgliteExecutor, SchemaBehindError, splitStatements } from '../../server/utils/migrate'
import type { MigrationExecutor } from '../../server/utils/migrate'
import { createPgliteDatabase } from '../../server/utils/database'
import { gifts, rateLimits } from '../../server/database/schema'

const migrationsDir = new URL('../../server/database/migrations/', import.meta.url)

describe('migrations', () => {
  it('bundles every migration in the journal, in order', () => {
    const journal = JSON.parse(readFileSync(new URL('meta/_journal.json', migrationsDir), 'utf8')) as { entries: { tag: string }[] }
    expect(migrations.map(m => m.name)).toEqual(journal.entries.map(e => e.tag))
    const files = readdirSync(migrationsDir).filter(file => file.endsWith('.sql')).sort()
    expect(files).toEqual(journal.entries.map(e => `${e.tag}.sql`))
    for (const migration of migrations) {
      expect(migration.sql).toBe(readFileSync(new URL(`${migration.name}.sql`, migrationsDir), 'utf8'))
    }
  })

  it('applies to PGlite and can be queried', async () => {
    const db = await createPgliteDatabase()
    expect(await db.select().from(gifts)).toEqual([])
  })

  it('keeps the data in the directory PGLITE_DATA_DIR names', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'merrychristmas-pglite-'))
    process.env.PGLITE_DATA_DIR = dir
    type Closeable = { $client: { close: () => Promise<void> } }
    try {
      const first = await createPgliteDatabase()
      await first.insert(rateLimits).values({ key: 'kept', windowStart: new Date(), count: 7 })
      await (first as unknown as Closeable).$client.close()

      const second = await createPgliteDatabase()
      expect(await second.select().from(rateLimits)).toMatchObject([{ key: 'kept', count: 7 }])
      await (second as unknown as Closeable).$client.close()
    }
    finally {
      delete process.env.PGLITE_DATA_DIR
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('applies each migration once and records it with its statements', async () => {
    const applied = new Set<string>()
    const transactions: string[][] = []
    const executor: MigrationExecutor = {
      query: async (text) => {
        if (text.startsWith('SELECT name FROM app_migrations')) {
          return [...applied].map(name => ({ name }))
        }
        return []
      },
      transaction: async (statements) => {
        transactions.push(statements.map(s => s.text))
        applied.add(String(statements[0]!.params![0]))
      },
    }
    const sample = [{ name: 'a', sql: 'CREATE TABLE a (x int);\n--> statement-breakpoint\nCREATE TABLE b (y int);' }]
    expect(await applyMigrations(executor, sample)).toEqual(['a'])
    expect(await applyMigrations(executor, sample)).toEqual([])
    expect(transactions).toEqual([[
      'INSERT INTO app_migrations (name) VALUES ($1)',
      'CREATE TABLE a (x int);',
      'CREATE TABLE b (y int);',
    ]])
  })

  it('treats a migration another instance applied first as applied', async () => {
    const executor: MigrationExecutor = {
      query: async text => text.includes('WHERE name') ? [{ name: 'a' }] : [],
      transaction: async () => {
        throw new Error('duplicate key value violates unique constraint')
      },
    }
    expect(await applyMigrations(executor, [{ name: 'a', sql: 'SELECT 1' }])).toEqual([])
  })

  it('carries on when another build created the migrations table at the same moment', async () => {
    const applied: string[] = []
    const executor: MigrationExecutor = {
      query: async (text) => {
        if (text.startsWith('CREATE TABLE IF NOT EXISTS app_migrations')) {
          throw new Error('duplicate key value violates unique constraint "pg_type_typname_nsp_index"')
        }
        if (text.includes('to_regclass')) {
          return [{ present: true }]
        }
        return []
      },
      transaction: async (statements) => {
        applied.push(String(statements[0]!.params![0]))
      },
    }
    expect(await applyMigrations(executor, [{ name: 'a', sql: 'SELECT 1' }])).toEqual(['a'])
    expect(applied).toEqual(['a'])
  })

  it('rethrows a failure to create the migrations table when it still does not exist', async () => {
    const executor: MigrationExecutor = {
      query: async (text) => {
        if (text.startsWith('CREATE TABLE IF NOT EXISTS app_migrations')) {
          throw new Error('permission denied for schema public')
        }
        return text.includes('to_regclass') ? [{ present: false }] : []
      },
      transaction: async () => {},
    }
    await expect(applyMigrations(executor, [{ name: 'a', sql: 'SELECT 1' }])).rejects.toThrow('permission denied')
  })

  it('rethrows a migration that fails for any other reason', async () => {
    const executor: MigrationExecutor = {
      query: async () => [],
      transaction: async () => {
        throw new Error('syntax error')
      },
    }
    await expect(applyMigrations(executor, [{ name: 'a', sql: 'SELEC 1' }])).rejects.toThrow('syntax error')
  })

  it('splits on statement breakpoints', () => {
    expect(splitStatements('A;\n--> statement-breakpoint\nB;\n')).toEqual(['A;', 'B;'])
  })
})

describe('the schema check on Postgres', () => {
  async function bareClient() {
    const { PGlite } = await import('@electric-sql/pglite')
    return new PGlite()
  }

  it('reports every migration as pending on an empty database, without creating anything', async () => {
    const client = await bareClient()
    const executor = pgliteExecutor(client)
    await expect(assertSchemaCurrent(executor, migrations)).rejects.toThrow(SchemaBehindError)
    expect(await pendingMigrations(executor, migrations)).toEqual(migrations.map(m => m.name))
    const tables = await client.query<{ n: number }>('SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = \'public\'')
    expect(tables.rows[0]!.n).toBe(0)
  })

  it('checks in one statement, on an empty database and on a current one', async () => {
    const inner = pgliteExecutor(await bareClient())
    const counter = { statements: 0 }
    const executor = { ...inner, query: (text: string, params?: unknown[]) => (counter.statements++, inner.query(text, params)) }
    await expect(assertSchemaCurrent(executor, migrations)).rejects.toThrow(SchemaBehindError)
    expect(counter.statements).toBe(1)
    await applyMigrations(inner, migrations)
    counter.statements = 0
    await expect(assertSchemaCurrent(executor, migrations)).resolves.toBeUndefined()
    expect(counter.statements).toBe(1)
  })

  it('passes once the migrations are applied, and fails again when one is added', async () => {
    const executor = pgliteExecutor(await bareClient())
    await applyMigrations(executor, migrations)
    await expect(assertSchemaCurrent(executor, migrations)).resolves.toBeUndefined()
    await expect(assertSchemaCurrent(executor, [...migrations, { name: '9999_next', sql: 'SELECT 1' }])).rejects.toThrow(/9999_next/)
  })
})

describe('pnpm db:migrate', () => {
  const cli = fileURLToPath(new URL('../../server/database/migrate-cli.ts', import.meta.url))

  function run(env: Record<string, string>) {
    const { DATABASE_URL: _url, VERCEL: _vercel, ...rest } = process.env
    return spawnSync(process.execPath, [cli], { env: { ...rest, ...env }, encoding: 'utf8', timeout: 60_000 })
  }

  it('does nothing without DATABASE_URL outside Vercel', () => {
    expect(run({}).status).toBe(0)
  })

  it('fails the build on Vercel without DATABASE_URL', () => {
    expect(run({ VERCEL: '1' }).status).toBe(1)
  })

  it('fails the build when the migration cannot be applied, without printing the URL', () => {
    const result = run({ DATABASE_URL: 'postgresql://user:hunter2@127.0.0.1:1/db', VERCEL: '1' })
    expect(result.status).toBe(1)
    expect(`${result.stdout}${result.stderr}`).not.toContain('hunter2')
  })
})

describe('each migration on a database that already holds data', () => {
  const SAMPLES: Record<string, string> = {
    'text': '\'0123456789abcdef0123\'',
    'bigint': '1',
    'integer': '1',
    'boolean': 'false',
    'timestamp with time zone': 'now()',
    'jsonb': '\'[]\'',
  }

  async function insertSampleGift(client: { query: (text: string) => Promise<{ rows: Record<string, unknown>[] }> }) {
    const { rows } = await client.query(`SELECT column_name, data_type FROM information_schema.columns
      WHERE table_name = 'gifts' AND is_nullable = 'NO' AND column_default IS NULL AND is_identity = 'NO'`)
    const columns = rows.map(row => String(row.column_name))
    const values = rows.map((row) => {
      if (row.column_name === 'kind') {
        return '\'ornament\''
      }
      if (String(row.column_name).endsWith('_type')) {
        return '\'User\''
      }
      return SAMPLES[String(row.data_type)]!
    })
    await client.query(`INSERT INTO gifts (${[...columns, 'message'].join(', ')}) VALUES (${[...values, '\'thanks\''].join(', ')})`)
  }

  it('backfills a sender login only from a public present that is already published', async () => {
    const { PGlite } = await import('@electric-sql/pglite')
    const client = new PGlite()
    const executor = pgliteExecutor(client)
    await applyMigrations(executor, migrations.slice(0, migrations.findIndex(migration => migration.name === '0011_sender_logins')))
    await client.query(`INSERT INTO gifts (id, kind, sender_id, sender_login, sender_type, sender_avatar_url, recipient_id, recipient_login, recipient_type, recipient_avatar_url, anonymous, since_year, placed_at, source_hash, publish_at) VALUES
      ('00000000000000000001', 'present', 1001, 'Bob', 'User', 'https://avatars/1001', 2001, 'maintainer-one', 'User', 'https://avatars/2001', false, 2020, now() - interval '2 days', 'source-1', now() - interval '2 days'),
      ('00000000000000000002', 'present', 1002, 'bob', 'User', 'https://avatars/1002', 2002, 'maintainer-two', 'User', 'https://avatars/2002', true, 2021, now() - interval '1 day', 'source-2', now() + interval '3 hours')`)
    await applyMigrations(executor, migrations)

    const { rows } = await client.query<{ login: string, display_login: string, account_id: number }>('SELECT login, display_login, account_id FROM sender_logins')
    expect(rows).toEqual([{ login: 'bob', display_login: 'Bob', account_id: 1001 }])
    await client.close()
  })

  it('applies every later migration on top of an existing gift', async () => {
    const { PGlite } = await import('@electric-sql/pglite')
    const client = new PGlite()
    const executor = pgliteExecutor(client)
    await applyMigrations(executor, migrations.slice(0, 1))
    for (let i = 1; i < migrations.length; i++) {
      await insertSampleGift(client)
      await client.query('UPDATE gifts SET id = md5(random()::text)::text, source_hash = md5(random()::text)::text WHERE true')
      await expect(applyMigrations(executor, migrations.slice(0, i + 1)), migrations[i]!.name).resolves.toEqual([migrations[i]!.name])
    }
    await insertSampleGift(client)
  })
})
