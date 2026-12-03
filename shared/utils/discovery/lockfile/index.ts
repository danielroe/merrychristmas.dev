import { parseBunLock, parseJsonWithTrailingCommas } from './bun'
import { parseCargoLock } from './cargo'
import { isRecord } from './collect'
import { parseComposerJson, parseComposerLock } from './composer'
import { parseGoMod } from './go'
import { parsePackageLock } from './npm'
import { parsePackageJson } from './package-json'
import { parsePnpmLock } from './pnpm'
import { parsePoetryLock, parsePyproject, parseRequirements, parseUvLock } from './python'
import { parseGemfileLock } from './ruby'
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
    throw new ManifestParseError('This file is not a lockfile or a manifest.')
  }
  if ('lockfileVersion' in json) {
    return isRecord(json.workspaces) && !Array.isArray(json.workspaces) && isRecord(json.packages) && Object.values(json.packages).some(Array.isArray)
      ? parseBunLock(json)
      : parsePackageLock(json)
  }
  if (Array.isArray(json.packages) && 'content-hash' in json) {
    return parseComposerLock(json)
  }
  if ((isRecord(json.require) || isRecord(json['require-dev'])) && !isRecord(json.dependencies) && !isRecord(json.devDependencies)) {
    return parseComposerJson(json)
  }
  return parsePackageJson(json)
}

export type TomlParser = (text: string) => Record<string, unknown>

export interface ParseOptions {
  /**
   * Reads `Cargo.lock`, `uv.lock`, `poetry.lock` and `pyproject.toml`. It is passed in so the
   * parser is only loaded for files that `looksLikeToml` picks out.
   */
  parseToml?: TomlParser
  /**
   * The file's name, when known. A file named like `requirements.txt` is read as one even when it
   * only lists names, which the content alone cannot tell apart from prose.
   */
  fileName?: string
}

/** Whether the text may be TOML, so `parseManifest` needs a `parseToml` to read it. */
export function looksLikeToml(text: string): boolean {
  return /^\s*\[/m.test(text)
}

function parseTomlManifest(text: string, parseToml: TomlParser): ParsedManifest | null {
  let toml: Record<string, unknown>
  try {
    toml = parseToml(text)
  }
  catch {
    return null
  }
  const metadata = isRecord(toml.metadata) ? toml.metadata : {}
  if (Array.isArray(toml.package)) {
    if ('content-hash' in metadata || 'lock-version' in metadata) {
      return parsePoetryLock(toml)
    }
    if (typeof toml['requires-python'] === 'string' || toml.package.some(entry => isRecord(entry) && isRecord(entry.source))) {
      return parseUvLock(toml)
    }
    return parseCargoLock(toml)
  }
  if (['project', 'dependency-groups', 'build-system', 'tool'].some(key => isRecord(toml[key]))) {
    return parsePyproject(toml)
  }
  return null
}

/**
 * Reads the package names from a lockfile or manifest, detecting the format from its content.
 *
 * @throws {ManifestParseError} when the text is not a supported format.
 */
export function parseManifest(text: string, { parseToml, fileName }: ParseOptions = {}): ParsedManifest {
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
  if (/^GEM\r?$/m.test(text) && /^DEPENDENCIES\r?$/m.test(text)) {
    return parseGemfileLock(text)
  }
  if (/^module\s+[^\s=]+\s*(?:\/\/.*)?\r?$/m.test(text)) {
    return parseGoMod(text)
  }
  const parsed = (parseToml && looksLikeToml(text) ? parseTomlManifest(text, parseToml) : null)
    ?? parseRequirements(text, { allowUnpinned: fileName !== undefined && REQUIREMENTS_FILE_RE.test(fileName) })
  if (parsed) {
    return parsed
  }
  throw new ManifestParseError(`This is not a supported file. These work: ${SUPPORTED_FILES}.`)
}

const REQUIREMENTS_FILE_RE = /(?:^|\/)[\w.-]*requirements[\w.-]*\.txt$/i

const SUPPORTED_FILES = [
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
  'bun.lock',
  'package.json',
  'Cargo.lock',
  'uv.lock',
  'poetry.lock',
  'pyproject.toml',
  'requirements.txt',
  'Gemfile.lock',
  'go.mod',
  'composer.lock',
  'composer.json',
].join(', ')

export interface ManifestSource {
  /** Shown before the message when the file cannot be read, such as `pnpm-lock.yaml`. */
  name: string
  content: string
}

export interface ParseSourcesOptions extends ParseOptions {
  /** Leaves out files that are not a supported format, as long as one file is. */
  skipUnsupported?: boolean
}

/**
 * Parses several files and combines their packages.
 *
 * @throws {ManifestParseError} naming the file that is not a supported format.
 */
export function parseSources(sources: ManifestSource[], { skipUnsupported = false, ...options }: ParseSourcesOptions = {}): { manifests: ParsedManifest[], packages: ParsedPackage[] } {
  const manifests: ParsedManifest[] = []
  let unsupported: ManifestParseError | undefined
  for (const source of sources) {
    try {
      manifests.push(parseManifest(source.content, { ...options, fileName: source.name }))
    }
    catch (error) {
      if (!(error instanceof ManifestParseError)) {
        throw error
      }
      unsupported ??= new ManifestParseError(`${source.name}: ${error.message}`)
      if (!skipUnsupported) {
        throw unsupported
      }
    }
  }
  if (unsupported && manifests.length === 0) {
    throw unsupported
  }
  return { manifests, packages: mergeManifests(manifests) }
}

/** Combines several parsed files, such as a lockfile and its `package.json`. A package is direct if any file says so. */
export function mergeManifests(manifests: ParsedManifest[]): ParsedPackage[] {
  const packages = new Map<string, ParsedPackage>()
  for (const manifest of manifests) {
    for (const pkg of manifest.packages) {
      const key = `${pkg.ecosystem}:${pkg.name}`
      packages.set(key, { ...pkg, direct: pkg.direct || packages.get(key)?.direct === true })
    }
  }
  return [...packages.values()].sort((a, b) => a.name.localeCompare(b.name) || a.ecosystem.localeCompare(b.ecosystem))
}
