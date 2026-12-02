import { vi } from 'vitest'

/** Starting an in-process PGlite database takes several seconds on a loaded machine. */
vi.setConfig({ testTimeout: 30_000 })
