import type { ParsedPackage } from './types'

/** Direct dependencies first, then the rest, cut to `limit`. */
export function selectPackages(packages: ParsedPackage[], limit: number): ParsedPackage[] {
  return [...packages.filter(p => p.direct), ...packages.filter(p => !p.direct)].slice(0, limit)
}
