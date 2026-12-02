import { parse } from 'yaml'
import { isLocalSpec, isRecord, PackageCollector, resolveAlias, splitDescriptor } from './collect'
import type { ParsedManifest } from './types'

function unquote(value: string): string {
  return value.replace(/^"(.*)"$/, '$1')
}

/** Parses a Yarn 1 `yarn.lock`, which only lists resolved packages, not which are direct. */
export function parseYarnClassicLock(text: string): ParsedManifest {
  const collector = new PackageCollector()
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.startsWith('#') || /^\s/.test(line) || !line.endsWith(':')) {
      continue
    }
    for (const descriptor of line.slice(0, -1).split(/,\s*/)) {
      const [name, range] = splitDescriptor(unquote(descriptor.trim()))
      if (!isLocalSpec(range)) {
        collector.add(resolveAlias(name, range), false)
      }
    }
  }
  return collector.result('yarn-classic', false)
}

const REGISTRY_PROTOCOLS = ['npm:', 'patch:']

/** Parses a Yarn 2+ `yarn.lock`, whose workspace entries list their direct dependencies. */
export function parseYarnBerryLock(text: string): ParsedManifest {
  const collector = new PackageCollector()
  const lockfile: unknown = parse(text, { maxAliasCount: -1 })
  if (!isRecord(lockfile)) {
    return collector.result('yarn-berry', false)
  }
  const entries = Object.entries(lockfile).filter((pair): pair is [string, Record<string, unknown> & { resolution: string }] =>
    pair[0] !== '__metadata' && isRecord(pair[1]) && typeof pair[1].resolution === 'string')

  // Each key lists the descriptors (`ufo@npm:latest`, `old@npm:ufo@1.5.4`) that resolved to the entry.
  const resolvedBy = new Map<string, string>()
  for (const [key, entry] of entries) {
    const [name] = splitDescriptor(entry.resolution)
    for (const descriptor of key.split(/,\s*/)) {
      resolvedBy.set(unquote(descriptor.trim()), name)
    }
  }
  const resolve = (name: string, spec: string) => resolvedBy.get(`${name}@${spec}`)

  for (const [, entry] of entries) {
    const [name, reference] = splitDescriptor(entry.resolution)
    if (reference.startsWith('workspace:')) {
      collector.exclude(name)
      collector.addDependencyFields(entry, true, resolve)
      continue
    }
    if (REGISTRY_PROTOCOLS.some(protocol => reference.startsWith(protocol))) {
      collector.add(name, false)
    }
  }
  return collector.result('yarn-berry', true)
}
