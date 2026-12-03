import { isEcosystemPackageName } from '../../../shared/utils/discovery/ecosystems'
import type { Ecosystem } from '../../../shared/utils/discovery/ecosystems'
import type { ParsedPackage } from '../../../shared/utils/discovery/lockfile/types'
import { fetchPackageRepository, RegistryError } from './npm'
import type { PackageLookup } from './npm'
import { parseGitHubRepository } from './repository'

export const ECOSYSTEMS_ORIGIN = 'https://packages.ecosyste.ms'

/** ecosyste.ms serves requests whose user agent gives a contact address from its priority pool. */
const ECOSYSTEMS_USER_AGENT = 'merrychristmas.dev (+https://merrychristmas.dev; mailto:daniel@roe.dev)'

/** The ecosyste.ms registry each ecosystem's packages are looked up in. */
const REGISTRIES: Record<Exclude<Ecosystem, 'npm'>, string> = {
  pypi: 'pypi.org',
  cargo: 'crates.io',
  gem: 'rubygems.org',
  golang: 'proxy.golang.org',
  composer: 'packagist.org',
}

/**
 * The GitHub repository of a package: from the npm registry for npm packages, from the module
 * path for Go modules on GitHub, and from ecosyste.ms for everything else.
 *
 * @throws {RegistryError} when the registry cannot be read.
 */
export async function lookupPackageRepository({ ecosystem, name }: Pick<ParsedPackage, 'ecosystem' | 'name'>, fetchImpl: typeof globalThis.fetch = globalThis.fetch): Promise<PackageLookup> {
  if (ecosystem === 'npm') {
    return await fetchPackageRepository(name, fetchImpl)
  }
  if (!isEcosystemPackageName(ecosystem, name)) {
    throw new RegistryError('Invalid package name.')
  }
  if (ecosystem === 'golang' && name.startsWith('github.com/')) {
    return { kind: 'found', repo: parseGitHubRepository(`https://${name}`) }
  }
  const url = new URL(`/api/v1/registries/${REGISTRIES[ecosystem]}/packages/${encodeURIComponent(name)}/codemeta`, ECOSYSTEMS_ORIGIN)
  const response = await fetchImpl(url, {
    headers: { 'accept': 'application/json', 'user-agent': ECOSYSTEMS_USER_AGENT },
    redirect: 'error',
  })
  if (response.status === 404) {
    return { kind: 'missing' }
  }
  if (!response.ok) {
    throw new RegistryError(`ecosyste.ms responded with ${response.status}.`)
  }
  const codemeta = await response.json() as { codeRepository?: unknown }
  return { kind: 'found', repo: parseGitHubRepository(codemeta.codeRepository) }
}
