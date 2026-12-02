import type { NeonQueryFunction } from '@neondatabase/serverless'
import type { Migration } from '../database/migrations'

export interface SqlStatement {
  text: string
  params?: unknown[]
}

/** The two operations the migrator needs from a Postgres driver. */
export interface MigrationExecutor {
  query: (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>
  /** Runs the statements in one transaction. */
  transaction: (statements: SqlStatement[]) => Promise<void>
}

const STATEMENT_BREAKPOINT = '--> statement-breakpoint'

export function splitStatements(sql: string): string[] {
  return sql.split(STATEMENT_BREAKPOINT).map(statement => statement.trim()).filter(Boolean)
}

/**
 * Applies pending migrations in order, each in its own transaction with the row that records it.
 * When two instances race, the second one's insert of that row conflicts and its transaction
 * rolls back, so a migration is never applied twice.
 */
export async function applyMigrations(executor: MigrationExecutor, migrations: Migration[]): Promise<string[]> {
  try {
    await executor.query('CREATE TABLE IF NOT EXISTS app_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())')
  }
  catch (error) {
    // Two concurrent `CREATE TABLE IF NOT EXISTS` can still collide in Postgres's catalog.
    const [table] = await executor.query('SELECT to_regclass(\'app_migrations\') IS NOT NULL AS present')
    if (!table?.present) {
      throw error
    }
  }
  const rows = await executor.query('SELECT name FROM app_migrations')
  const applied = new Set(rows.map(row => String(row.name)))
  const appliedNow: string[] = []
  for (const migration of migrations) {
    if (applied.has(migration.name)) {
      continue
    }
    try {
      await executor.transaction([
        { text: 'INSERT INTO app_migrations (name) VALUES ($1)', params: [migration.name] },
        ...splitStatements(migration.sql).map(text => ({ text })),
      ])
      appliedNow.push(migration.name)
    }
    catch (error) {
      const [current] = await executor.query('SELECT name FROM app_migrations WHERE name = $1', [migration.name])
      if (!current) {
        throw error
      }
    }
  }
  return appliedNow
}

/** Postgres's `undefined_table` error code. */
const UNDEFINED_TABLE = '42P01'

/** The migrations not yet recorded in `app_migrations`, in order, read in one statement. Creates nothing. */
export async function pendingMigrations(executor: MigrationExecutor, migrations: Migration[]): Promise<string[]> {
  let rows: Record<string, unknown>[]
  try {
    rows = await executor.query('SELECT name FROM app_migrations')
  }
  catch (error) {
    if ((error as { code?: unknown } | null)?.code === UNDEFINED_TABLE) {
      return migrations.map(migration => migration.name)
    }
    throw error
  }
  const applied = new Set(rows.map(row => String(row.name)))
  return migrations.filter(migration => !applied.has(migration.name)).map(migration => migration.name)
}

export class SchemaBehindError extends Error {
  readonly pending: string[]

  constructor(pending: string[]) {
    super(`The database schema is behind: ${pending.join(', ')} not applied. Run \`pnpm db:migrate\`.`)
    this.name = 'SchemaBehindError'
    this.pending = pending
  }
}

/** @throws {SchemaBehindError} when a migration has not been applied. */
export async function assertSchemaCurrent(executor: MigrationExecutor, migrations: Migration[]): Promise<void> {
  const pending = await pendingMigrations(executor, migrations)
  if (pending.length > 0) {
    throw new SchemaBehindError(pending)
  }
}

interface PgliteLike {
  query: <T>(text: string, params?: unknown[]) => Promise<{ rows: T[] }>
  transaction: <T>(callback: (tx: { query: (text: string, params?: unknown[]) => Promise<unknown> }) => Promise<T>) => Promise<T>
}

export function pgliteExecutor(client: PgliteLike): MigrationExecutor {
  return {
    query: async (text, params) => (await client.query<Record<string, unknown>>(text, params)).rows,
    transaction: async (statements) => {
      await client.transaction(async (tx) => {
        for (const statement of statements) {
          await tx.query(statement.text, statement.params)
        }
      })
    },
  }
}

export function neonExecutor(sql: NeonQueryFunction<false, false>): MigrationExecutor {
  return {
    query: async (text, params) => await sql.query(text, params) as Record<string, unknown>[],
    transaction: async (statements) => {
      await sql.transaction(statements.map(statement => sql.query(statement.text, statement.params ?? [])))
    },
  }
}
