import { isRecord, PackageCollector } from './collect'
import type { ParsedManifest } from './types'

const CRATES_IO = 'registry+https://github.com/rust-lang/crates.io-index'
/** A dependency as `Cargo.lock` writes it: `name`, `name version` or `name version (source)`. */
const DEPENDENCY_RE = /^(\S+)(?: (\S+))?(?: \((.+)\))?$/

/**
 * Parses a `Cargo.lock`. Packages without a `source` are the workspace's own crates, and the
 * crates.io packages they depend on are the direct dependencies.
 */
export function parseCargoLock(lockfile: Record<string, unknown>): ParsedManifest {
  const collector = new PackageCollector('cargo')
  const packages = (Array.isArray(lockfile.package) ? lockfile.package : [])
    .filter((entry): entry is Record<string, unknown> & { name: string } => isRecord(entry) && typeof entry.name === 'string')
  for (const entry of packages) {
    if (entry.source === CRATES_IO) {
      collector.add(entry.name, false)
    }
  }
  for (const entry of packages.filter(entry => entry.source === undefined)) {
    for (const dependency of Array.isArray(entry.dependencies) ? entry.dependencies : []) {
      const name = typeof dependency === 'string' ? resolveCratesIoDependency(packages, dependency) : null
      if (name) {
        collector.add(name, true)
      }
    }
  }
  return collector.result('cargo', true)
}

/**
 * The crates.io package a dependency entry points at, or null when it is another source. Cargo
 * only writes the version and source when the name alone, or the name and version, is ambiguous.
 */
function resolveCratesIoDependency(packages: Record<string, unknown>[], dependency: string): string | null {
  const [, name, version, source] = DEPENDENCY_RE.exec(dependency) ?? []
  if (name === undefined) {
    return null
  }
  if (source !== undefined) {
    return source === CRATES_IO ? name : null
  }
  const target = packages.find(entry => entry.name === name && (version === undefined || entry.version === version))
  return target?.source === CRATES_IO ? name : null
}
