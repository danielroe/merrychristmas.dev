import { PackageCollector } from './collect'
import type { ParsedManifest } from './types'

const SPEC = /^ {4}([^\s(]+) \(/
const DEPENDENCY = /^ {2}([^\s(!]+)/

/**
 * Parses a `Gemfile.lock`. Gems come from its `GEM` sections, and its `DEPENDENCIES` section lists
 * the direct ones.
 */
export function parseGemfileLock(text: string): ParsedManifest {
  const collector = new PackageCollector('gem')
  const published = new Set<string>()
  const direct = new Set<string>()
  let section = ''
  for (const line of text.split(/\r?\n/)) {
    if (/^[A-Z]/.test(line)) {
      section = line.trim()
      continue
    }
    if (section === 'GEM') {
      const name = SPEC.exec(line)?.[1]
      if (name) {
        published.add(name)
      }
    }
    else if (section === 'DEPENDENCIES') {
      const name = DEPENDENCY.exec(line)?.[1]
      if (name) {
        direct.add(name)
      }
    }
  }
  for (const name of published) {
    collector.add(name, direct.has(name))
  }
  return collector.result('gemfile', true)
}
