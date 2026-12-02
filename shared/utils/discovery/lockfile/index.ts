import { parseBunLock, parseJsonWithTrailingCommas } from './bun'
import { isRecord } from './collect'
import { parsePackageLock } from './npm'
import { parsePackageJson } from './package-json'
import { parsePnpmLock } from './pnpm'
import type { ParsedManifest, ParsedPackage } from './types'
import { parseYarnBerryLock, parseYarnClassicLock } from './yarn'

export type { ManifestFormat, ParsedManifest, ParsedPackage } from './types'
export { selectPackages } from './select'

export class ManifestParseError extends Error {
  override readonly name = 'ManifestParseError'
}

function parseJsonManifest(text: string): ParsedManifest {
  let json: unknown
  try {
    json = JSON.parse(text)
  }
  catch {
    try {
      json = parseJsonWithTrailingCommas(text)
    }
    catch {
      throw new ManifestParseError('This file is not valid JSON.')
    }
  }
  if (!isRecord(json)) {
    throw new ManifestParseError('This file is not a lockfile or a package.json.')
  }
  if ('lockfileVersion' in json) {
    return isRecord(json.workspaces) && !Array.isArray(json.workspaces) && isRecord(json.packages) && Object.values(json.packages).some(Array.isArray)
      ? parseBunLock(json)
      : parsePackageLock(json)
  }
  return parsePackageJson(json)
}

/**
 * Reads the package names from a lockfile or `package.json`, detecting the format from its content.
 *
 * @throws {ManifestParseError} when the text is not a supported format.
 */
export function parseManifest(text: string): ParsedManifest {
  const trimmed = text.trimStart()
  if (trimmed.startsWith('{')) {
    return parseJsonManifest(trimmed)
  }
  if (/^# yarn lockfile v1/m.test(text)) {
    return parseYarnClassicLock(text)
  }
  if (/^__metadata:/m.test(text)) {
    return parseYarnBerryLock(text)
  }
  if (/^lockfileVersion:/m.test(text)) {
    return parsePnpmLock(text)
  }
  throw new ManifestParseError('This is not a pnpm-lock.yaml, package-lock.json, yarn.lock, bun.lock or package.json.')
}

export interface ManifestSource {
  /** Shown before the message when the file cannot be read, such as `pnpm-lock.yaml`. */
  name: string
  content: string
}

/**
 * Parses several files and combines their packages.
 *
 * @throws {ManifestParseError} naming the file that is not a supported format.
 */
export function parseSources(sources: ManifestSource[]): { manifests: ParsedManifest[], packages: ParsedPackage[] } {
  const manifests = sources.map((source) => {
    try {
      return parseManifest(source.content)
    }
    catch (error) {
      if (error instanceof ManifestParseError) {
        throw new ManifestParseError(`${source.name}: ${error.message}`)
      }
      throw error
    }
  })
  return { manifests, packages: mergeManifests(manifests) }
}

/** Combines several parsed files, such as a lockfile and its `package.json`. A package is direct if any file says so. */
export function mergeManifests(manifests: ParsedManifest[]): ParsedPackage[] {
  const packages = new Map<string, boolean>()
  for (const manifest of manifests) {
    for (const { name, direct } of manifest.packages) {
      packages.set(name, direct || packages.get(name) === true)
    }
  }
  return [...packages].map(([name, direct]) => ({ name, direct })).sort((a, b) => a.name.localeCompare(b.name))
}
