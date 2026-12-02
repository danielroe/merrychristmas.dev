/** Stands in for `@electric-sql/pglite` in builds that require `DATABASE_URL`, where `useDatabase()` never creates an in-process database. */
const unavailable = (): never => {
  throw new Error('PGlite is only available without `DATABASE_URL`.')
}

export const PGlite = unavailable as unknown as new () => { query: never, transaction: never }

export const drizzle = unavailable as unknown as (...args: unknown[]) => never
