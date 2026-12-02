import { parseAll, YAMLError } from 'tinyaml'
import { isPackageName } from '../../account/validation'
import { DEPENDENCY_FIELDS, isRecord, PackageCollector, splitDescriptor } from './collect'
import { scanPnpmLock } from './pnpm-scan'
import type { ParsedManifest } from './types'

const ENVIRONMENT_FIELDS = ['configDependencies', 'packageManagerDependencies']

/** The registry package an importer's resolved `version` points at, or `null` for a local link. */
function resolvedName(name: string, version: unknown): string | null {
  if (typeof version !== 'string') {
    return name
  }
  if (version.startsWith('link:') || version.startsWith('file:')) {
    return null
  }
  const bare = version.replace(/^\//, '')
  if (/^\d/.test(bare)) {
    return name
  }
  const alias = packageNameFromKey(bare, bare.indexOf('@', 1) === -1)
  return isPackageName(alias) ? alias : name
}

function collectImporter(collector: PackageCollector, importer: unknown) {
  if (!isRecord(importer)) {
    return
  }
  for (const field of DEPENDENCY_FIELDS) {
    const deps = importer[field]
    if (!isRecord(deps)) {
      continue
    }
    for (const [name, entry] of Object.entries(deps)) {
      const version = isRecord(entry) ? entry.version : entry
      const resolved = resolvedName(name, version)
      if (resolved) {
        collector.add(resolved, true)
      }
    }
  }
}

/** Package keys are `name@version` from lockfile v6, `/name@version` in v6 and `/name/version` before it. */
function packageNameFromKey(key: string, legacy: boolean): string {
  const bare = key.replace(/^\//, '')
  if (legacy) {
    const segments = bare.split('/')
    return bare.startsWith('@') ? `${segments[0]}/${segments[1]}` : segments[0]!
  }
  return splitDescriptor(bare.split('(')[0]!)[0]
}

function isEnvironmentDocument(document: Record<string, unknown>): boolean {
  if (!isRecord(document.importers)) {
    return false
  }
  return Object.values(document.importers).every(importer =>
    isRecord(importer)
    && Object.keys(importer).every(field => ENVIRONMENT_FIELDS.includes(field)),
  )
}

function collectDocument(collector: PackageCollector, document: unknown) {
  if (!isRecord(document) || !('lockfileVersion' in document) || isEnvironmentDocument(document)) {
    return
  }
  const legacy = Number.parseFloat(String(document.lockfileVersion)) < 6

  collectImporter(collector, document)
  if (isRecord(document.importers)) {
    for (const importer of Object.values(document.importers)) {
      collectImporter(collector, importer)
    }
  }

  if (isRecord(document.packages)) {
    for (const [key, entry] of Object.entries(document.packages)) {
      const name = isRecord(entry) && typeof entry.name === 'string'
        ? entry.name
        : packageNameFromKey(key, legacy)
      collector.add(name, false)
    }
  }
}

/** Parses `pnpm-lock.yaml` with a full YAML parser. */
export function parsePnpmLockAsYaml(text: string): ParsedManifest {
  const collector = new PackageCollector()
  let documents: unknown[] = []
  try {
    documents = parseAll(text, { merge: false })
  }
  catch (error) {
    if (!(error instanceof YAMLError)) {
      throw error
    }
  }
  for (const document of documents) {
    collectDocument(collector, document)
  }
  return collector.result('pnpm', true)
}

/**
 * Parses `pnpm-lock.yaml`, which may hold an environment document before the project's own. The
 * plain layout pnpm writes is read with a line scan; anything else goes through the YAML parser.
 */
export function parsePnpmLock(text: string): ParsedManifest {
  const documents = scanPnpmLock(text)
  if (!documents) {
    return parsePnpmLockAsYaml(text)
  }
  const collector = new PackageCollector()
  for (const document of documents) {
    collectDocument(collector, document)
  }
  return collector.result('pnpm', true)
}
