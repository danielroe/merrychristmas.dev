import { isRecord, PackageCollector } from './collect'
import type { ParsedManifest } from './types'

const CRATES_IO = 'registry+https://github.com/rust-lang/crates.io-index'

/**
 * Parses a `Cargo.lock`. Packages without a `source` are the workspace's own crates, and the
 * crates.io packages they depend on are the direct dependencies.
 */
export function parseCargoLock(lockfile: Record<string, unknown>): ParsedManifest {
  const collector = new PackageCollector('cargo')
  const packages = (Array.isArray(lockfile.package) ? lockfile.package : [])
    .filter((entry): entry is Record<string, unknown> & { name: string } => isRecord(entry) && typeof entry.name === 'string')
  const published = new Set(packages.filter(entry => entry.source === CRATES_IO).map(entry => entry.name))
  for (const entry of packages) {
    if (entry.source !== undefined) {
      if (entry.source === CRATES_IO) {
        collector.add(entry.name, false)
      }
      continue
    }
    collector.exclude(entry.name)
    for (const dependency of Array.isArray(entry.dependencies) ? entry.dependencies : []) {
      const name = typeof dependency === 'string' ? dependency.split(' ')[0]! : ''
      if (published.has(name)) {
        collector.add(name, true)
      }
    }
  }
  return collector.result('cargo', true)
}
