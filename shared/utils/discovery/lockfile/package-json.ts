import { PackageCollector } from './collect'
import type { ParsedManifest } from './types'

export function parsePackageJson(json: unknown): ParsedManifest {
  const collector = new PackageCollector()
  collector.addDependencyFields(json, true)
  return collector.result('package-json', true)
}
