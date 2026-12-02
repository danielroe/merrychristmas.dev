import { isPackageName } from '../../../shared/utils/account/validation'
import { parseGitHubRepository } from './repository'
import type { GitHubRepoRef } from './repository'

export const NPM_REGISTRY_ORIGIN = 'https://registry.npmjs.org'

export class RegistryError extends Error {}

/**
 * - `found`: the package exists, with its GitHub repository or `null` when it names none.
 * - `missing`: the registry has no such package.
 */
export type PackageLookup = { kind: 'found', repo: GitHubRepoRef | null } | { kind: 'missing' }

/**
 * The GitHub repository of a package's latest version, from the npm registry.
 *
 * @throws {RegistryError} when the registry cannot be read.
 */
export async function fetchPackageRepository(name: string, fetchImpl: typeof globalThis.fetch = globalThis.fetch): Promise<PackageLookup> {
  if (!isPackageName(name)) {
    throw new RegistryError('Invalid package name.')
  }
  const url = new URL(`/${name.replace('/', '%2F')}/latest`, NPM_REGISTRY_ORIGIN)
  const response = await fetchImpl(url, {
    headers: { 'accept': 'application/json', 'user-agent': 'merrychristmas.dev' },
    redirect: 'error',
  })
  if (response.status === 404) {
    return { kind: 'missing' }
  }
  if (!response.ok) {
    throw new RegistryError(`The registry responded with ${response.status}.`)
  }
  const manifest = await response.json() as { repository?: unknown }
  return { kind: 'found', repo: parseGitHubRepository(manifest.repository) }
}
