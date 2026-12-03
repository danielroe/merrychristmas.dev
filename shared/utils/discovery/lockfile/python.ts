import { isRecord, PackageCollector } from './collect'
import type { ParsedManifest } from './types'

const REQUIREMENT = /^([a-z\d](?:[\w.-]*[a-z\d])?)\s*(?:\[[^\]]*\])?\s*(.*)$/i
/** A version specifier, as in `>=2.0` or Poetry's `(>=2.0)`, or a marker after `;`. */
const SPECIFIER = /^(?:;|\(?\s*(?:===?|[!~]=|[<>]=?)\s*[\da-z*])/i
/** A requirement that is not on a registry: a path, a URL or `name @ url`. */
const DIRECT_REFERENCE = /^(?:[a-z\d][\w.-]*\s*(?:\[[^\]]*\])?\s*@\s*)?(?:\.{0,2}\/|[a-z][\w+.-]*:\/\/|git\+)/i
const LOCAL_SOURCES = ['editable', 'virtual', 'directory', 'path']
const UV_LOCAL_SOURCES = ['workspace', 'path', 'git', 'url']
const POETRY_LOCAL_SOURCES = ['path', 'git', 'url', 'file']

/**
 * The package a PEP 508 requirement such as `requests[socks]>=2.0 ; python_version > "3.8"` names,
 * and whether it gives a version or marker, or null when it is not a registry package, such as
 * `name @ https://...` or a path.
 */
function parseRequirement(requirement: string): { name: string, specified: boolean } | null {
  const match = REQUIREMENT.exec(requirement.trim())
  if (!match) {
    return null
  }
  const rest = match[2]!
  return rest === '' || SPECIFIER.test(rest) ? { name: match[1]!, specified: rest !== '' } : null
}

function addRequirements(collector: PackageCollector, requirements: unknown, direct: boolean) {
  for (const requirement of Array.isArray(requirements) ? requirements : []) {
    const name = typeof requirement === 'string' ? parseRequirement(requirement)?.name : null
    if (name) {
      collector.add(name, direct)
    }
  }
}

function lockDependencyNames(value: unknown): string[] {
  return (Array.isArray(value) ? value : [])
    .map(dependency => isRecord(dependency) && typeof dependency.name === 'string' ? dependency.name : null)
    .filter((name): name is string => name !== null)
}

function groupValues(value: unknown): unknown[] {
  return isRecord(value) ? Object.values(value) : []
}

/** Parses a `uv.lock`, whose local packages list their direct dependencies. */
export function parseUvLock(lockfile: Record<string, unknown>): ParsedManifest {
  const collector = new PackageCollector('pypi')
  const packages = (Array.isArray(lockfile.package) ? lockfile.package : [])
    .filter((entry): entry is Record<string, unknown> & { name: string } => isRecord(entry) && typeof entry.name === 'string')
  const local = (entry: Record<string, unknown>) => isRecord(entry.source) && LOCAL_SOURCES.some(key => key in (entry.source as object))
  const published = new Set(packages.filter(entry => isRecord(entry.source) && 'registry' in entry.source).map(entry => entry.name))
  const addDirect = (names: string[]) => {
    for (const name of names.filter(name => published.has(name))) {
      collector.add(name, true)
    }
  }
  for (const entry of packages) {
    if (published.has(entry.name)) {
      collector.add(entry.name, false)
    }
    if (!local(entry)) {
      continue
    }
    collector.exclude(entry.name)
    addDirect(lockDependencyNames(entry.dependencies))
    for (const group of [...groupValues(entry['optional-dependencies']), ...groupValues(entry['dev-dependencies'])]) {
      addDirect(lockDependencyNames(group))
    }
  }
  if (isRecord(lockfile.manifest)) {
    const { requirements } = lockfile.manifest
    const groups = groupValues(lockfile.manifest['dependency-groups'])
    for (const list of [requirements, ...groups]) {
      addDirect(lockDependencyNames(list))
    }
  }
  return collector.result('uv', true)
}

/** Parses a `poetry.lock`, which lists every package but not which are direct. */
export function parsePoetryLock(lockfile: Record<string, unknown>): ParsedManifest {
  const collector = new PackageCollector('pypi')
  for (const entry of Array.isArray(lockfile.package) ? lockfile.package : []) {
    if (!isRecord(entry) || typeof entry.name !== 'string') {
      continue
    }
    const source = isRecord(entry.source) ? entry.source.type : undefined
    if (source === undefined || source === 'legacy') {
      collector.add(entry.name, false)
    }
  }
  return collector.result('poetry', false)
}

function addPoetryDependencies(collector: PackageCollector, dependencies: unknown) {
  if (!isRecord(dependencies)) {
    return
  }
  for (const [name, spec] of Object.entries(dependencies)) {
    if (name.toLowerCase() === 'python') {
      continue
    }
    // An array lists alternatives for different Python versions or platforms; one on the registry is enough.
    if ([spec].flat().every(alternative => isRecord(alternative) && POETRY_LOCAL_SOURCES.some(key => key in alternative))) {
      continue
    }
    collector.add(name, true)
  }
}

/** Parses a `pyproject.toml`, whose dependencies are all direct. */
export function parsePyproject(pyproject: Record<string, unknown>): ParsedManifest {
  const collector = new PackageCollector('pypi')
  const project = isRecord(pyproject.project) ? pyproject.project : {}
  addRequirements(collector, project.dependencies, true)
  for (const group of groupValues(project['optional-dependencies'])) {
    addRequirements(collector, group, true)
  }
  for (const group of groupValues(pyproject['dependency-groups'])) {
    addRequirements(collector, group, true)
  }
  const tool = isRecord(pyproject.tool) ? pyproject.tool : {}
  if (isRecord(tool.uv)) {
    addRequirements(collector, tool.uv['dev-dependencies'], true)
    for (const [name, source] of isRecord(tool.uv.sources) ? Object.entries(tool.uv.sources) : []) {
      // A source with a `marker` applies on some platforms only, and the registry serves the rest.
      if ([source].flat().some(entry => isRecord(entry) && UV_LOCAL_SOURCES.some(key => key in entry) && !('marker' in entry))) {
        collector.exclude(name)
      }
    }
  }
  if (isRecord(tool.poetry)) {
    addPoetryDependencies(collector, tool.poetry.dependencies)
    addPoetryDependencies(collector, tool.poetry['dev-dependencies'])
    for (const group of groupValues(tool.poetry.group)) {
      addPoetryDependencies(collector, isRecord(group) ? group.dependencies : undefined)
    }
  }
  return collector.result('pyproject', true)
}

/** Whether a pip-compile `# via` source is a requirements file or a project, not another package. */
function isDirectSource(source: string): boolean {
  return /^-r\s/.test(source) || /\((?:pyproject\.toml|setup\.cfg|setup\.py)\)$/.test(source)
}

interface Requirement {
  /** Null for a line that names no registry package, such as an option or a URL. */
  name: string | null
  specified: boolean
  via: string[]
}

/** Each line of a requirements file, with the `# via` sources pip-compile writes under it. */
function readRequirements(text: string): Requirement[] | null {
  const requirements: Requirement[] = []
  let inVia = false
  for (const raw of text.replace(/\\\r?\n/g, ' ').split(/\r?\n/)) {
    const line = raw.trim()
    if (line === '') {
      continue
    }
    if (line.startsWith('#')) {
      const comment = line.replace(/^#\s*/, '')
      const via = /^via\b\s*(.*)$/.exec(comment)
      if (via && /^\s/.test(raw)) {
        inVia = true
        if (via[1]) {
          requirements.at(-1)?.via.push(via[1])
        }
      }
      else if (inVia && /^\s/.test(raw) && comment) {
        requirements.at(-1)?.via.push(comment)
      }
      continue
    }
    inVia = false
    const requirement = line.replace(/\s+#.*$/, '').replace(/\s+--?[a-z].*$/i, '')
    const parsed = line.startsWith('-') ? null : parseRequirement(requirement)
    if (parsed) {
      requirements.push({ ...parsed, via: [] })
    }
    else if (line.startsWith('-') || DIRECT_REFERENCE.test(requirement)) {
      requirements.push({ name: null, specified: false, via: [] })
    }
    else {
      return null
    }
  }
  return requirements
}

/**
 * Parses a `requirements.txt`, or returns null when the text is not one: unless `allowUnpinned` is
 * set because the file is named like one, it needs at least one requirement with a version or
 * marker. Every requirement is direct, unless the file has pip-compile `# via` annotations, which
 * name the direct ones.
 */
export function parseRequirements(text: string, { allowUnpinned = false }: { allowUnpinned?: boolean } = {}): ParsedManifest | null {
  const requirements = readRequirements(text)
  if (!requirements || (!allowUnpinned && !requirements.some(requirement => requirement.specified))) {
    return null
  }
  const compiled = requirements.some(requirement => requirement.via.length > 0)
  const collector = new PackageCollector('pypi')
  for (const { name, via } of requirements) {
    if (name) {
      collector.add(name, !compiled || via.some(isDirectSource))
    }
  }
  return collector.result('requirements', true)
}
