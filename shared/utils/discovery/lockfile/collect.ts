import { isEcosystemPackageName, normalisePackageName } from '../ecosystems'
import type { Ecosystem } from '../ecosystems'
import type { ManifestFormat, ParsedManifest } from './types'

export const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'] as const

const LOCAL_PROTOCOLS = ['workspace:', 'link:', 'file:', 'portal:']

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Splits `name@range` at the `@` that ends the name, so scoped names stay whole. */
export function splitDescriptor(descriptor: string): [name: string, range: string] {
  const at = descriptor.indexOf('@', 1)
  return at === -1 ? [descriptor, ''] : [descriptor.slice(0, at), descriptor.slice(at + 1)]
}

export function isLocalSpec(spec: string): boolean {
  return LOCAL_PROTOCOLS.some(protocol => spec.startsWith(protocol))
}

/**
 * The registry package an `npm:` alias such as `npm:ufo@1.5.4` points at, or `name` when the spec
 * is a plain range. Yarn 2+ writes plain ranges as `npm:^1.0.0`.
 */
export function resolveAlias(name: string, spec: string): string {
  if (!spec.startsWith('npm:')) {
    return name
  }
  const target = spec.slice(4)
  if (target.indexOf('@', 1) !== -1) {
    return splitDescriptor(target)[0]
  }
  return /^[\d^~<>=*|\s]/.test(target) || target === '' ? name : target
}

export class PackageCollector {
  readonly #packages = new Map<string, boolean>()
  readonly #excluded = new Set<string>()

  constructor(readonly ecosystem: Ecosystem = 'npm') {}

  add(name: string, direct: boolean) {
    const normalised = normalisePackageName(this.ecosystem, name)
    if (!isEcosystemPackageName(this.ecosystem, normalised)) {
      return
    }
    this.#packages.set(normalised, direct || this.#packages.get(normalised) === true)
  }

  /** Local workspace packages are never looked up on the registry. */
  exclude(name: string) {
    this.#excluded.add(normalisePackageName(this.ecosystem, name))
  }

  /**
   * Adds every dependency a manifest declares. `resolve` names the package a declared spec
   * resolved to, when the file records it; otherwise `npm:` aliases are followed.
   */
  addDependencyFields(manifest: unknown, direct: boolean, resolve?: (name: string, spec: string) => string | undefined) {
    if (!isRecord(manifest)) {
      return
    }
    for (const field of DEPENDENCY_FIELDS) {
      const deps = manifest[field]
      if (!isRecord(deps)) {
        continue
      }
      for (const [name, spec] of Object.entries(deps)) {
        const value = typeof spec === 'string' ? spec : isRecord(spec) && typeof spec.specifier === 'string' ? spec.specifier : ''
        if (isLocalSpec(value)) {
          continue
        }
        this.add(resolve?.(name, value) ?? resolveAlias(name, value), direct)
      }
    }
  }

  result(format: ManifestFormat, knowsDirect: boolean): ParsedManifest {
    const packages = [...this.#packages]
      .filter(([name]) => !this.#excluded.has(name))
      .map(([name, direct]) => ({ ecosystem: this.ecosystem, name, direct }))
      .sort((a, b) => a.name.localeCompare(b.name))
    return { format, packages, knowsDirect }
  }
}
