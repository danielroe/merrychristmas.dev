import { isRecord, PackageCollector, resolveAlias } from './collect'
import type { ParsedManifest } from './types'

const NODE_MODULES = 'node_modules/'

function collectV1(collector: PackageCollector, dependencies: unknown) {
  if (!isRecord(dependencies)) {
    return
  }
  for (const [name, entry] of Object.entries(dependencies)) {
    if (!isRecord(entry)) {
      continue
    }
    const version = typeof entry.version === 'string' ? entry.version : ''
    if (!version.startsWith('file:') && !version.startsWith('link:')) {
      collector.add(resolveAlias(name, version), false)
    }
    collectV1(collector, entry.dependencies)
  }
}

export function parsePackageLock(json: unknown): ParsedManifest {
  const collector = new PackageCollector()
  if (!isRecord(json)) {
    return collector.result('npm', false)
  }

  if (!isRecord(json.packages)) {
    collectV1(collector, json.dependencies)
    return collector.result('npm', false)
  }

  for (const [path, entry] of Object.entries(json.packages)) {
    if (!isRecord(entry)) {
      continue
    }
    const at = path.lastIndexOf(NODE_MODULES)
    if (at === -1) {
      if (typeof entry.name === 'string' && path !== '') {
        collector.exclude(entry.name)
      }
      collector.addDependencyFields(entry, true)
      continue
    }
    const installedAs = path.slice(at + NODE_MODULES.length)
    if (entry.link === true) {
      collector.exclude(installedAs)
      continue
    }
    collector.add(typeof entry.name === 'string' ? entry.name : installedAs, false)
  }
  return collector.result('npm', true)
}
