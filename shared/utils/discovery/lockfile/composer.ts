import { isRecord, PackageCollector } from './collect'
import type { ParsedManifest } from './types'

/** Parses a `composer.lock`, which lists every package but not which are direct. */
export function parseComposerLock(lockfile: Record<string, unknown>): ParsedManifest {
  const collector = new PackageCollector('composer')
  for (const field of ['packages', 'packages-dev']) {
    for (const entry of Array.isArray(lockfile[field]) ? lockfile[field] : []) {
      if (isRecord(entry) && typeof entry.name === 'string') {
        collector.add(entry.name, false)
      }
    }
  }
  return collector.result('composer', false)
}

/** Parses a `composer.json`, whose requirements are all direct. Platform packages such as `php` are skipped. */
export function parseComposerJson(manifest: Record<string, unknown>): ParsedManifest {
  const collector = new PackageCollector('composer')
  for (const field of ['require', 'require-dev']) {
    const requirements = manifest[field]
    for (const name of isRecord(requirements) ? Object.keys(requirements) : []) {
      collector.add(name, true)
    }
  }
  return collector.result('composer-json', true)
}
